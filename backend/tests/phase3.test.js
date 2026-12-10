import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import mongoose from "mongoose";
import sharp from "sharp";
import request from "supertest";
import { io } from "socket.io-client";
import { createApp, createLogger } from "../app.js";
import { parseConfig } from "../configuration/env.js";
import { connection } from "../database/connection.js";
import { acceptBid, closeRun, createRun } from "../engine/auctions.js";
import { enginePreflight } from "../engine/preflight.js";
import { settleProof } from "../engine/commissions.js";
import { createProcessor } from "../engine/worker.js";
import { Auction } from "../models/auctionSchema.js";
import { BidEvent } from "../models/bidEventSchema.js";
import { Commission } from "../models/commissionSchema.js";
import { Job } from "../models/jobSchema.js";
import { Outbox } from "../models/outboxSchema.js";
import { PaymentProof } from "../models/commissionProofSchema.js";
import { Session } from "../models/sessionSchema.js";
import { User } from "../models/userSchema.js";
import { attachSockets } from "../realtime/socket.js";
import { commissionInPaise } from "../utils/money.js";
import { mergeAuctionSnapshot, nextAuctionUpdate } from "../../frontend/src/lib/auctionUpdates.js";
import { startFixtureDatabase } from "./helpers/mongodb.js";

const origin = "https://sockets.example.test";
const base = "/api/v1";
const password = "synthetic-phase-three-password";
const asset = { public_id: "fixture/auction", url: "https://example.test/fixture.png" };
const logger = createLogger("silent");
const clients = new Set();
let fixture;
let api;
let settings;
let seller, bidder, other, admin, sellerCookie, bidderCookie, otherCookie, adminCookie, photo;

const relative = (ms) => new Date(Date.now() + ms);
function write(call, cookie, key = randomUUID()) {
  call.set("Origin", origin).set("X-StarkBid-CSRF", "1").set("Idempotency-Key", key);
  return cookie ? call.set("Cookie", cookie) : call;
}

function bid(lot, amount, cookie = bidderCookie, key) {
  return write(api.post(`${base}/bid/place/${lot.id}`), cookie, key).send({ amount });
}

function makeUser(role, sequence, fields = {}) {
  return User.create({
    role, userName: `Fixture ${sequence}`, email: `${sequence}@example.test`, password,
    phone: "12345678901", address: "Synthetic address", profileImage: asset, ...fields,
  });
}

async function login(user) {
  return (await write(api.post(`${base}/user/login`)).send({ email: user.email, password }).expect(200))
    .headers["set-cookie"][0].split(";")[0];
}

async function run(extras = {}) {
  const startsAt = extras.startsAt ?? relative(-60000);
  const endsAt = extras.endsAt ?? relative(60000);
  return Auction.create({
    title: "Transactional fixture", image: asset, category: "Test", condition: "Used",
    createdBy: seller._id, engineVersion: 1, revision: 0, bidCount: 0,
    status: "active", currency: "INR", commissionRateBps: 500,
    startsAt, endsAt, startTime: startsAt.toISOString(), endTime: endsAt.toISOString(),
    startingBid: 10.10, startingBidMinor: 1010, currentBidMinor: 0, ...extras,
  });
}

async function end(lot) {
  // Changes only a newly created synthetic fixture to exercise closing without wall-clock sleeps.
  await Auction.updateOne({ _id: lot._id }, { $set: { endsAt: relative(-10) } });
}

async function socketConnect(url, cookie, source = origin) {
  const socket = io(url, { autoConnect: false, forceNew: true, reconnection: false, transports: ["websocket"],
    extraHeaders: { Origin: source, ...(cookie && { Cookie: cookie }) },
  });
  clients.add(socket);
  const connected = new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  socket.connect();
  await connected;
  return socket;
}

