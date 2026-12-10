import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import mongoose from "mongoose";
import { parseConfig, loadEnvironment } from "../configuration/env.js";
import { connection } from "../database/connection.js";
import { verifySnapshotRead, withMongoTransaction } from "../database/transactions.js";
import { enginePreflight } from "../engine/preflight.js";
import { acceptBid } from "../engine/auctions.js";
import { scheduleJob } from "../engine/events.js";
import { localMediaStorage } from "../integrations/localAdapters.js";
import { User } from "../models/userSchema.js";
import { Auction } from "../models/auctionSchema.js";
import { BidEvent } from "../models/bidEventSchema.js";
import { Bid } from "../models/bidSchema.js";
import { Commission } from "../models/commissionSchema.js";
import { PaymentProof } from "../models/commissionProofSchema.js";
import { Outbox } from "../models/outboxSchema.js";
import { Job } from "../models/jobSchema.js";
import { Session } from "../models/sessionSchema.js";
import { requests } from "../validators/requests.js";
import { commissionInPaise } from "../utils/money.js";

const target = "mongodb://localhost:27018/starkbid_local?replicaSet=rs0";
const batchKey = "starkbid-local-demo-v1";
const id = () => new mongoose.Types.ObjectId();
const hour = 3600000;
const day = 24 * hour;
const now = Date.now();

const products = [
  ["iphone", "Refurbished iPhone 13, 128 GB", "Electronics", 23500, "A refurbished handset with an inspected display and a tested charging port."],
  ["macbook", "MacBook Air, 13-inch", "Electronics", 37900, "A compact laptop for study or travel, with a clean keyboard and a tested charger."],
  ["headphones", "Wireless over-ear headphones", "Electronics", 4100, "Soft ear cushions and wireless playback, checked for charging and sound."],
  ["camera", "Mirrorless camera and kit lens", "Electronics", 26900, "An interchangeable-lens camera with tested controls, suitable for a first photography kit."],
  ["smartwatch", "GPS smartwatch with sport strap", "Electronics", 5800, "A lightweight sports watch with a tested display and charger."],
  ["gaming-console", "Home gaming console bundle", "Electronics", 17200, "A console with a tested controller and power cable, ready for a new owner."],
  ["luxury-watch", "Automatic dress watch", "Jewelry & Watches", 21800, "A mechanical dress watch with a polished case and a checked winding movement."],
  ["vintage-clock", "Vintage mantel clock", "Art & Antiques", 5300, "A vintage clock for a shelf or mantel, with age-appropriate wear to the finish."],
  ["painting", "Framed landscape painting", "Art & Antiques", 4900, "A framed landscape for a living room or study, with a ready-to-hang back."],
  ["guitar", "Six-string acoustic guitar", "Collectibles", 7200, "An acoustic guitar with checked tuning pegs and a straight neck."],
  ["bicycle", "City commuter bicycle", "Sports Memorabilia", 10800, "A city bicycle with checked brakes and a comfortable riding position."],
  ["chair", "Upholstered accent chair", "Furniture", 6300, "An accent chair with a sturdy frame and gently used upholstery."],
  ["sneakers", "Boxed lifestyle sneakers", "Fashion & Accessories", 3900, "Boxed casual sneakers with clean uppers and light wear on the soles."],
  ["handbag", "Structured everyday handbag", "Fashion & Accessories", 4800, "A structured bag with inspected stitching, functioning closures and an interior pocket."],
];
const sellerNames = ["Ira Vale", "Kiran Fern", "Meera Finch", "Nikhil Moss", "Tara Brook"];
const bidderNames = ["Asha Reed", "Dev Lake", "Leela Frost", "Rohan Skye", "Mina Ash", "Arun Fable", "Dia Rowan", "Vik Rao", "Nila Pine", "Naveen Dale"];

function identity(userName, role, index) {
  const slug = userName.toLowerCase().replaceAll(" ", ".");
  return {
    _id: id(), userName, role, email: `${slug}@starkbid-demo.test`, password: randomBytes(18).toString("base64url"),
    phone: `+12025550${String(100 + index).slice(-3)}`, address: `${index + 1} Demo Lane, Fictional Quarter`,
  };
}

