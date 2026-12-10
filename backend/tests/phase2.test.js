import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import request from "supertest";
import sharp from "sharp";
import { createApp, createLogger } from "../app.js";
import { parseConfig } from "../configuration/env.js";
import { connection } from "../database/connection.js";
import { cloudMedia } from "../integrations/media.js";
import { transactionCapability, withMongoTransaction } from "../database/transactions.js";
import { Auction } from "../models/auctionSchema.js";
import { Bid } from "../models/bidSchema.js";
import { BidEvent } from "../models/bidEventSchema.js";
import { Commission } from "../models/commissionSchema.js";
import { PaymentProof } from "../models/commissionProofSchema.js";
import { Outbox } from "../models/outboxSchema.js";
import { Session } from "../models/sessionSchema.js";
import { User } from "../models/userSchema.js";
import { toMinorUnits } from "../utils/money.js";
import { auctionDate } from "../utils/dates.js";
import { startFixtureDatabase } from "./helpers/mongodb.js";

const origin = "https://phase2.test";
const base = "/api/v1";
const password = "synthetic-phase2-password";
const profileImage = { public_id: "fixture/profile", url: "https://example.test/profile.png" };
const image = { public_id: "fixture/lot", url: "https://example.test/lot.png" };
const notifications = new EventEmitter();
const logger = createLogger("silent");
let database;
let settings;
let api;
let seller;
let bidder;
let admin;
let recovering;
let png;
let live;
let closed;
let pending;

const csrf = (call) => call.set("Origin", origin).set("X-StarkBid-CSRF", "1").set("Idempotency-Key", randomUUID());
const modelList = [User, Session, Auction, Bid, BidEvent, PaymentProof, Commission, Outbox];
const date = (hours) => new Date(Date.now() + hours * 3600000);

function config(uri) {
  return parseConfig({
    NODE_ENV: "production", MONGO_URI: uri, MONGO_DB_NAME: "starkbid_phase2_fixture",
    FRONTEND_URL: origin, JWT_SECRET_KEY: "only-a-synthetic-fixture-signing-secret",
    CLOUDINARY_CLOUD_NAME: "fixture", CLOUDINARY_API_KEY: "fixture", CLOUDINARY_API_SECRET: "fixture",
    MARKET_CURRENCY: "INR", RECOVERY_ENABLED: "true", RECOVERY_URL: `${origin}/reset`,
    SMTP_HOST: "smtp.example.test", SMTP_PORT: "587", SMTP_MAIL: "support@example.test", SMTP_PASSWORD: "fixture",
  });
}

async function login(email, credential = password) {
  const response = await csrf(api.post(`${base}/user/login`)).send({ email, password: credential }).expect(200);
  return response.headers["set-cookie"][0].split(";")[0];
}

function user(email, role, extras = {}) {
  return User.create({ email, normalizedEmail: email, role, userName: "Phase 2 fixture",
    profileImage, password, address: "Synthetic address", phone: "+12025550123", ...extras });
}

before(async () => {
  database = await startFixtureDatabase({ replicaSet: true });
  settings = config(database.uri);
  await connection(settings);
  for (const model of modelList) {
    await model.createCollection();
    await model.createIndexes();
  }
  api = request(createApp({
    settings, logger,
    engineReady: () => true,
    media: {
      upload: async () => ({ public_id: "fixture/upload", secure_url: "https://example.test/upload.png", format: "png" }),
      remove: async () => {},
    },
    mailer: { send: async (message) => { notifications.emit("message", message); } },
  }));
  seller = await user("seller@example.test", "Auctioneer", { unpaidCommission: 100 });
  bidder = await user("bidder@example.test", "Bidder");
  admin = await user("admin@example.test", "Super Admin");
  recovering = await user("recover@example.test", "Bidder", { createdAt: new Date("2024-04-10T00:00:00Z") });
  png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } }).png().toBuffer();
  const shared = { title: "Lens [fixture]", description: "Private owner only", category: "Optics",
    condition: "Used", image, startingBid: 10, createdBy: seller._id };
  live = await Auction.create({ ...shared, startsAt: date(-1), endsAt: date(1), currency: "INR",
    startingBidMinor: 1000, currentBidMinor: 1800, currentBid: 18 });
  closed = await Auction.create({ ...shared, title: "Closed legacy lot", startTime: date(-24).toISOString(),
    endTime: date(-1).toISOString(), currentBid: 15, highestBidder: bidder._id });
  pending = await Auction.create({ ...shared, title: "Awaiting a trustworthy outcome", startTime: date(-24).toISOString(),
    endTime: date(-1).toISOString(), currentBid: 12, commissionCalculated: true });
  await Bid.create({ amount: 15, auctionItem: closed._id, bidder: { id: bidder._id } });
  await Bid.create({ amount: 12, auctionItem: pending._id, bidder: { id: bidder._id } });
  await BidEvent.create({
    auctionId: live._id, bidderId: bidder._id, amountMinor: 1250, currency: "INR",
    acceptedAt: date(-0.1), sequence: 1, idempotencyKey: "fixture-first-bid",
  });
});

