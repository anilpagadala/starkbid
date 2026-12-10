import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import sharp from "sharp";
import request from "supertest";
import { createApp, createLogger } from "../app.js";
import { parseConfig } from "../configuration/env.js";
import { connection } from "../database/connection.js";
import { cloudMedia } from "../integrations/media.js";
import { Auction } from "../models/auctionSchema.js";
import { PaymentProof } from "../models/commissionProofSchema.js";
import { Session } from "../models/sessionSchema.js";
import { User } from "../models/userSchema.js";
import { startFixtureDatabase } from "./helpers/mongodb.js";

const origin = "https://starkbid.test";
const secret = "isolated-test-signing-material-not-for-use";
const prefix = "/api/v1";
const photo = { public_id: "fixture-photo", url: "https://example.test/image.png" };
const password = "synthetic-legacy-pass";
// Generated with bcrypt 5.1.1 for the synthetic password above.
const legacyHash = "$2b$10$iGu7kR5Xn5DkhEtFYILyMOm/FxdODvTRbVrzOQksHS3aUyhyoTKJO";
let database;
let api;
let settings;
let png;
let seller;
let bidder;
let admin;
let anotherSeller;
let lot;
let privateProof;
let legacyProof;
const uploads = [];

function mutate(query, cookie, requestOrigin = origin) {
  query.set("Origin", requestOrigin).set("X-StarkBid-CSRF", "1").set("Idempotency-Key", randomUUID());
  return cookie ? query.set("Cookie", cookie) : query;
}

function login(email) {
  return mutate(api.post(`${prefix}/user/login`)).send({ email, password });
}

async function account(email, role, extra = {}) {
  return User.create({
    userName: "Fixture account", email, role, password,
    phone: "+12025550123", address: "Synthetic address", profileImage: photo, ...extra,
  });
}

function registration(email, role) {
  return mutate(api.post(`${prefix}/user/register`)).field({
    userName: "New fixture", email, phone: "+12025550123",
    password, address: "Synthetic address", role,
  });
}

const cookieFrom = (result) => result.headers["set-cookie"][0].split(";")[0];

before(async () => {
  database = await startFixtureDatabase({ replicaSet: true });
  const mongoUri = database.uri;
  // Construct config entirely from fixtures. Never load dotenv or use MONGO_URI.
  settings = parseConfig({
    NODE_ENV: "production", MONGO_URI: mongoUri, MONGO_DB_NAME: "starkbid_phase1_fixture",
    FRONTEND_URL: origin, JWT_SECRET_KEY: secret, UPLOAD_MAX_BYTES: "1024", UPLOAD_MAX_PIXELS: "1024",
    CLOUDINARY_CLOUD_NAME: "fixture", CLOUDINARY_API_KEY: "fixture", CLOUDINARY_API_SECRET: "fixture",
  });
  await connection(settings);
  const media = {
    async upload(buffer, folder, privateAsset) {
      uploads.push({ folder, privateAsset });
      return { public_id: "bound-fixture", secure_url: "https://example.test/private.png", format: "png" };
    },
    async remove() {},
    proofLink() { return "https://example.test/private-download?fixture=short-lived"; },
  };
  api = request(createApp({ settings, media, isReady: () => true, engineReady: () => true, logger: createLogger("silent") }));
  png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#123456" } }).png().toBuffer();
  await User.collection.insertOne({
    userName: "Legacy bidder", role: "Bidder", email: "Legacy@Example.test", password: legacyHash,
    address: "Synthetic private address", phone: "12000000000", profileImage: photo,
    auctionsWon: 2, moneySpent: 150,
  });
  const sellerUser = await account("seller@example.test", "Auctioneer", {
    unpaidCommission: 125,
    paymentMethods: { bankTransfer: { bankAccountNumber: "12345" } },
  });
  await account("other@example.test", "Auctioneer");
  await account("admin@example.test", "Super Admin");
  seller = cookieFrom(await login("seller@example.test").expect(200));
  anotherSeller = cookieFrom(await login("other@example.test").expect(200));
  admin = cookieFrom(await login("admin@example.test").expect(200));
  bidder = cookieFrom(await login("legacy@example.test").expect(200));
  lot = await Auction.create({
    title: "Fixture lot", description: "Test description", category: "Other", condition: "Used",
    startingBid: 100, startTime: new Date(Date.now() - 60000).toISOString(),
    endTime: new Date(Date.now() + 3600000).toISOString(), image: photo, createdBy: sellerUser._id,
  });
  const proof = { public_id: "fixture-proof", format: "png" };
  privateProof = await PaymentProof.create({
    userId: sellerUser._id, amount: 25, proof: { ...proof, deliveryType: "authenticated" },
  });
  legacyProof = await PaymentProof.create({
    userId: sellerUser._id, amount: 20, proof: { ...proof, url: "https://example.test/legacy-private.png" },
  });
});

