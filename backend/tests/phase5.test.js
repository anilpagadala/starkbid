import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import mongoose from "mongoose";
import sharp from "sharp";
import request from "supertest";
import { createApp, createLogger } from "../app.js";
import { parseConfig } from "../configuration/env.js";
import { enginePreflight } from "../engine/preflight.js";
import { verifySnapshotRead } from "../database/transactions.js";
import { localMailOutbox, localMediaStorage } from "../integrations/localAdapters.js";
import { createProcessor } from "../engine/worker.js";
import { connection } from "../database/connection.js";
import { settleProof } from "../engine/commissions.js";
import { Auction } from "../models/auctionSchema.js";
import { BidEvent } from "../models/bidEventSchema.js";
import { Commission } from "../models/commissionSchema.js";
import { PaymentProof } from "../models/commissionProofSchema.js";
import { Job } from "../models/jobSchema.js";
import { Outbox } from "../models/outboxSchema.js";
import { Session } from "../models/sessionSchema.js";
import { User } from "../models/userSchema.js";
import { startFixtureDatabase } from "./helpers/mongodb.js";

const origin = "https://phase5.example.test";
const root = "/api/v1";
const secret = () => randomBytes(24).toString("base64url");
const password = secret();
const asset = { public_id: "fixture/phase5", url: "https://example.test/fixture.png" };
const logger = createLogger("silent");
const mailbox = [];
let fixture, api, photo, bidder, seller, otherSeller, admin;

function principal(role, name, extras = {}) {
  return User.create({ role, email: `${name}@example.test`, userName: name, profileImage: asset,
    phone: "+12025550123", address: "Synthetic address", password, ...extras });
}

function write(req, cookie) {
  const call = req.set("Origin", origin).set("X-StarkBid-CSRF", "1").set("Idempotency-Key", randomUUID());
  return cookie ? call.set("Cookie", cookie) : call;
}

const cookieOf = (response) => response.headers["set-cookie"][0].split(";")[0];
async function signIn(user, value = password) {
  return cookieOf(await write(api.post(`${root}/user/login`)).send({ email: user.email, password: value }).expect(200));
}

async function mailFor(email) {
  for (let index = 0; index < 40; index++) {
    const message = mailbox.findLast(({ to }) => to === email);
    if (message) return message;
    await pause(25);
  }
  assert.fail("No fixture email arrived.");
}

function tokenOf(mail) {
  const [url] = mail.text.match(/https:\/\/[^\s]+/g);
  return new URLSearchParams(new URL(url).hash.slice(1)).get("token");
}

before(async () => {
  fixture = await startFixtureDatabase({ replicaSet: true });
  const settings = parseConfig({
    NODE_ENV: "test", MONGO_URI: fixture.uri, MONGO_DB_NAME: "starkbid_phase5_fixture", FRONTEND_URL: origin,
    JWT_SECRET_KEY: secret() + secret(), CLOUDINARY_CLOUD_NAME: "fixture", CLOUDINARY_API_KEY: "fixture",
    CLOUDINARY_API_SECRET: "fixture", RECOVERY_ENABLED: "true", RECOVERY_URL: `${origin}/account/reset`,
    SMTP_HOST: "mail.example.test", SMTP_PORT: "2525", SMTP_MAIL: "service@example.test", SMTP_PASSWORD: "fixture",
  });
  await connection(settings);
  for (const model of [Auction, BidEvent, Commission, PaymentProof, Job, Outbox, Session, User]) {
    await model.createCollection();
    await model.createIndexes();
  }
  api = request(createApp({ settings, logger, engineReady: () => true, mailer: { send: async (message) => { mailbox.push(message); } },
    media: { upload: async () => ({ public_id: randomUUID(), secure_url: asset.url, format: "png" }),
      remove: async () => {}, proofLink: () => asset.url },
  }));
  [bidder, seller, otherSeller, admin, photo] = await Promise.all([
    principal("Bidder", "bidder"), principal("Auctioneer", "seller"), principal("Auctioneer", "other-seller"),
    principal("Super Admin", "admin"), sharp({ create: { width: 3, height: 3, channels: 3, background: "green" } }).png().toBuffer(),
  ]);
});