after(async () => {
  await mongoose.disconnect();
  await database?.stop();
});

test("exact money and explicit UTC offsets are validated", () => {
  assert.equal(toMinorUnits("10.01"), 1001);
  assert.equal(toMinorUnits(0.29), 29);
  assert.equal(toMinorUnits("0.001"), null);
  assert.equal(toMinorUnits("90071992547409.92"), null);
  assert.equal(auctionDate("2030-01-01T00:30:00+05:30").toISOString(), "2029-12-31T19:00:00.000Z");
  assert.equal(auctionDate("2030-02-30T00:00:00Z"), null);
  assert.equal(auctionDate("2030-01-01T00:30:00"), null);
});

test("Cloudinary media adapters sign with their own injected settings", () => {
  const first = cloudMedia({ cloud_name: "first-fixture", api_key: "fixture-first", api_secret: "synthetic-a" });
  const second = cloudMedia({ cloud_name: "second-fixture", api_key: "fixture-second", api_secret: "synthetic-b" });
  assert.match(new URL(first.proofLink("fixture", "png")).pathname, /first-fixture/);
  assert.match(new URL(second.proofLink("fixture", "png")).pathname, /second-fixture/);
});

test("MongoDB reports replica set capability and commits and aborts multi-model writes", async () => {
  assert.deepEqual(await transactionCapability(mongoose.connection.db), { kind: "replicaSet", supported: true });
  await withMongoTransaction(mongoose.connection, async (session) => {
    await Commission.create([{ amount: 1, amountMinor: 100, currency: "INR", operationKey: "fixture-commit" }], { session });
    await Outbox.create([{ eventId: "fixture-commit", type: "commission.settled", nextAttemptAt: new Date() }], { session });
  });
  assert.ok(await Commission.exists({ operationKey: "fixture-commit" }));
  assert.ok(await Outbox.exists({ eventId: "fixture-commit" }));
  await assert.rejects(withMongoTransaction(mongoose.connection, async (session) => {
    await Commission.create([{ amount: 1, amountMinor: 100, currency: "INR", operationKey: "fixture-abort" }], { session });
    await Outbox.create([{ eventId: "fixture-abort", type: "commission.settled", nextAttemptAt: new Date() }], { session });
    throw new Error("abort fixture");
  }), /abort fixture/);
  assert.equal(await Commission.exists({ operationKey: "fixture-abort" }), null);
  assert.equal(await Outbox.exists({ eventId: "fixture-abort" }), null);
});

test("unsupported MongoDB topology fails without invoking the transaction operation", async () => {
  const connection = { db: { admin: () => ({ command: async () => ({ logicalSessionTimeoutMinutes: 30, maxWireVersion: 25 }) }) } };
  await assert.rejects(withMongoTransaction(connection, () => assert.fail("unavailable transaction used")),
    { code: "TRANSACTIONS_UNAVAILABLE" });
});

test("schema indexes are built and enforce normalization, event idempotency and ledger identity", async () => {
  const UserIndexes = await User.collection.indexes();
  const emailIndex = UserIndexes.find(({ name }) => name === "user_normalized_email_unique");
  assert.equal(emailIndex.unique, true);
  assert.deepEqual(emailIndex.partialFilterExpression, { normalizedEmail: { $type: "string" } });
  assert.ok((await Auction.collection.indexes()).some(({ name }) => name === "auction_owner_ending"));
  assert.ok((await PaymentProof.collection.indexes()).some(({ name }) => name === "proof_seller_date"));
  assert.ok((await Session.collection.indexes()).some((index) => index.expireAfterSeconds === 0));
  await assert.rejects(user("seller@example.test", "Bidder"), { code: 11000 });
  await assert.rejects(BidEvent.create({
    auctionId: live._id, bidderId: bidder._id, amountMinor: 1300, currency: "INR",
    acceptedAt: date(0), sequence: 2, idempotencyKey: "fixture-first-bid",
  }), { code: 11000 });
  await assert.rejects(Outbox.create({
    eventId: "fixture-commit", type: "commission.settled", nextAttemptAt: new Date(),
  }), { code: 11000 });
  await assert.rejects(new BidEvent({ amountMinor: 9.1 }).validate(), { name: "ValidationError" });
});