after(async () => {
  await mongoose.disconnect();
  await database?.stop();
});

test("public registration rejects an administrative role before storing the account or media", async () => {
  const count = uploads.length;
  await registration("denied@example.test", "Super Admin")
    .attach("profileImage", png, "photo.png").expect(422);
  assert.equal(uploads.length, count);
  assert.equal(await User.exists({ email: "denied@example.test" }), null);
});

test("valid signup allows a bidder, normalizes email and sends an HttpOnly cookie only", async () => {
  const result = await registration("New@Example.test", "Bidder").attach("profileImage", png, "photo.png").expect(201);
  assert.equal(result.body.user.email, "new@example.test");
  assert.equal(result.body.user.role, "Bidder");
  assert.ok(!Object.hasOwn(result.body.user, "password"));
  assert.ok(!Object.hasOwn(result.body, "token"));
  assert.match(result.headers["set-cookie"][0], /Path=\/;.*HttpOnly; Secure; SameSite=Lax/);
  assert.ok(await User.exists({ email: "new@example.test" }));
  await registration("NEW@example.test", "Bidder").attach("profileImage", png, "photo.png").expect(409);
});

test("seller signup preserves required payout fields for the authenticated owner", async () => {
  const result = await registration("new-seller@example.test", "Auctioneer").field({
    bankAccountNumber: "00123", bankAccountName: "Fixture Name", bankName: "Fixture Bank",
    easypaisaAccountNumber: "1212345", paypalEmail: "payout@example.test",
  }).attach("profileImage", png, "photo.png").expect(201);
  assert.equal(result.body.user.paymentMethods.bankTransfer.bankAccountNumber, "00123");
  assert.ok(!Object.hasOwn(result.body.user, "password"));
  assert.ok(!Object.hasOwn(result.body, "token"));
});

test("login accepts existing bcrypt hashes and a case-normalized email", async () => {
  const result = await login("LEGACY@example.test").expect(200);
  assert.ok(!Object.hasOwn(result.body, "token"));
  assert.ok(!Object.hasOwn(result.body.user, "password"));
  const user = await User.findOne({ email: "Legacy@Example.test" });
  assert.equal(user.password, undefined);
  user.userName = "Legacy renamed";
  await user.save();
  assert.equal((await User.findById(user._id).select("+password")).password, legacyHash);
  await login("legacy@example.test").expect(200);
});

test("profile and leaderboard return only intended fields", async () => {
  const own = await api.get(`${prefix}/user/me`).set("Cookie", seller).expect(200);
  assert.equal(own.body.user.paymentMethods.bankTransfer.bankAccountNumber, "12345");
  assert.ok(!Object.hasOwn(own.body.user, "password"));
  const publicResult = await api.get(`${prefix}/user/leaderboard`).expect(200);
  for (const row of publicResult.body.leaderboard) {
    assert.deepEqual(Object.keys(row).sort(), ["_id", "auctionsWon", "moneySpent", "profileImage", "userName"]);
    assert.deepEqual(Object.keys(row.profileImage), ["url"]);
  }
});

test("cross-owner mutations are rejected and no legacy destructive routes write", async () => {
  const auction = `${prefix}/auctionitem`;
  await mutate(api.delete(`${auction}/delete/${lot.id}`), anotherSeller).expect(404);
  await mutate(api.put(`${auction}/item/republish/${lot.id}`), anotherSeller).expect(404);
  await mutate(api.delete(`${auction}/delete/${lot.id}`), seller).expect(503);
  await mutate(api.put(`${auction}/item/republish/${lot.id}`), seller).send({
    startTime: new Date(Date.now() + 60000).toISOString(),
    endTime: new Date(Date.now() + 3600000).toISOString(),
  }).expect(503);
  await mutate(api.delete(`${prefix}/superadmin/auctionitem/delete/${lot.id}`), seller).expect(403);
  await mutate(api.delete(`${prefix}/superadmin/auctionitem/delete/${lot.id}`), admin).expect(503);
  assert.ok(await Auction.exists({ _id: lot.id }));
});

test("auction listing and detail no longer expose seller IDs, image IDs or raw bid records", async () => {
  const publicResult = await api.get(`${prefix}/auctionitem/allitems`).expect(200);
  const item = publicResult.body.items.find(({ _id }) => _id === lot.id);
  for (const field of ["createdBy", "highestBidder", "bids", "commissionCalculated"]) {
    assert.ok(!Object.hasOwn(item, field));
  }
  assert.deepEqual(Object.keys(item.image), ["url"]);
  const detail = await api.get(`${prefix}/auctionitem/auction/${lot.id}`).set("Cookie", bidder).expect(200);
  assert.ok(!Object.hasOwn(detail.body.auctionItem, "bids"));
});