before(async () => {
  fixture = await startFixtureDatabase({ replicaSet: true });
  settings = parseConfig({
    NODE_ENV: "production", MONGO_URI: fixture.uri, MONGO_DB_NAME: "starkbid_phase3_fixture",
    FRONTEND_URL: origin, JWT_SECRET_KEY: "only-a-synthetic-fixture-signing-secret",
    CLOUDINARY_CLOUD_NAME: "fixture", CLOUDINARY_API_KEY: "fixture", CLOUDINARY_API_SECRET: "fixture",
  });
  await connection(settings);
  for (const model of [Auction, BidEvent, Commission, Job, Outbox, PaymentProof, Session, User]) {
    await model.createCollection();
    await model.createIndexes();
  }
  api = request(createApp({ settings, logger, engineReady: () => true,
    media: {
      upload: async () => ({ public_id: randomUUID(), secure_url: asset.url, format: "png" }),
      remove: async () => {},
    },
  }));
  [seller, bidder, other, admin] = await Promise.all([
    makeUser("Auctioneer", "seller", {
      paymentMethods: { bankTransfer: { bankAccountNumber: "0000", bankName: "Fixture Bank" } },
    }),
    makeUser("Bidder", "bidder"), makeUser("Bidder", "other"), makeUser("Super Admin", "admin"),
  ]);
  [sellerCookie, bidderCookie, otherCookie, adminCookie] = await Promise.all([seller, bidder, other, admin].map(login));
  photo = await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } }).png().toBuffer();
});

after(async () => {
  for (const socket of clients) socket.disconnect();
  await mongoose.disconnect();
  await fixture?.stop();
});

test("engine preflight validates required unique indexes on the isolated replica set", async () => {
  assert.equal(await enginePreflight(mongoose.connection), null);
  assert.equal(settings.marketCurrency, "INR");
  assert.equal(settings.commissionRateBps, 500);
  assert.equal(commissionInPaise(1010, 500), 51);
});

test("concurrent opposite bids commit only monotonic accepted events", async () => {
  const lot = await run();
  const replies = await Promise.all([bid(lot, "10.11"), bid(lot, "10.12", otherCookie)]);
  assert.ok(replies.every(({ status }) => [201, 409].includes(status)));
  const events = await BidEvent.find({ auctionId: lot._id }).sort({ sequence: 1 }).lean();
  const persisted = await Auction.findById(lot._id);
  assert.equal(persisted.currentBidMinor, 1012);
  assert.equal(persisted.bidCount, events.length);
  assert.equal(String(persisted.winningBidEventId), String(events.at(-1)._id));
  assert.ok(events.every((event, index) => event.sequence === index + 1 && (!index || events[index - 1].amountMinor < event.amountMinor)));
  assert.equal(await Outbox.countDocuments({ type: "bid.accepted", "payload.auctionId": lot._id }), events.length);
});

test("same bid key replays a committed bid, changed payload conflicts, and event count stays one", async () => {
  const lot = await run();
  const key = randomUUID();
  const pair = await Promise.all([bid(lot, "10.10", bidderCookie, key), bid(lot, "10.10", bidderCookie, key)]);
  assert.deepEqual(pair.map(({ status }) => status).sort(), [200, 201]);
  assert.equal(pair[0].body.bidId, pair[1].body.bidId);
  await bid(lot, "10.11", bidderCookie, key).expect(409);
  await bid(lot, "10.10", otherCookie).expect(409)
    .expect(({ body }) => assert.equal(body.auction.currentBidMinor, 1010));
  assert.equal(await BidEvent.countDocuments({ auctionId: lot._id }), 1);
});

test("money, starting price, role, ownership, exact end and scheduling guards reject bids", async () => {
  const lot = await run();
  await write(api.post(`${base}/bid/place/${lot.id}`)).send({ amount: 20 }).expect(401);
  await bid(lot, 20, sellerCookie).expect(403);
  await bid(lot, "-1").expect(422);
  await bid(lot, "10.001").expect(422);
  await bid(lot, "10.09").expect(422);
  await bid(await run({ startsAt: relative(10000), endsAt: relative(20000), status: "scheduled" }), 20).expect(409);
  await bid(await run({ startsAt: relative(-10000), endsAt: new Date() }), 20).expect(409);
  const ownLot = await run({ createdBy: bidder._id });
  await bid(ownLot, 20).expect(403);
  await bid(lot, "10.10").expect(201);
  await bid(lot, "10.11", otherCookie).expect(201);
});

test("concurrent create uses a transactional seller guard", async () => {
  const owner = await makeUser("Auctioneer", "create-race");
  const input = { title: "Creation", category: "Test", condition: "New", description: "Fixture",
    startTime: relative(60000), endTime: relative(120000), startingBid: 200 };
  const result = await Promise.allSettled([1, 2].map(() => createRun(owner._id, input,
    { public_id: asset.public_id, secure_url: asset.url }, 500)));
  assert.equal(result.filter((value) => value.status === "fulfilled").length, 1);
  assert.equal(result.find((value) => value.status === "rejected").reason.status, 409);
  assert.equal(await Auction.countDocuments({ createdBy: owner._id }), 1);
});