test("public discovery is bounded, uses literal filters, and omits private IDs", async () => {
  const result = await api.get(`${base}/auctionitem/discovery`)
    .query({ q: "[fixture]", status: "active", sort: "price-asc", page: 1, limit: 1, minPrice: "17.99" }).expect(200);
  assert.equal(result.body.items[0]._id, live.id);
  assert.equal(result.body.items[0].currentBidMinor, 1800);
  assert.equal(result.body.items[0].status, "active");
  assert.deepEqual(result.body.page, { number: 1, limit: 1, hasNext: false });
  await api.get(`${base}/auctionitem/discovery`).query({ limit: 51 }).expect(422);
  await api.get(`${base}/auctionitem/discovery`).query({ page: ["1", "2"] }).expect(422);
  const legacy = await api.get(`${base}/auctionitem/public/${closed.id}`).expect(200);
  assert.equal(legacy.body.auctionItem.status, "ended");
  assert.ok(!Object.hasOwn(legacy.body.auctionItem, "currency"));
  assert.ok(!Object.hasOwn(legacy.body.auctionItem, "createdBy"));
  assert.ok(!Object.hasOwn(legacy.body.auctionItem, "highestBidder"));
});

test("creation writes canonical dates and minor units while v1 keeps major units", async () => {
  const creator = await user("creator@example.test", "Auctioneer");
  const cookie = await login(creator.email);
  const start = date(2);
  const result = await csrf(api.post(`${base}/auctionitem/create`)).set("Cookie", cookie)
    .field({ title: "New lens", category: "Optics", condition: "New", description: "Fixture", startingBid: "15.29",
      startTime: start.toString(), endTime: date(4).toString() }).attach("image", png, "image.png").expect(201);
  const record = await Auction.findById(result.body.auctionItem._id);
  assert.equal(record.startsAt.getTime(), Math.floor(start.getTime() / 1000) * 1000);
  assert.equal(record.startingBidMinor, 1529);
  assert.equal(result.body.auctionItem.startingBid, 15.29);
  assert.equal(result.body.auctionItem.currency, "INR");
});

test("explicitly approved INR is the default for new auction prices", async () => {
  const creator = await user("no-currency@example.test", "Auctioneer");
  const cookie = await login(creator.email);
  const unassigned = request(createApp({ settings: { ...settings, marketCurrency: undefined }, logger, engineReady: () => true,
    media: { upload: async () => ({ public_id: "fixture/upload", secure_url: "https://example.test/lot.png" }) },
  }));
  const result = await csrf(unassigned.post(`${base}/auctionitem/create`)).set("Cookie", cookie)
    .field({ title: "Currency unassigned", category: "Optics", condition: "New", description: "Fixture", startingBid: "0.29",
      startTime: date(2).toISOString(), endTime: date(4).toISOString() }).attach("image", png, "image.png").expect(201);
  const record = await Auction.findById(result.body.auctionItem._id);
  assert.equal(record.startingBidMinor, 29);
  assert.equal(record.currency, "INR");
  assert.equal(result.body.auctionItem.currency, "INR");
});

test("private history uses source-aware timestamps and My Bids uses only committed winners", async () => {
  const cookie = await login(bidder.email);
  await api.get(`${base}/auctionitem/auction/${closed.id}/bids`).expect(401);
  const history = await api.get(`${base}/auctionitem/auction/${closed.id}/bids`).set("Cookie", cookie).expect(200);
  assert.deepEqual(history.body.items[0], { amount: 15, acceptedAt: null, source: "legacy-summary" });
  const result = await api.get(`${base}/bid/mine`).set("Cookie", cookie).expect(200);
  const states = Object.fromEntries(result.body.items.map((row) => [row.auction._id, row.participation]));
  assert.equal(states[live.id], "outbid");
  assert.equal(states[closed.id], "won");
  assert.equal(states[pending.id], "awaiting-result");
  const won = await api.get(`${base}/bid/mine?status=won`).set("Cookie", cookie).expect(200);
  assert.deepEqual(won.body.items.map((row) => row.auction._id), [closed.id]);
});