test("seller lot creation retains scheduling and unpaid commission restrictions", async () => {
  const fields = {
    title: "Scheduled fixture", description: "Fixture description", category: "Other", condition: "New",
    startingBid: "50", startTime: new Date(Date.now() + 60000).toISOString(),
    endTime: new Date(Date.now() + 3600000).toISOString(),
  };
  const create = (cookie) => mutate(api.post(`${prefix}/auctionitem/create`), cookie)
    .field(fields).attach("image", png, "lot.png");
  await create(seller).expect(403);
  const result = await create(anotherSeller).expect(201);
  assert.equal(result.body.auctionItem.startingBid, 50);
  assert.deepEqual(Object.keys(result.body.auctionItem.image), ["url"]);
  await create(anotherSeller).expect(409);
});

test("missing, malformed, invalid, revoked and orphaned sessions are rejected", async () => {
  await api.get(`${prefix}/user/me`).expect(401);
  await api.get(`${prefix}/user/me`).set("Cookie", "token=invalid").expect(401);
  const session = cookieFrom(await login("legacy@example.test").expect(200));
  const payload = jwt.decode(decodeURIComponent(session.slice("token=".length)));
  const wrongIssuer = jwt.sign({}, secret, {
    subject: payload.sub, jwtid: payload.jti, audience: payload.aud, issuer: "different", expiresIn: 60,
  });
  await api.get(`${prefix}/user/me`).set("Cookie", `token=${wrongIssuer}`).expect(401);
  const expired = jwt.sign({}, secret, {
    subject: payload.sub, jwtid: payload.jti, audience: payload.aud, issuer: payload.iss, expiresIn: -1,
  });
  await api.get(`${prefix}/user/me`).set("Cookie", `token=${expired}`).expect(401);
  await api.get(`${prefix}/user/logout`).set("Cookie", session).expect(404);
  await mutate(api.post(`${prefix}/user/logout`), session).expect(200)
    .expect("Set-Cookie", /token=; Path=\/;.*HttpOnly; Secure; SameSite=Lax/);
  await api.get(`${prefix}/user/me`).set("Cookie", session).expect(401);
  const orphan = await account("deleted@example.test", "Bidder");
  const orphanCookie = cookieFrom(await login(orphan.email).expect(200));
  await User.deleteOne({ _id: orphan._id });
  await api.get(`${prefix}/user/me`).set("Cookie", orphanCookie).expect(401);
  assert.ok(await Session.countDocuments() > 0);
});

test("unsafe requests require exact allowed origin and a CSRF request header", async () => {
  const session = cookieFrom(await login("legacy@example.test").expect(200));
  await api.post(`${prefix}/user/logout`).set("Cookie", session).set("Origin", origin).expect(403);
  await mutate(api.post(`${prefix}/user/logout`), session, "https://unrelated.test")
    .expect(403).expect(({ headers }) => assert.ok(!headers["access-control-allow-origin"]));
  await mutate(api.post(`${prefix}/user/logout`), session).expect(200)
    .expect("Access-Control-Allow-Origin", origin).expect("Access-Control-Allow-Credentials", "true");
});

test("upload requires authentication where applicable and enforces bytes, count, decoding and pixels", async () => {
  await mutate(api.post(`${prefix}/auctionitem/create`))
    .attach("image", Buffer.alloc(1200), "photo.png").expect(401);
  await registration("oversize@example.test", "Bidder").attach("profileImage", Buffer.alloc(1200), "photo.png").expect(413);
  await registration("duplicate@example.test", "Bidder")
    .attach("profileImage", png, "photo.png").attach("profileImage", png, "photo.png").expect(422);
  await registration("corrupt@example.test", "Bidder")
    .attach("profileImage", Buffer.from("not an image"), "photo.png").expect(422);
  const largerPixels = await sharp({ create: { width: 40, height: 40, channels: 3, background: "red" } }).png().toBuffer();
  await registration("pixels@example.test", "Bidder")
    .attach("profileImage", largerPixels, "photo.png").expect(422);
});