after(async () => { await mongoose.disconnect(); await fixture?.stop(); });

test("authentication provides safe persisted profile edits and revocable sessions", async () => {
  const first = await signIn(bidder);
  const other = await signIn(bidder);
  const own = await api.get(`${root}/user/me`).set("Cookie", first).expect(200);
  assert.ok(Date.parse(own.body.sessionExpiresAt) > Date.now());
  assert.equal(own.body.user.password, undefined);
  assert.equal(own.body.user.paymentMethods, undefined);
  await write(api.patch(`${root}/user/me`), first).send({ email: "ignored@example.test" }).expect(422);
  const updated = await write(api.patch(`${root}/user/me`), first).send({ userName: "Updated bidder" }).expect(200);
  await write(api.patch(`${root}/user/me/image`)).attach("profileImage", photo, "profile.png").expect(401);
  const image = await write(api.patch(`${root}/user/me/image`), first).attach("profileImage", photo, "profile.png").expect(200);
  assert.deepEqual(Object.keys(image.body.user.profileImage), ["url"]);
  assert.notEqual((await User.findById(bidder._id)).profileImage.public_id, asset.public_id);
  assert.equal(updated.body.user.userName, "Updated bidder");
  await write(api.post(`${root}/user/sessions/revoke-others`), first).send({ currentPassword: "wrong" }).expect(422);
  const renewed = cookieOf(await write(api.post(`${root}/user/sessions/revoke-others`), first).send({ currentPassword: password }).expect(200));
  await api.get(`${root}/user/me`).set("Cookie", other).expect(401);
  await api.get(`${root}/user/me`).set("Cookie", first).expect(401);
  await api.get(`${root}/user/me`).set("Cookie", renewed).expect(200);
  await write(api.post(`${root}/user/logout`), renewed).expect(200);
  await api.get(`${root}/user/me`).set("Cookie", renewed).expect(401);
});

test("password recovery has a generic response, expires, and revokes sessions after one successful reset", async () => {
  const user = await principal("Bidder", "recovery");
  const existing = await signIn(user);
  const known = () => write(api.post(`${root}/user/password/forgot`)).send({ email: user.email });
  const generic = await write(api.post(`${root}/user/password/forgot`)).send({ email: "missing@example.test" }).expect(202);
  assert.deepEqual((await known().expect(202)).body, generic.body);
  const link = tokenOf(await mailFor(user.email));
  const pending = await User.findById(user._id).select("+recovery").lean();
  assert.notEqual(pending.recovery.digest, link);
  await User.updateOne({ _id: user._id }, { $set: { "recovery.expiresAt": new Date(Date.now() - 1000) } });
  const reset = (token, value) => write(api.post(`${root}/user/password/reset`)).send({ token, password: value });
  await reset(link, secret()).expect(422);
  mailbox.splice(0);
  await known().expect(202);
  const next = tokenOf(await mailFor(user.email));
  const changed = secret();
  await reset(next, changed).expect(200);
  await reset(next, secret()).expect(422);
  await api.get(`${root}/user/me`).set("Cookie", existing).expect(401);
  const updatedCookie = await signIn(user, changed);
  await write(api.post(`${root}/user/password/change`), updatedCookie).send({ currentPassword: changed, password: secret() }).expect(200);
  await api.get(`${root}/user/me`).set("Cookie", updatedCookie).expect(401);
});

test("email change verifies the new address for the requesting principal and rotates the session", async () => {
  const user = await principal("Bidder", "email-change");
  const cookie = await signIn(user);
  const unrelated = await signIn(bidder);
  const newEmail = "verified-change@example.test";
  const input = { email: newEmail, currentPassword: password };
  await write(api.post(`${root}/user/email/change`), cookie).send({ ...input, currentPassword: "wrong" }).expect(422);
  const started = await write(api.post(`${root}/user/email/change`), cookie).send(input).expect(202);
  assert.equal(started.body.token, undefined);
  assert.equal((await User.findById(user._id)).email, user.email);
  const token = tokenOf(await mailFor(newEmail));
  assert.notEqual((await User.findById(user._id).select("+emailChange")).emailChange.digest, token);
  const verify = (session) => write(api.post(`${root}/user/email/verify`), session).send({ token });
  await verify(unrelated).expect(422);
  const updated = await verify(cookie).expect(200);
  assert.equal(updated.body.user.email, newEmail);
  assert.equal(updated.body.user.emailChange, undefined);
  await verify(cookieOf(updated)).expect(422);
  await api.get(`${root}/user/me`).set("Cookie", cookie).expect(401);
  await signIn({ email: newEmail });
});