test("a failure inserting an outbox event rolls the accepted bid and price back", async () => {
  const lot = await run();
  await Outbox.create({ eventId: `auction:${lot._id}:1`, type: "bid.accepted", nextAttemptAt: relative(3600000) });
  await assert.rejects(acceptBid(lot._id, bidder, 2000, randomUUID()), { code: 11000 });
  assert.equal((await Auction.findById(lot._id)).currentBidMinor, 0);
  assert.equal(await BidEvent.countDocuments({ auctionId: lot._id }), 0);
});

test("closing contends with bids, selects the committed winner, and accrues the rounded fee once", async () => {
  const lot = await run();
  const before = await User.findById(bidder._id);
  const accepted = await bid(lot, "10.10").expect(201);
  await end(lot);
  const outcomes = await Promise.all([closeRun(lot._id), closeRun(lot._id), bid(lot, "10.11", otherCookie)]);
  assert.equal(outcomes.filter((value) => value === true).length, 1);
  assert.equal(outcomes[2].status, 409);
  const closed = await Auction.findById(lot._id);
  assert.equal(closed.outcome, "sold");
  assert.equal(String(closed.winningBidEventId), accepted.body.bidId);
  assert.equal(String(closed.highestBidder), bidder.id);
  assert.equal((await User.findById(bidder._id)).auctionsWon, before.auctionsWon + 1);
  assert.equal((await Commission.findOne({ auctionId: lot._id })).amountMinor, 51);
  assert.equal(await Commission.countDocuments({ auctionId: lot._id }), 1);
  await api.get(`${base}/auctionitem/auction/${lot.id}/payment-instructions`).set("Cookie", otherCookie).expect(404);
  await api.get(`${base}/auctionitem/auction/${lot.id}/payment-instructions`).set("Cookie", bidderCookie)
    .expect(200).expect(({ body }) => assert.equal(body.payment.bankTransfer.bankAccountNumber, "0000"));
});

test("no-bid auctions close unsold without fee, and admin cancellation keeps accepted history", async () => {
  const lot = await run({ startsAt: relative(-120000), endsAt: relative(-1000), status: "scheduled" });
  assert.equal(await closeRun(lot._id), true);
  assert.equal((await Auction.findById(lot._id)).outcome, "unsold");
  assert.equal(await Commission.countDocuments({ auctionId: lot._id }), 0);
  const active = await run();
  await bid(active, 20).expect(201);
  await write(api.delete(`${base}/auctionitem/delete/${active.id}`), sellerCookie).expect(409);
  await write(api.delete(`${base}/superadmin/auctionitem/delete/${active.id}`), adminCookie).expect(422);
  await write(api.delete(`${base}/superadmin/auctionitem/delete/${active.id}`), adminCookie)
    .send({ reason: "Synthetic cancellation reason" }).expect(200);
  await bid(active, 21).expect(409);
  assert.equal(await BidEvent.countDocuments({ auctionId: active._id }), 1);
  assert.equal((await Auction.findById(active._id)).cancellationReason, "Synthetic cancellation reason");
});

test("republishing creates exactly one linked run and preserves the old record", async () => {
  const owner = await makeUser("Auctioneer", "republish");
  const cookie = await login(owner);
  const lot = await run({ createdBy: owner._id, startsAt: relative(-120000), endsAt: relative(-1000) });
  await closeRun(lot._id);
  const action = () => write(api.put(`${base}/auctionitem/item/republish/${lot.id}`), cookie)
    .send({ startTime: relative(60000).toISOString(), endTime: relative(120000).toISOString() });
  const replies = await Promise.all([action(), action()]);
  assert.deepEqual(replies.map(({ status }) => status).sort(), [201, 409]);
  const next = replies.find(({ status }) => status === 201).body.auctionItem;
  assert.equal(next.previousRunId, lot.id);
  const old = await Auction.findById(lot._id);
  assert.equal(old.outcome, "unsold");
  assert.equal(String(old.successorRunId), next._id);
});

test("the default worker activates a due run and closes it after a restart", async () => {
  const lot = await run({ status: "scheduled" });
  await Job.create({ _id: `auction-activate:${lot.id}`, type: "auction-activate",
    resourceId: lot._id, nextAttemptAt: relative(-100) });
  const options = { logger, publisher: async () => {} };
  await createProcessor(options).tick();
  assert.equal((await Auction.findById(lot._id)).status, "active");
  await end(lot);
  await Job.create({ _id: `auction-close:${lot.id}`, type: "auction-close",
    resourceId: lot._id, nextAttemptAt: relative(-100) });
  await createProcessor(options).tick();
  const closed = await Auction.findById(lot._id);
  assert.equal(closed.status, "settled");
  assert.equal(closed.outcome, "unsold");
  assert.ok((await Job.findById(`auction-close:${lot.id}`)).completedAt);
});

