import mongoose from "mongoose";
import { createHash } from "node:crypto";
import { PaymentProof } from "../models/commissionProofSchema.js";
import { User } from "../models/userSchema.js";
import { Commission } from "../models/commissionSchema.js";
import { withMongoTransaction } from "../database/transactions.js";
import { proofView } from "../presenters/publicData.js";
import ErrorHandler from "../middlewares/error.js";
import { notificationEvent, scheduleJob } from "./events.js";

export function proofDigest(input, image) {
  return createHash("sha256").update(JSON.stringify(input)).update(image).digest("hex");
}

export async function priorSubmission(userId, key, digest, session) {
  const proof = await PaymentProof.findOne({ userId, submissionKey: key }).select("+submissionDigest").session(session ?? null);
  if (proof && proof.submissionDigest !== digest) {
    throw new ErrorHandler("This idempotency key belongs to different proof content.", 409, "IDEMPOTENCY_CONFLICT");
  }
  return proof;
}

export function proofBalance(user) {
  if (user.unpaidCommissionMinor > 0) return { engineVersion: 1, amountMinor: user.unpaidCommissionMinor };
  return { legacyAmount: user.unpaidCommission || 0 };
}

export function checkProofBalance(user, amount) {
  const balance = proofBalance(user);
  if (balance.engineVersion ? amount > balance.amountMinor : amount / 100 > balance.legacyAmount) {
    if (!balance.amountMinor && balance.legacyAmount === 0) return false;
    throw new ErrorHandler("The amount exceeds your unpaid commission balance.", 422, "OVERPAYMENT");
  }
  return true;
}

export async function recordProof(userId, { amount, comment }, image, key, digest) {
  try {
    return await withMongoTransaction(mongoose.connection, async (session) => {
      const existing = await priorSubmission(userId, key, digest, session);
      if (existing) return { proof: proofView(existing), replayed: true };
      const owner = await User.findOneAndUpdate({ _id: userId, role: "Auctioneer" },
        { $inc: { commissionWriteVersion: 1 } }, { returnDocument: "after", session });
      if (!owner || !checkProofBalance(owner, amount)) {
        throw new ErrorHandler("No unpaid commission is available for this proof.", 409);
      }
      const { engineVersion } = proofBalance(owner);
      const [proof] = await PaymentProof.create([{
        userId, amount: amount / 100, amountMinor: amount, comment, engineVersion,
        currency: engineVersion ? "INR" : undefined,
        submissionKey: key, submissionDigest: digest,
        proof: { public_id: image.public_id, deliveryType: "authenticated", format: image.format },
      }], { session });
      return { proof: proofView(proof), replayed: false };
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const previous = await priorSubmission(userId, key, digest);
    if (!previous) throw error;
    return { proof: proofView(previous), replayed: true };
  }
}

export async function reviewProof(id, reviewer, decision) {
  return withMongoTransaction(mongoose.connection, async (session) => {
    const proof = await PaymentProof.findById(id).session(session);
    if (!proof) throw new ErrorHandler("Payment proof not found.", 404);
    if (proof.engineVersion !== 1) {
      throw new ErrorHandler("Legacy commission proof requires reconciliation.", 503, "MAINTENANCE");
    }
    if (decision.amount !== undefined && decision.amount !== proof.amountMinor) {
      throw new ErrorHandler("The submitted amount cannot be changed during review.", 422);
    }
    if (proof.status === decision.status || (proof.status === "Settled" && decision.status === "Approved")) {
      return proofView(proof, true);
    }
    if (proof.status !== "Pending") throw new ErrorHandler("This proof can no longer be reviewed.", 409);
    if (decision.status === "Approved") {
      const owner = await User.findById(proof.userId).select("unpaidCommissionMinor").session(session);
      if (!owner || !(owner.unpaidCommissionMinor >= proof.amountMinor)) {
        throw new ErrorHandler("The proof exceeds the outstanding balance.", 409, "OVERPAYMENT");
      }
    } else if (!decision.reason) {
      throw new ErrorHandler("A rejection reason is required.", 422);
    }
    const now = new Date();
    const updated = await PaymentProof.findOneAndUpdate({ _id: id, status: "Pending", engineVersion: 1 }, {
      $set: { status: decision.status, reviewerId: reviewer, reviewedAt: now, reviewReason: decision.reason },
    }, { returnDocument: "after", session });
    if (!updated) throw new ErrorHandler("The proof changed. Refresh and try again.", 409);
    if (decision.status === "Approved") await scheduleJob("proof-settle", proof._id, now, session);
    return proofView(updated, true);
  });
}

export async function settleProof(id) {
  return withMongoTransaction(mongoose.connection, async (session) => {
    const proof = await PaymentProof.findOneAndUpdate({ _id: id, engineVersion: 1, status: "Approved" }, {
      $set: { status: "Settled" }, $currentDate: { settledAt: true },
    }, { session, returnDocument: "after" });
    if (!proof) return false;
    const updated = await User.updateOne({ _id: proof.userId, unpaidCommissionMinor: { $gte: proof.amountMinor } },
      { $inc: { unpaidCommissionMinor: -proof.amountMinor } }, { session });
    if (!updated.matchedCount) {
      throw new ErrorHandler("Balance no longer covers the approved proof. Review is required.", 409, "OVERPAYMENT");
    }
    proof.appliedAmountMinor = proof.amountMinor;
    await proof.save({ session });
    await Commission.create([{
      proofId: proof._id, operationKey: `settlement:${proof._id}`, currency: "INR", kind: "proof-settlement",
      user: proof.userId, amountMinor: proof.amountMinor, amount: proof.amountMinor / 100, createdAt: proof.settledAt,
    }], { session });
    await notificationEvent("commission-settled", { proofId: proof._id, amountMinor: proof.amountMinor },
      proof.userId, proof.settledAt, session);
    return true;
  });
}