test("payout changes require reauthentication and stay private to the seller", async () => {
  const a = await signIn(seller);
  const b = await signIn(seller);
  const other = await signIn(bidder);
  const input = { bankName: "Fixture Bank", bankAccountName: "Fixture Seller", bankAccountNumber: "01234567",
    easypaisaAccountNumber: "1234567890", paypalEmail: "payout-fixture@example.test", currentPassword: password };
  const change = (cookie, values) => write(api.patch(`${root}/user/me/payout`), cookie).send(values);
  await change(other, input).expect(403);
  await change(a, { ...input, currentPassword: "wrong" }).expect(422);
  const result = await change(a, input).expect(200);
  assert.equal(result.body.user.paymentMethods.bankTransfer.bankAccountNumber, "01234567");
  await api.get(`${root}/user/me`).set("Cookie", b).expect(401);
  await api.get(`${root}/user/me`).set("Cookie", cookieOf(result)).expect(200);
  const publicData = await api.get(`${root}/user/leaderboard`).expect(200);
  assert.doesNotMatch(JSON.stringify(publicData.body), /01234567|paymentMethods|password/);
});

test("seller run lists and inspection are owner scoped, and republication preserves the cancelled predecessor", async () => {
  const session = await signIn(seller);
  const admins = await signIn(admin);
  const outsider = await signIn(otherSeller);
  const start = new Date(Date.now() + 3600000).toISOString();
  const end = new Date(Date.now() + 7200000).toISOString();
  const create = await write(api.post(`${root}/auctionitem/create`), session)
    .field({ title: "Searchable fixture", description: "Synthetic auction.", category: "Collectibles", condition: "Used",
      startingBid: "20.75", startTime: start, endTime: end }).attach("image", photo, "lot.png").expect(201);
  const id = create.body.auctionItem._id;
  await api.get(`${root}/auctionitem/managed/${id}`).set("Cookie", outsider).expect(404);
  await api.get(`${root}/auctionitem/managed/${id}`).set("Cookie", admins).expect(200);
  const page = await api.get(`${root}/auctionitem/mine?q=Searchable&status=scheduled&limit=1`).set("Cookie", session).expect(200);
  assert.equal(page.body.items[0]._id, id);
  assert.equal(page.body.page.hasNext, false);
  await write(api.delete(`${root}/superadmin/auctionitem/delete/${id}`), admins).send({}).expect(422);
  await write(api.delete(`${root}/auctionitem/delete/${id}`), session).send({ reason: "Synthetic cancellation" }).expect(200);
  const republished = await write(api.put(`${root}/auctionitem/item/republish/${id}`), session).send({ startTime: start, endTime: end }).expect(201);
  assert.equal(republished.body.auctionItem.previousRunId, id);
  const original = await api.get(`${root}/auctionitem/managed/${id}`).set("Cookie", session).expect(200);
  assert.equal(original.body.auctionItem.status, "cancelled");
  assert.equal(original.body.auctionItem.cancellationReason, "Synthetic cancellation");
  assert.equal(original.body.auctionItem.successorRunId, republished.body.auctionItem._id);
});

test("bidder overview counts only accepted bids and waits for canonical settlement", async () => {
  const session = await signIn(bidder);
  const times = { startsAt: new Date(Date.now() - 7200000), endsAt: new Date(Date.now() - 3600000) };
  const lot = await Auction.create({ ...times, createdBy: seller._id, title: "Immutable fixture run", image: asset,
    engineVersion: 1, status: "active", revision: 1, bidCount: 1, currency: "INR", startingBidMinor: 1200,
    currentBidMinor: 1601, startingBid: 12, currentBid: 16.01, highestBidder: bidder._id });
  await BidEvent.create({ auctionId: lot._id, bidderId: bidder._id, amountMinor: 1601, currency: "INR",
    sequence: 1, auctionVersion: 1, idempotencyKey: randomUUID(), acceptedAt: times.startsAt });
  const overview = await api.get(`${root}/bid/overview`).set("Cookie", session).expect(200);
  assert.equal(overview.body.overview.committedBids, 1);
  assert.equal(overview.body.overview.counts["awaiting-result"], 1);
  const rows = await api.get(`${root}/bid/mine?q=Immutable`).set("Cookie", session).expect(200);
  assert.equal(rows.body.items[0].participation, "awaiting-result");
});