test("invalid scalar inputs and identifiers return a sanitized validation error", async () => {
  const result = await mutate(api.post(`${prefix}/user/login`)).send({ email: { nested: true }, password }).expect(422);
  assert.equal(result.body.code, "INVALID_INPUT");
  assert.ok(!JSON.stringify(result.body).includes(password));
  await api.get(`${prefix}/auctionitem/auction/invalid`).set("Cookie", bidder).expect(422);
  await mutate(api.post(`${prefix}/bid/place/${lot.id}`), bidder).send({ amount: -1 }).expect(422);
  await mutate(api.post(`${prefix}/bid/place/${lot.id}`), bidder).send({ amount: { nested: true } }).expect(422);
  await mutate(api.post(`${prefix}/bid/place/${lot.id}`), bidder).send({ amount: 100 }).expect(503);
  const modern = await Auction.create({
    title: "Transactional fixture", image: lot.image, createdBy: lot.createdBy,
    startsAt: new Date(Date.now() - 60000), endsAt: new Date(Date.now() + 3600000),
    startingBidMinor: 10000, startingBid: 100, currentBidMinor: 0, currency: "INR",
    revision: 0, engineVersion: 1, bidCount: 0, commissionRateBps: 500, status: "active",
  });
  await mutate(api.post(`${prefix}/bid/place/${modern.id}`), bidder).send({ amount: 100 }).expect(201);
});

test("proofs remain private, old uploads expose no URL, and write maintenance applies", async () => {
  const publicAttempt = `${prefix}/superadmin/paymentproof/${privateProof.id}`;
  await api.get(`${publicAttempt}/media`).expect(401);
  await api.get(`${publicAttempt}/media`).set("Cookie", seller).expect(403);
  await api.get(`${publicAttempt}/media`).set("Cookie", admin).expect(302)
    .expect("Location", "https://example.test/private-download?fixture=short-lived")
    .expect("Cache-Control", "no-store");
  await api.get(`${prefix}/superadmin/paymentproof/${legacyProof.id}/media`).set("Cookie", admin).expect(409);
  const list = await api.get(`${prefix}/superadmin/paymentproofs/getall`).set("Cookie", admin).expect(200);
  assert.ok(list.body.paymentProofs.every((row) => !Object.hasOwn(row, "proof")));
  const receipt = await mutate(api.post(`${prefix}/commission/proof`), seller)
    .field({ amount: "15", comment: "Fixture proof" }).attach("proof", png, "proof.png").expect(201);
  assert.ok(!Object.hasOwn(receipt.body.commissionProof, "proof"));
  assert.equal(uploads.at(-1).privateAsset, true);
  await mutate(api.put(`${prefix}/superadmin/paymentproof/status/update/${privateProof.id}`), admin)
    .send({ status: "Approved", amount: 25 }).expect(503);
  await mutate(api.delete(`${prefix}/superadmin/paymentproof/delete/${privateProof.id}`), admin).expect(503);
  assert.equal((await PaymentProof.findById(privateProof.id)).status, "Pending");
});

test("health, readiness, CSP and API 404 are available without querying external providers", async () => {
  await api.get("/healthz").expect(200).expect("Content-Security-Policy", /default-src 'none'/);
  await api.get("/readyz").expect(200);
  await request(createApp({ settings, logger: createLogger("silent") })).get("/readyz").expect(503);
  await api.get(`${prefix}/missing`).expect(404).expect("Content-Type", /application\/json/);
});

test("auth throttling returns the standard 429 error", async () => {
  const limited = request(createApp({ settings, logger: createLogger("silent") }));
  for (let attempt = 0; attempt < 30; attempt++) {
    await mutate(limited.post(`${prefix}/user/login`)).send({ email: "absent@example.test", password }).expect(401);
  }
  const denied = await mutate(limited.post(`${prefix}/user/login`))
    .send({ email: "absent@example.test", password }).expect(429);
  assert.equal(denied.body.code, "RATE_LIMITED");
});

test("provider errors are sanitized and do not leave an acknowledged proof", async () => {
  const failing = request(createApp({
    settings,
    engineReady: () => true,
    logger: createLogger("silent"),
    media: { upload() { throw new Error("private provider diagnostic"); } },
  }));
  const count = await PaymentProof.countDocuments();
  const result = await mutate(failing.post(`${prefix}/commission/proof`), seller)
    .field({ amount: "15", comment: "Fixture provider failure" }).attach("proof", png, "proof.png").expect(500);
  assert.equal(result.body.code, "INTERNAL_ERROR");
  assert.ok(!JSON.stringify(result.body).includes("private provider diagnostic"));
  assert.equal(await PaymentProof.countDocuments(), count);
});

test("Cloudinary SDK signs a short-lived authenticated image download locally", () => {
  const url = new URL(cloudMedia(settings.cloudinary).proofLink("fixture/item", "png"));
  assert.equal(url.protocol, "https:");
  assert.equal(url.searchParams.get("type"), "authenticated");
  assert.ok(url.searchParams.get("signature"));
  const expiresIn = Number(url.searchParams.get("expires_at")) - Math.floor(Date.now() / 1000);
  assert.ok(expiresIn >= 55 && expiresIn <= 60);
});