function accountDocument(user, createdAt, image, wins) {
  const { _id, role, ...input } = user;
  const payout = role === "Auctioneer" ? {
    bankAccountNumber: "000000001", bankAccountName: user.userName, bankName: "Fictional Demo Bank",
    easypaisaAccountNumber: "000000001", paypalEmail: input.email,
  } : {};
  const valid = role === "Super Admin" ? requests.adminUser.parse(input) :
    requests.registration.parse({ ...input, role, ...payout });
  const { bankAccountNumber, bankAccountName, bankName, easypaisaAccountNumber, paypalEmail, ...details } = valid;
  return { ...details, _id, role, normalizedEmail: input.email, createdAt, ...wins,
    ...(role === "Auctioneer" && { paymentMethods: { bankTransfer: { bankAccountNumber, bankAccountName, bankName },
      easypaisa: { easypaisaAccountNumber }, paypal: { paypalEmail } } }),
    ...(image && { profileImage: { public_id: image.public_id, url: image.secure_url } }),
  };
}

async function createDemo(collection, saved, media, credentialsFile) {
  if (saved?.state === "ready") {
    console.log("Demo batch already exists. No duplicate records were created.");
    return saved;
  }
  if (saved) throw new Error("An incomplete demo batch exists. See the guarded cleanup instructions before retrying.");

  const assetNames = [...products.map(([name]) => name), "profile-female", "profile-male"];
  const assets = new Map(await Promise.all(assetNames.map(async (name) => {
    try {
      return [name, await readFile(new URL(`../../demo-assets/${name}.jpg`, import.meta.url))];
    } catch (error) {
      if (error.code === "ENOENT") throw new Error(`Missing demo-assets/${name}.jpg. Supply the demo images listed in README.md.`, { cause: error });
      throw error;
    }
  })));

  const sellers = sellerNames.map((name, index) => identity(name, "Auctioneer", index));
  const bidders = bidderNames.map((name, index) => identity(name, "Bidder", index + 5));
  const admin = await User.exists({ role: "Super Admin" }) ? null : identity("Morgan Wren", "Super Admin", 15);
  const accounts = [...sellers, ...bidders, ...(admin ? [admin] : [])];
  if (await User.exists({ email: { $in: accounts.map((account) => account.email) } }).collation({ locale: "en", strength: 2 })) {
    throw new Error("A demo address is already in use. Existing accounts were preserved.");
  }
  const auctionIds = Array.from({ length: 25 }, id);
  const manifest = { _id: batchKey, state: "preparing", userIds: accounts.map((u) => u._id), auctionIds, media: [] };
  await collection.insertOne(manifest);
  async function upload(name, folder) {
    const image = await media.upload(assets.get(name), folder);
    const entry = { publicId: image.public_id, url: image.secure_url };
    await collection.updateOne({ _id: batchKey }, { $push: { media: entry } });
    return image;
  }
  const images = new Map();
  for (const [name] of products) images.set(name, await upload(name, "MERN_AUCTION_PLATFORM_AUCTIONS"));
  const portraits = new Map([
    [String(sellers[1]._id), await upload("profile-female", "MERN_AUCTION_PLATFORM_USERS")],
    [String(bidders[1]._id), await upload("profile-male", "MERN_AUCTION_PLATFORM_USERS")],
  ]);

  const lots = [], events = [], fees = [], totals = new Map();
  const liveBids = [];
  for (let index = 0; index < auctionIds.length; index++) {
    const sold = index < 8, settled = index < 16, cancelled = index >= 16 && index < 21;
    const scheduled = index === 24, live = index >= 21 && !scheduled;
    const owner = sold ? sellers[4] : live || scheduled ? sellers[index - 21] : sellers[(index - 8) % 4];
    const productIndex = scheduled ? 19 : index;
    const [key, title, category, price, description] = products[productIndex % products.length];
    const image = images.get(key);
    const end = index < 21 ? now - day * (23 - index) * 3 : now + hour * [0.75, 6, 12, 44][index - 21];
    const start = scheduled ? now + 20 * hour : index < 21 ? end - day : now - hour;
    const startingBidMinor = price * 100;
    const lot = {
      _id: auctionIds[index], title: index === 19 || scheduled ? title + " – Collector run" :
        title + (index >= products.length ? " – Second lot" : ""), description, category, condition: key === "sneakers" ? "New" : "Used",
      startingBid: price, startingBidMinor, currentBid: 0, currentBidMinor: 0, bidCount: 0,
      startsAt: new Date(start), endsAt: new Date(end), startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString(),
      status: settled ? "settled" : cancelled ? "cancelled" : scheduled ? "scheduled" : "active",
      outcome: sold ? "sold" : settled ? "unsold" : cancelled ? "cancelled" : undefined,
      ...(settled && { closedAt: new Date(end) }),
      ...(cancelled && { cancelledBy: owner._id, cancellationReason: "Seller withdrew the listing before bidding." }),
      ...(index === 19 && { successorRunId: auctionIds[24] }),
      ...(scheduled && { previousRunId: auctionIds[19] }),
      revision: settled ? 2 : cancelled || live ? 1 : 0, engineVersion: 1, currency: "INR", commissionRateBps: 500,
      image: { public_id: image.public_id, url: image.secure_url }, createdAt: new Date(Math.min(now - hour / 2, start - hour)), createdBy: owner._id,
    };
    if (sold) {
      const history = [0, 1, 2].map((sequence) => {
        const bidder = bidders[(index + sequence) % bidders.length];
        return { _id: id(), auctionId: lot._id, bidderId: bidder._id, bidderName: bidder.userName,
          bidderImage: portraits.get(String(bidder._id))?.secure_url, currency: "INR",
          amountMinor: startingBidMinor + sequence * Math.round(startingBidMinor / 20),
          acceptedAt: new Date(start + (sequence + 1) * hour), auctionVersion: sequence + 2, sequence: sequence + 1,
          idempotencyKey: `starkbid-demo-history-${index}-${sequence}` };
      });
      const winner = history.at(-1);
      Object.assign(lot, { revision: 5, bidCount: history.length, currentBid: winner.amountMinor / 100, currentBidMinor: winner.amountMinor,
        highestBidder: winner.bidderId, winningBidEventId: winner._id, acceptedAt: winner.acceptedAt });
      events.push(...history);
      const fee = commissionInPaise(winner.amountMinor, lot.commissionRateBps);
      fees.push({ auctionId: lot._id, user: owner._id, operationKey: `accrual:${lot._id}`,
        kind: "auction-accrual", amountMinor: fee, amount: fee / 100, currency: "INR", createdAt: lot.closedAt });
      const earned = totals.get(String(winner.bidderId)) ?? { auctionsWon: 0, moneySpentMinor: 0 };
      earned.auctionsWon++;
      earned.moneySpentMinor += winner.amountMinor;
      totals.set(String(winner.bidderId), earned);
    }
    if (live) {
      for (let indexBid = 0; indexBid < 3; indexBid++) liveBids.push({ auctionId: lot._id,
        bidderId: bidders[(index + indexBid) % bidders.length]._id,
        amount: startingBidMinor + indexBid * 12500, key: `starkbid-demo-live-${index}-${indexBid}` });
    }
    lots.push(lot);
  }
  totals.set(String(sellers[4]._id), { unpaidCommissionMinor: fees.reduce((sum, fee) => sum + fee.amountMinor, 0) });
  const documents = accounts.map((user, index) => accountDocument(user, new Date(now - (97 - index * 2) * day), portraits.get(String(user._id)), totals.get(String(user._id))));
  await writeFile(credentialsFile, JSON.stringify(accounts.map(({ email, password, role }) => ({ email, password, role })), null, 2) + "\n",
    { flag: "wx", mode: 0o600 });
  await collection.updateOne({ _id: batchKey }, { $set: { credentialsOwned: true } });

  await withMongoTransaction(mongoose.connection, async (session) => {
    await User.create(documents, { session, ordered: true });
    await Auction.insertMany(lots, { session });
    await BidEvent.insertMany(events, { session });
    await Commission.insertMany(fees, { session });
    for (const lot of lots.slice(21)) {
      if (lot.status === "scheduled") await scheduleJob("auction-activate", lot._id, lot.startsAt, session);
      await scheduleJob("auction-close", lot._id, lot.endsAt, session);
    }
    await collection.updateOne({ _id: batchKey }, { $set: { state: "ready", liveBids, historicalBidIds: events.map((event) => event._id) } }, { session });
  });
  return collection.findOne({ _id: batchKey });
}