test("partial commission proofs apply once, reject overpayment, and keep the preview admin-only", async () => {
  const owner = await principal("Auctioneer", "commission", { unpaidCommissionMinor: 6000 });
  const sellerSession = await signIn(owner);
  const adminSession = await signIn(admin);
  const upload = (amount) => write(api.post(`${root}/commission/proof`), sellerSession).field({ amount }).attach("proof", photo, "proof.png");
  await upload("60.01").expect(422);
  const { body } = await upload("20.01").expect(201);
  const id = body.commissionProof._id;
  await api.get(`${root}/superadmin/paymentproof/${id}/media`).set("Cookie", sellerSession).expect(403);
  await api.get(`${root}/superadmin/paymentproof/${id}/media`).set("Cookie", adminSession).expect(302);
  const review = (status) => write(api.put(`${root}/superadmin/paymentproof/status/update/${id}`), adminSession).send({ status });
  await review("Rejected").expect(422);
  await review("Approved").expect(200);
  assert.equal(await settleProof(id), true);
  assert.equal(await settleProof(id), false);
  await review("Rejected").expect(409);
  const overview = await api.get(`${root}/commission/overview`).set("Cookie", sellerSession).expect(200);
  assert.equal(overview.body.overview.outstandingMinor, 3999);
  assert.equal(overview.body.overview.settledMinor, "2001");
  const ledger = await api.get(`${root}/commission/settlements`).set("Cookie", sellerSession).expect(200);
  assert.equal(ledger.body.items[0].proofId, id);
  const history = await api.get(`${root}/commission/history?status=Settled`).set("Cookie", sellerSession).expect(200);
  assert.ok(history.body.items[0].settledAt);
  assert.equal(history.body.items[0].proof, undefined);
});

test("admin date buckets distinguish UTC registrations, commission and sale value and block other roles", async () => {
  const dates = { start: new Date("2025-01-31T23:59:59.999Z"), next: new Date("2025-02-01T00:00:00Z") };
  const sellerId = seller._id;
  await principal("Bidder", "january-bidder", { createdAt: dates.start });
  await principal("Auctioneer", "february-seller", { createdAt: dates.next });
  await Auction.create({ createdBy: sellerId, title: "Past fixture", image: asset, createdAt: dates.start,
    closedAt: dates.next, status: "settled", outcome: "sold", currency: "INR", engineVersion: 1,
    startingBidMinor: 10000, currentBidMinor: 20001 });
  await Commission.create([
    { user: sellerId, kind: "auction-accrual", operationKey: randomUUID(), currency: "INR", amountMinor: 1000, createdAt: dates.next },
    { user: sellerId, kind: "proof-settlement", operationKey: randomUUID(), currency: "INR", amountMinor: 405, createdAt: dates.next },
  ]);
  const path = `${root}/superadmin/overview?from=2025-01-01&to=2025-03-31`;
  await api.get(path).set("Cookie", await signIn(bidder)).expect(403);
  const elevated = await signIn(admin);
  const { body: { overview } } = await api.get(path).set("Cookie", elevated).expect(200);
  assert.deepEqual(overview.buckets.map((row) => row.date), ["2025-01-01", "2025-02-01", "2025-03-01"]);
  assert.equal(overview.buckets[0].bidders, 1);
  assert.equal(overview.buckets[1].auctioneers, 1);
  assert.equal(overview.buckets[1].completed, 1);
  assert.equal(overview.metrics.saleMinor, "20001");
  assert.equal(overview.metrics.assessedMinor, "1000");
  assert.equal(overview.metrics.collectedMinor, "405");
  await api.get(`${root}/superadmin/overview?from=2010-01-01&to=2025-02-01`).set("Cookie", elevated).expect(422);
});