test("profile and private commission history are scoped with explicit DTOs", async () => {
  const cookie = await login(seller.email);
  await csrf(api.patch(`${base}/user/me`)).set("Cookie", cookie).send({ role: "Super Admin" }).expect(422);
  const profile = await csrf(api.patch(`${base}/user/me`)).set("Cookie", cookie)
    .send({ userName: "Updated fixture" }).expect(200);
  assert.equal(profile.body.user.userName, "Updated fixture");
  const submitted = await csrf(api.post(`${base}/commission/proof`)).set("Cookie", cookie)
    .field({ amount: "12.35", comment: "test proof" }).attach("proof", png, "proof.png").expect(201);
  assert.equal(submitted.body.commissionProof.amountMinor, 1235);
  const result = await api.get(`${base}/commission/history`).set("Cookie", cookie).expect(200);
  assert.equal(result.body.items[0]._id, submitted.body.commissionProof._id);
  assert.ok(!Object.hasOwn(result.body.items[0], "proof"));
  await api.get(`${base}/commission/history`).set("Cookie", await login(bidder.email)).expect(403);
});

test("single-use recovery keeps generic responses and invalidates the previous cookie", async () => {
  const oldCookie = await login(recovering.email);
  const mail = once(notifications, "message", { signal: AbortSignal.timeout(5000) });
  const known = await csrf(api.post(`${base}/user/password/forgot`)).send({ email: recovering.email }).expect(202);
  const unknown = await csrf(api.post(`${base}/user/password/forgot`)).send({ email: "unknown@example.test" }).expect(202);
  assert.deepEqual(known.body, unknown.body);
  const [message] = await mail;
  const url = new URL(message.text.split("\n").find((line) => line.startsWith(origin)));
  const token = new URLSearchParams(url.hash.slice(1)).get("token");
  assert.ok(token);
  const stored = await User.findById(recovering._id).select("+recovery").lean();
  assert.ok(stored.recovery.digest);
  assert.notEqual(stored.recovery.digest, token);
  const changed = "a-new-fixture-password";
  const reset = () => csrf(api.post(`${base}/user/password/reset`)).send({ token, password: changed });
  const outcomes = await Promise.all([reset(), reset()]);
  assert.deepEqual(outcomes.map(({ status }) => status).sort(), [200, 422]);
  await api.get(`${base}/user/me`).set("Cookie", oldCookie).expect(401);
  await login(recovering.email, changed);
});

test("admin analytics returns a bounded UTC year with v1 arrays and separates legacy amounts", async () => {
  const cookie = await login(admin.email);
  await Commission.create({ amount: 30, createdAt: new Date("2024-04-10T00:00:00Z") });
  await Commission.create({ amount: 154, amountMinor: 15400, currency: "INR", operationKey: "year-fixture",
    createdAt: new Date("2024-04-20T00:00:00Z") });
  await Commission.create({ amount: 300, createdAt: new Date("2023-04-10T00:00:00Z") });
  const registrations = await api.get(`${base}/superadmin/users/getall?year=2024`).set("Cookie", cookie).expect(200);
  assert.equal(registrations.body.biddersArray[3], 1);
  const revenue = await api.get(`${base}/superadmin/monthlyincome?year=2024`).set("Cookie", cookie).expect(200);
  assert.equal(revenue.body.totalMonthlyRevenue[3], 184);
  assert.equal(revenue.body.legacyMonthlyRevenue[3], 30);
  assert.equal(revenue.body.inrMonthlyRevenueMinor[3], 15400);
  await api.get(`${base}/superadmin/monthlyincome?year=2200`).set("Cookie", cookie).expect(422);
});

test("OpenAPI documents all mounted v1 methods and resolves internal references", async () => {
  const spec = JSON.parse(await readFile(new URL("../../docs/openapi.json", import.meta.url), "utf8"));
  const groups = {
    auctionitem: "auctionItemRoutes", bid: "bidRoutes", commission: "commissionRouter",
    superadmin: "superAdminRoutes", user: "userRoutes",
  };
  const implemented = [];
  for (const [prefix, file] of Object.entries(groups)) {
    const code = await readFile(new URL(`../router/${file}.js`, import.meta.url), "utf8");
    for (const [, method, path] of code.matchAll(/router\.(get|post|put|patch|delete)\("([^"]+)"/g)) {
      implemented.push(`${method} /${prefix}${path.replace(/:(\w+)/g, "{$1}")}`);
    }
  }
  const documented = Object.entries(spec.paths).flatMap(([path, operations]) =>
    Object.keys(operations).map((method) => `${method} ${path}`));
  assert.deepEqual(documented.sort(), implemented.sort());
  for (const [, reference] of JSON.stringify(spec).matchAll(/"\$ref":"#\/([^"]+)"/g)) {
    const target = reference.split("/").reduce((object, field) => object?.[field], spec);
    assert.ok(target, reference);
  }
});