async function addLiveBids(manifest) {
  for (const bid of manifest.liveBids) {
    if (await BidEvent.exists({ auctionId: bid.auctionId, bidderId: bid.bidderId, idempotencyKey: bid.key })) continue;
    if (!await Auction.exists({ _id: bid.auctionId, endsAt: { $gt: new Date() }, status: { $in: ["active", "scheduled"] } })) continue;
    const bidder = await User.findById(bid.bidderId);
    if (!bidder) throw new Error("A demo bidder no longer exists.");
    await acceptBid(bid.auctionId, bidder, bid.amount, bid.key);
  }
}

async function cleanup(collection, manifest, media, credentialsFile) {
  if (!manifest) return;
  const { auctionIds, userIds, liveBids = [], historicalBidIds = [] } = manifest;
  const credentialsOwned = manifest.credentialsOwned ?? manifest.state === "ready";
  const lot = { $in: auctionIds };
  const users = { $in: userIds };
  if (manifest.state !== "cleaning-files") await withMongoTransaction(mongoose.connection, async (session) => {
    const checks = [
      Auction.exists({ _id: { $nin: auctionIds }, $or: [{ createdBy: users }, { highestBidder: users }, { previousRunId: lot }, { successorRunId: lot }] }).session(session),
      BidEvent.exists({ $or: [{ auctionId: lot, $nor: [{ _id: { $in: historicalBidIds } }, { bidderId: users, idempotencyKey: { $in: liveBids.map((bid) => bid.key) } }] },
        { bidderId: users, auctionId: { $nin: auctionIds } }] }).session(session),
      Bid.exists({ $or: [{ auctionItem: lot }, { "bidder.id": users }] }).session(session),
      PaymentProof.exists({ $or: [{ userId: users }, { reviewerId: users }] }).session(session),
      Commission.exists({ $or: [{ user: users, $nor: [{ auctionId: lot, kind: "auction-accrual" }] },
        { auctionId: lot, user: { $nin: userIds } }] }).session(session),
    ];
    for (const check of checks) if (await check) throw new Error("Demo records have non-demo dependencies. Cleanup stopped without deleting records.");
    await Commission.deleteMany({ auctionId: lot, user: users, kind: "auction-accrual" }).session(session);
    await BidEvent.deleteMany({ auctionId: lot, bidderId: users }).session(session);
    await Job.deleteMany({ resourceId: lot, type: { $in: ["auction-activate", "auction-close"] } }).session(session);
    await Outbox.deleteMany({ "payload.auctionId": lot }).session(session);
    await Auction.deleteMany({ _id: lot, createdBy: users }).session(session);
    await Session.deleteMany({ userId: users }).session(session);
    await User.deleteMany({ _id: users, email: /@starkbid-demo\.test$/ }).session(session);
    await collection.updateOne({ _id: batchKey }, { $set: { state: "cleaning-files", credentialsOwned } }, { session });
  });
  for (const entry of manifest.media) {
    if (!await Auction.exists({ $or: [{ "image.public_id": entry.publicId }, { "bids.profileImage": entry.url }] })
      && !await User.exists({ "profileImage.public_id": entry.publicId }) && !await BidEvent.exists({ bidderImage: entry.url })
      && !await Bid.exists({ "bidder.profileImage": entry.url })) await media.remove(entry.publicId);
  }
  if (credentialsOwned) {
    try { await unlink(credentialsFile); } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  await collection.deleteOne({ _id: batchKey, state: "cleaning-files" });
  console.log("Removed the tracked local demo batch.");
}

loadEnvironment();
const flags = process.argv.slice(2);
try {
  if (flags.some((flag) => flag !== "--cleanup") || (process.env.NODE_ENV && process.env.NODE_ENV !== "development") ||
    (process.env.MONGO_URI && ![target, target + "&directConnection=true"].includes(process.env.MONGO_URI)) ||
    (process.env.MONGO_DB_NAME && process.env.MONGO_DB_NAME !== "starkbid_local")) throw new Error("Seed is restricted to development on localhost:27018/starkbid_local.");

  const settings = parseConfig({ NODE_ENV: "development", MONGO_URI: target, MONGO_DB_NAME: "starkbid_local",
    FRONTEND_URL: "http://localhost:5173", JWT_SECRET_KEY: randomBytes(48).toString("base64url"), MEDIA_MODE: "local-storage",
    MAIL_MODE: "local-outbox", LOCAL_UPLOAD_DIR: process.env.LOCAL_UPLOAD_DIR });
  await connection(settings);
  await verifySnapshotRead(mongoose.connection.getClient(), mongoose.connection.db, { requireReplicaPrimary: true });
  const blocked = await enginePreflight(mongoose.connection);
  if (blocked) throw new Error(blocked);
  const manifest = mongoose.connection.db.collection("starkbid_demo_runs");
  const saved = await manifest.findOne({ _id: batchKey });
  const media = localMediaStorage(settings.localUploadDir, settings.origins[0]);
  const credentialsFile = join(settings.localUploadDir, "demo-accounts.json");
  if (flags.includes("--cleanup")) await cleanup(manifest, saved, media, credentialsFile);
  else {
    await mkdir(settings.localUploadDir, { recursive: true, mode: 0o700 });
    const seeded = await createDemo(manifest, saved, media, credentialsFile);
    await addLiveBids(seeded);
    console.log(`Demo batch verified. Local account credentials: ${credentialsFile}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