test("international phone writes normalize country formats and preserve existing ambiguous numbers", async () => {
  const account = await principal("Bidder", "legacy-phone", { phone: "01234567890" });
  const session = await signIn(account);
  const profile = (input) => write(api.patch(`${root}/user/me`), session).send(input);
  await profile({ address: "Updated synthetic address" }).expect(200);
  assert.equal((await User.findById(account._id)).phone, "01234567890");
  for (const invalid of ["9876543210", "+91 123", "+1 202 555 0123 ext. 5", 12025550123]) {
    await profile({ phone: invalid }).expect(422);
  }
  for (const [input, canonical] of [
    ["+91 98765 43210", "+919876543210"],
    ["+1 (202) 555-0123", "+12025550123"],
    ["+44 7400 123456", "+447400123456"],
    ["+971 50 123 4567", "+971501234567"],
    ["+61 412 345 678", "+61412345678"],
  ]) {
    const result = await profile({ phone: input }).expect(200);
    assert.equal(result.body.user.phone, canonical);
    assert.equal((await User.findById(account._id)).phone, canonical);
  }
  const register = (phone) => write(api.post(`${root}/user/register`)).field({
    userName: "Phone fixture", email: "phone-fixture@example.test", address: "Synthetic address", password,
    role: "Bidder", phone,
  }).attach("profileImage", photo, "profile.png");
  await register("9876543210").expect(422);
  const created = await register("+91 98765-43210").expect(201);
  assert.equal(created.body.user.phone, "+919876543210");
});

test("profile pictures are optional for both registration roles and can be replaced or removed", async () => {
  const endpoint = `${root}/user/me/image`;
  await write(api.delete(endpoint)).expect(401);
  for (const role of ["Bidder", "Auctioneer"]) {
    const email = `optional-${role.toLowerCase()}@example.test`;
    const registration = () => write(api.post(`${root}/user/register`)).field({
      userName: `${role} avatar fixture`, email, address: "Synthetic address", phone: "+12025550100", password, role,
      ...(role === "Auctioneer" && { bankAccountNumber: "000001", bankAccountName: "Fixture seller", bankName: "Fixture Bank",
        easypaisaAccountNumber: "000001", paypalEmail: email }),
    });
    await registration().attach("profileImage", Buffer.from("invalid image"), "fake.png").expect(422);
    await registration().expect(201);
    assert.equal((await User.findOne({ email })).profileImage, undefined);
    const cookie = await signIn({ email });
    const upload = () => write(api.patch(endpoint), cookie).attach("profileImage", photo, "profile.png").expect(200);
    await upload();
    const first = (await User.findOne({ email })).profileImage.public_id;
    await upload();
    assert.notEqual((await User.findOne({ email })).profileImage.public_id, first);
    await write(api.delete(endpoint), cookie).expect(200);
    assert.equal((await User.findOne({ email })).profileImage, undefined);
  }
});

test("local adapters require explicit local development and production keeps provider validation", () => {
  const base = {
    MONGO_URI: "mongodb://localhost:27018/starkbid_local?replicaSet=rs0", FRONTEND_URL: "http://localhost:5173",
    MEDIA_MODE: "local-storage", MAIL_MODE: "local-outbox", JWT_SECRET_KEY: secret() + secret(),
  };
  const development = parseConfig(base);
  assert.equal(development.localMedia, true);
  assert.equal(development.engineEnabled, false);
  assert.throws(() => parseConfig({ ...base, NODE_ENV: "production", FRONTEND_URL: "https://example.test" }), /Local media and mail/);
  assert.throws(() => parseConfig({ ...base, MONGO_URI: "mongodb+srv://example.test/starkbid" }), /Local media and mail/);
  assert.throws(() => parseConfig({ ...base, MEDIA_MODE: "cloudinary", MAIL_MODE: "smtp", NODE_ENV: "production", FRONTEND_URL: "https://example.test" }), /Cloudinary/);
  const cloudConfig = { ...base, NODE_ENV: "production", FRONTEND_URL: "https://example.test",
    MEDIA_MODE: "cloudinary", MAIL_MODE: "smtp",
    CLOUDINARY_CLOUD_NAME: "fixture", CLOUDINARY_API_KEY: "fixture", CLOUDINARY_API_SECRET: "fixture" };
  assert.throws(() => parseConfig({ ...cloudConfig, MEDIA_MODE: "local-storage" }), /development mode/);
  assert.throws(() => parseConfig({ ...cloudConfig, MAIL_MODE: "local-outbox" }), /development mode/);
  assert.throws(() => parseConfig({ ...cloudConfig, NOTIFICATION_EMAIL_ENABLED: "true" }), /SMTP settings/);
  const production = parseConfig({ ...cloudConfig, NOTIFICATION_EMAIL_ENABLED: "true",
    SMTP_HOST: "mail.example.test", SMTP_PORT: "2525", SMTP_MAIL: "notifications@example.test", SMTP_PASSWORD: "fixture" });
  assert.equal(production.localMedia, false);
  assert.equal(production.localMail, false);
  assert.equal(production.notificationSmtp.host, "mail.example.test");
  assert.equal(production.cookie.secure, true);
});