test("an approved partial proof settles once, overpayment cannot deduct, and reconciliation stays balanced", async () => {
  const ownerAccount = await makeUser("Auctioneer", "commission");
  const ownerCookie = await login(ownerAccount);
  const sold = await run({ createdBy: ownerAccount._id });
  await bid(sold, "10.10").expect(201);
  await end(sold);
  await closeRun(sold._id);
  const key = randomUUID();
  const submit = (amount, requestKey) => write(api.post(`${base}/commission/proof`), ownerCookie, requestKey)
    .field({ amount, comment: "Synthetic manual payment" }).attach("proof", photo, "proof.png");
  await submit("0.52").expect(422);
  const response = await submit("0.25", key).expect(201);
  const proofId = response.body.commissionProof._id;
  await submit("0.25", key).expect(200).expect(({ body }) => assert.equal(body.commissionProof._id, proofId));
  await submit("0.26", key).expect(409);
  const second = await submit("0.35").expect(201);
  const approve = (id) => write(api.put(`${base}/superadmin/paymentproof/status/update/${id}`), adminCookie)
    .send({ status: "Approved" });
  await approve(proofId).expect(200);
  await approve(proofId).expect(200);
  await approve(second.body.commissionProof._id).expect(200);
  const results = await Promise.all([settleProof(proofId), settleProof(proofId)]);
  assert.equal(results.filter(Boolean).length, 1);
  await assert.rejects(settleProof(second.body.commissionProof._id), { code: "OVERPAYMENT" });
  await createProcessor({ logger, publisher: async () => {} }).tick();
  assert.equal((await Job.findById(`proof-settle:${second.body.commissionProof._id}`)).errorCode, "OVERPAYMENT");
  const owner = await User.findById(ownerAccount._id);
  assert.equal(owner.unpaidCommissionMinor, 26);
  assert.equal(await Commission.countDocuments({ proofId }), 1);
  assert.equal((await PaymentProof.findById(proofId)).appliedAmountMinor, 25);
  await api.get(`${base}/superadmin/reconciliation/${ownerAccount.id}`).set("Cookie", ownerCookie).expect(403);
  await api.get(`${base}/superadmin/reconciliation/${ownerAccount.id}`).set("Cookie", adminCookie).expect(200)
    .expect(({ body }) => assert.equal(body.reconciliation.balancesMatch, true));
});

test("worker retries definite failures and overlapping processors share one durable claim", async () => {
  const resourceId = new mongoose.Types.ObjectId();
  const id = "fixture-retry-unique";
  await Job.create({ _id: id, type: "auction-activate", resourceId, nextAttemptAt: relative(-1000) });
  let count = 0;
  const actions = {
    "auction-activate": async (resource) => {
      if (!resource.equals(resourceId)) return;
      count++;
      await wait(75);
      if (count === 1) throw new Error("Synthetic failure");
    },
    "auction-close": async () => {},
    "proof-settle": async () => {},
  };
  const options = { publisher: async () => {}, logger, actions };
  await Promise.all([createProcessor(options).tick(), createProcessor(options).tick()]);
  assert.equal(count, 1);
  const retried = await Job.findById(id);
  assert.equal(retried.attempts, 1);
  assert.equal(retried.errorCode, "JOB_FAILED");
  assert.ok(retried.nextAttemptAt > new Date());
  await Job.updateOne({ _id: id }, { $set: { nextAttemptAt: relative(-1) } });
  await Promise.all([createProcessor(options).tick(), createProcessor(options).tick()]);
  assert.equal(count, 2);
  assert.ok((await Job.findById(id)).completedAt);
});

