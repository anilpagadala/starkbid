import { createHash, randomUUID } from "node:crypto";
import { Job } from "../models/jobSchema.js";
import { Outbox } from "../models/outboxSchema.js";
import { User } from "../models/userSchema.js";
import { Auction } from "../models/auctionSchema.js";
import { activateRun, closeRun } from "./auctions.js";
import { settleProof } from "./commissions.js";

const handlers = {
  "auction-activate": activateRun, "auction-close": closeRun, "proof-settle": settleProof,
};
const LEASE_MS = 45000;
const MAX_ATTEMPTS = 6;
const batchSize = 10;
const delay = (attempt) => Math.min(300000, 1000 * 2 ** attempt);
const terminal = new Set(["OVERPAYMENT", "WINNER_RECONCILIATION", "ACCOUNT_RECONCILIATION"]);
const safeSmtpCodes = new Set(["ECONNREFUSED", "EDNS", "ENETUNREACH", "ETIMEDOUT"]);

async function claim(Model, filter) {
  return Model.findOneAndUpdate({
    ...filter, completedAt: null, failedAt: null, $expr: { $and: [
      { $lte: ["$nextAttemptAt", "$$NOW"] },
      { $lte: [{ $ifNull: ["$leaseUntil", new Date(0)] }, "$$NOW"] },
    ] },
  }, [{
    $set: {
      leaseUntil: { $add: ["$$NOW", LEASE_MS] },
      leaseToken: randomUUID(),
      attempts: { $add: [{ $ifNull: ["$attempts", 0] }, 1] },
    },
  }], { sort: { nextAttemptAt: 1, _id: 1 }, returnDocument: "after", updatePipeline: true }).lean();
}

const claimKey = (record) => ({ _id: record._id, leaseToken: record.leaseToken });
const clearLease = { leaseUntil: "", leaseToken: "" };

async function complete(Model, record) {
  await Model.updateOne(claimKey(record), { $currentDate: { completedAt: true }, $unset: clearLease });
}

async function fail(Model, record, code, permanent, logger) {
  const isFinal = permanent || record.attempts >= MAX_ATTEMPTS;
  const update = isFinal
    ? { $currentDate: { failedAt: true }, $set: { errorCode: code }, $unset: clearLease }
    : [
      { $set: { errorCode: { $literal: code }, nextAttemptAt: { $add: ["$$NOW", delay(record.attempts)] } } },
      { $unset: ["leaseUntil", "leaseToken", "deliveryStartedAt"] },
    ];
  await Model.updateOne(claimKey(record), update, { updatePipeline: !isFinal });
  logger.warn({ event: isFinal ? "work_terminal" : "work_retry", kind: record.type, attempt: record.attempts, code });
}

async function sendEmail(record, mailer, frontendOrigin) {
  const user = await User.findById(record.payload.recipientId).select("email").lean();
  if (!user?.email) throw Object.assign(new Error(), { code: "RECIPIENT_MISSING" });
  const messageId = `<starkbid-${createHash("sha256").update(record.eventId).digest("hex")}@${new URL(frontendOrigin).hostname}>`;
  if (record.payload.notification === "winner") {
    const auction = await Auction.exists({ _id: record.payload.auctionId, outcome: "sold", highestBidder: user._id });
    if (!auction) throw Object.assign(new Error(), { code: "RECIPIENT_MISMATCH" });
    const url = new URL(`/auction/item/${record.payload.auctionId}`, frontendOrigin);
    await mailer.send({ to: user.email, messageId, subject: "You won a StarkBid auction",
      text: `Sign in to view your auction and the seller’s payment instructions:\n${url.href}` });
    return;
  }
  await mailer.send({ to: user.email, messageId, subject: "StarkBid commission proof settled",
    text: "Your commission proof has been settled. Sign in to check your balance and commission history." });
}

export function createProcessor({ publisher, mailer, frontendOrigin, logger, actions = handlers }) {
  let inFlight;

  async function workJob() {
    const record = await claim(Job, {});
    if (!record) return false;
    if (record.attempts > MAX_ATTEMPTS) {
      await fail(Job, record, "EXHAUSTED", true, logger);
      return true;
    }
    try {
      await actions[record.type](record.resourceId);
      await complete(Job, record);
    } catch (error) {
      const permanent = terminal.has(error.code);
      await fail(Job, record, permanent ? error.code : "JOB_FAILED", permanent, logger);
    }
    return true;
  }

  async function workOutbox() {
    const record = await claim(Outbox, mailer ? {} : { type: { $ne: "email.requested" } });
    if (!record) return false;
    const email = record.type === "email.requested";
    if (email && record.deliveryStartedAt) {
      await fail(Outbox, record, "SMTP_OUTCOME_UNCERTAIN", true, logger);
      return true;
    }
    if (record.attempts > MAX_ATTEMPTS) {
      await fail(Outbox, record, "EXHAUSTED", true, logger);
      return true;
    }
    try {
      if (email) {
        const claimed = await Outbox.updateOne(claimKey(record), { $currentDate: { deliveryStartedAt: true } });
        if (!claimed.matchedCount) return true;
        await sendEmail(record, mailer, frontendOrigin);
      } else {
        await publisher(record);
      }
      await complete(Outbox, record);
    } catch (error) {
      const definitelyUnsent = email && error.command === "CONN" && safeSmtpCodes.has(error.code);
      const invalidRecipient = ["RECIPIENT_MISSING", "RECIPIENT_MISMATCH"].includes(error.code);
      const code = email
        ? invalidRecipient ? error.code : definitelyUnsent ? "SMTP_CONNECT_FAILED" : "SMTP_OUTCOME_UNCERTAIN"
        : "PUBLISH_FAILED";
      await fail(Outbox, record, code, email && !definitelyUnsent, logger);
    }
    return true;
  }

  async function runBatch() {
    for (let index = 0; index < batchSize && await workJob(); index++) { /* bounded lease claims */ }
    for (let index = 0; index < batchSize && await workOutbox(); index++) { /* bounded lease claims */ }
  }
  return {
    tick() {
      inFlight ??= runBatch().finally(() => { inFlight = undefined; });
      return inFlight;
    },
  };
}

export function startWorker(processor, logger) {
  let pending;
  let timer;
  let stopping = false;
  function wake() {
    pending = processor.tick().catch(() => logger.error({ event: "worker_tick_failed" })).finally(() => {
      if (!stopping) timer = setTimeout(wake, 1000);
    });
  }
  wake();
  return async () => {
    stopping = true;
    clearTimeout(timer);
    await pending;
  };
}