test("Super Admin provisioning is explicit, validates international phone, and stores a bcrypt hash", async () => {
  const input = { userName: "Provisioned fixture", email: "provisioned@example.test", password: secret(),
    phone: "+971 50 123 4567", address: "Synthetic address" };
  function provision(args) {
    return new Promise((resolve) => {
      const child = execFile(process.execPath, ["scripts/provisionAdmin.js", ...args], {
        cwd: new URL("../", import.meta.url), windowsHide: true,
        env: { ...process.env, NODE_ENV: "test", PORT: "5000", MONGO_URI: fixture.uri, MONGO_DB_NAME: "starkbid_phase5_fixture",
          FRONTEND_URL: origin, JWT_SECRET_KEY: secret() + secret(), MEDIA_MODE: "cloudinary",
          CLOUDINARY_CLOUD_NAME: "fixture", CLOUDINARY_API_KEY: "fixture", CLOUDINARY_API_SECRET: "fixture",
          RECOVERY_ENABLED: "false", NOTIFICATION_EMAIL_ENABLED: "false" },
      }, (error) => resolve(error?.code ?? 0));
      child.stdin.on("error", () => {});
      child.stdin.end(JSON.stringify(input));
    });
  }
  assert.equal(await provision([]), 1);
  assert.equal(await User.exists({ email: input.email }), null);
  assert.equal(await provision(["--create-admin-from-stdin"]), 0);
  assert.equal(await provision(["--create-admin-from-stdin"]), 1);
  const user = await User.findOne({ email: input.email }).select("+password");
  assert.equal(user.role, "Super Admin");
  assert.equal(user.profileImage, undefined);
  assert.equal(user.phone, "+971501234567");
  assert.notEqual(user.password, input.password);
  assert.equal(await user.comparePassword(input.password), true);
});