test("a recovered SMTP attempt with uncertain outcome is surfaced without blind resend", async () => {
  const recipient = await makeUser("Bidder", "smtp-uncertain");
  const lot = await run({ outcome: "sold", status: "settled", highestBidder: recipient._id });
  const record = await Outbox.create({
    eventId: "fixture-ambiguous-smtp", type: "email.requested", nextAttemptAt: relative(-86400000),
    leaseUntil: relative(-1000), deliveryStartedAt: relative(-5000), attempts: 1,
    payload: { recipientId: recipient._id, auctionId: lot._id, notification: "winner" },
  });
  let fixtureSent = 0;
  const processor = createProcessor({ logger, frontendOrigin: origin, publisher: async () => {},
    mailer: { send: async ({ to }) => { if (to === recipient.email) fixtureSent++; } }, actions: {
      "auction-close": async () => {}, "auction-activate": async () => {}, "proof-settle": async () => {},
    },
  });
  await processor.tick();
  const outcome = await Outbox.findById(record._id);
  assert.equal(outcome.errorCode, "SMTP_OUTCOME_UNCERTAIN");
  assert.ok(outcome.failedAt);
  // Other committed notification fixtures can be delivered, but this record was never acknowledged.
  assert.ok(!outcome.completedAt);
  assert.equal(fixtureSent, 0);
});

test("Socket.IO rejects cross-origin and unverified private subscriptions and broadcasts only committed safe events", async () => {
  const lot = await run();
  const server = createServer();
  const realtime = attachSockets(server, settings, logger);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    await assert.rejects(socketConnect(url, null, "https://untrusted.example.test"));
    const guest = await socketConnect(url);
    const signedIn = await socketConnect(url, bidderCookie);
    const rooms = () => [...realtime.io.sockets.sockets.get(guest.id).rooms];
    assert.deepEqual(await guest.emitWithAck("auction:subscribe", `account:${bidder.id}`), { ok: false, code: "INVALID_AUCTION" });
    assert.ok(!rooms().some((room) => room.startsWith("account:")));
    assert.ok(realtime.io.sockets.sockets.get(signedIn.id).rooms.has(`account:${bidder.id}`));
    assert.deepEqual(await guest.emitWithAck("auction:subscribe", lot.id), { ok: true });
    const committed = await bid(lot, 20).expect(201);
    const event = await Outbox.findOne({ "payload.bidEventId": committed.body.bidId, type: "bid.accepted" }).lean();
    let seen = 0;
    guest.on("auction:update", () => { seen++; });
    await wait(50);
    assert.equal(seen, 0);
    const message = once(guest, "auction:update", { signal: AbortSignal.timeout(2000) });
    const processor = createProcessor({ logger, publisher: realtime.publish, actions: {
      "auction-close": async () => {}, "auction-activate": async () => {}, "proof-settle": async () => {},
    } });
    await processor.tick();
    const [update] = await message;
    assert.equal(update.eventId, event.eventId);
    assert.equal(update.currentBidMinor, 2000);
    assert.equal(update.version, committed.body.version);
    for (const name of ["bidderId", "sellerId", "userId", "profileImage", "email", "paymentMethods"]) {
      assert.ok(!Object.hasOwn(update, name));
    }
    guest.disconnect();
    await bid(lot, "20.01", otherCookie).expect(201);
    const reconnected = await socketConnect(url);
    assert.deepEqual(await reconnected.emitWithAck("auction:subscribe", lot.id), { ok: true });
    const snapshot = (await api.get(`${base}/auctionitem/public/${lot.id}/snapshot`).expect(200)).body.auction;
    assert.equal(snapshot.currentBidMinor, 2001);
    assert.equal(snapshot.version, update.version + 1);
    assert.deepEqual(nextAuctionUpdate(snapshot, update), { snapshot, refresh: false });
    assert.equal(nextAuctionUpdate(snapshot, { ...update, version: snapshot.version + 2 }).refresh, true);
    assert.strictEqual(mergeAuctionSnapshot(snapshot, { ...snapshot, version: 0 }), snapshot);
    const notice = await Outbox.findOne({ type: "notification.requested", "payload.auctionId": lot._id,
      "payload.notification": "outbid" }).lean();
    const mine = once(signedIn, "account:update", { signal: AbortSignal.timeout(1500) });
    let guestNotices = 0;
    reconnected.on("account:update", () => { guestNotices++; });
    await realtime.publish(notice);
    const [privateEvent] = await mine;
    assert.equal(privateEvent.type, "outbid");
    assert.ok(!JSON.stringify(privateEvent).includes(bidder.id));
    assert.equal(guestNotices, 0);
    await write(api.post(`${base}/user/logout`), bidderCookie).expect(200);
    await realtime.publish(notice);
    assert.ok(!realtime.io.sockets.sockets.get(signedIn.id).rooms.has(`account:${bidder.id}`));
  } finally {
    for (const socket of clients) socket.disconnect();
    await new Promise((resolve) => realtime.io.close(resolve));
  }
});