test("local adapters exercise authenticated media workflows and recovery, contact and worker mail", async () => {
  const directory = await mkdtemp(join(tmpdir(), "starkbid-adapters-"));
  const front = "http://localhost:5173";
  const settings = parseConfig({
    NODE_ENV: "development", FRONTEND_URL: front, MONGO_URI: fixture.uri, MONGO_DB_NAME: "starkbid_phase5_fixture",
    JWT_SECRET_KEY: secret() + secret(), MEDIA_MODE: "local-storage", MAIL_MODE: "local-outbox",
    RECOVERY_ENABLED: "true", RECOVERY_URL: front + "/account/reset", NOTIFICATION_EMAIL_ENABLED: "true",
    ENGINE_ENABLED: "true", WORKER_ENABLED: "true", LOCAL_UPLOAD_DIR: directory,
  });
  const media = localMediaStorage(settings.localUploadDir, front);
  const mailer = localMailOutbox(settings.localUploadDir);
  assert.equal(await enginePreflight(mongoose.connection), null);
  await verifySnapshotRead(mongoose.connection.getClient(), mongoose.connection.db, { requireReplicaPrimary: true });
  let ready = false;
  const local = request(createApp({ settings, media, mailer, logger, engineReady: () => ready }));
  const localWrite = (call, cookie) => write(call, cookie).set("Origin", front);
  const login = async (user) => cookieOf(await localWrite(local.post(root + "/user/login"))
    .send({ email: user.email, password }).expect(200));

  try {
    const user = await principal("Auctioneer", "local-media-seller");
    const owner = await login(user);
    const elevated = await login(admin);
    const profile = async () => (await localWrite(local.patch(root + "/user/me/image"), owner)
      .attach("profileImage", photo, "profile.png").expect(200)).body.user.profileImage.url;
    const first = new URL(await profile()).pathname;
    const second = new URL(await profile()).pathname;
    assert.notEqual(first, second);
    const publicProfile = await local.get(second).expect("Content-Type", /image\/png/).expect(200);
    assert.deepEqual(publicProfile.body, photo);
    await local.get(first).expect(200); // Older references can still exist in immutable bidding history.

    const startTime = new Date(Date.now() + 7200000).toISOString();
    const endTime = new Date(Date.now() + 10800000).toISOString();
    const create = () => localWrite(local.post(root + "/auctionitem/create"), owner)
      .field({ title: "Local media test", description: "Local integration test", category: "Collectibles", condition: "Used",
        startingBid: "25", startTime, endTime }).attach("image", photo, "lot.png");
    await create().expect(503);
    ready = true;
    const lot = (await create().expect(201)).body.auctionItem;
    const auctionImage = new URL(lot.image.url).pathname;
    await create().expect(409);
    assert.equal((await readdir(join(directory, "auctions"))).length, 1, "unreferenced failed upload is removed");
    await local.get(auctionImage).expect(200);
    await localWrite(local.delete(root + "/auctionitem/delete/" + lot._id), owner).send({}).expect(200);
    await local.get(auctionImage).expect(200); // Cancellation retains the run and its image.

    await User.updateOne({ _id: user._id }, { $set: { unpaidCommissionMinor: 1200 } });
    const created = await localWrite(local.post(root + "/commission/proof"), owner).field({ amount: "5" })
      .attach("proof", photo, "proof.png").expect(201);
    const id = created.body.commissionProof._id;
    const proof = root + "/superadmin/paymentproof/" + id;
    const [proofFile] = await readdir(join(directory, "proofs"));
    await local.get(root + "/dev/media/proofs/" + proofFile).expect(404);
    await local.get(proof + "/media").expect(401);
    await local.get(proof + "/media?content=local").set("Cookie", owner).expect(403);
    const redirect = await local.get(proof + "/media").set("Cookie", elevated).expect(302);
    const preview = await local.get(redirect.headers.location).set("Cookie", elevated).expect("Cache-Control", "no-store").expect(200);
    assert.deepEqual(preview.body, photo);
    await localWrite(local.put(root + "/superadmin/paymentproof/status/update/" + id), elevated).send({ status: "Approved" }).expect(200);

    const contact = { name: "Fixture Contact", email: "contact@example.test", phone: "",
      subject: "General inquiry", message: "This message is local only." };
    await local.post(root + "/dev/contact").send(contact).expect(403);
    await localWrite(local.post(root + "/dev/contact")).send(contact).expect(202);
    await localWrite(local.post(root + "/user/password/forgot")).send({ email: user.email }).expect(202);
    await localWrite(local.post(root + "/user/email/change"), owner)
      .send({ currentPassword: password, email: "local-replacement@example.test" }).expect(202);
    const processor = createProcessor({ publisher: async () => {}, mailer, frontendOrigin: front, logger });
    const subjects = ["General inquiry", "Reset your StarkBid password", "Verify your new StarkBid email", "StarkBid commission proof settled"];
    let sent = [];
    for (let attempt = 0; attempt < 10 && subjects.some((subject) => !sent.includes(subject)); attempt++) {
      await processor.tick();
      const files = await readdir(join(directory, "mail"));
      sent = await Promise.all(files.map(async (file) => JSON.parse(await readFile(join(directory, "mail", file), "utf8")).subject));
      if (subjects.some((subject) => !sent.includes(subject))) await pause(50);
    }
    for (const subject of subjects) assert.ok(sent.includes(subject), subject);
    await local.get(root + "/dev/mail").expect(404);
    await api.get(second).expect(404); // Local routes are absent from the existing provider app.
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
