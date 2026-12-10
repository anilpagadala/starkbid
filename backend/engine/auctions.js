import mongoose from "mongoose";
import { Auction } from "../models/auctionSchema.js";
import { BidEvent } from "../models/bidEventSchema.js";
import { User } from "../models/userSchema.js";
import { Commission } from "../models/commissionSchema.js";
import { withMongoTransaction } from "../database/transactions.js";
import { auctionWindow } from "../utils/dates.js";
import { commissionInPaise } from "../utils/money.js";
import { auctionView } from "../presenters/publicData.js";
import ErrorHandler from "../middlewares/error.js";
import { auctionEvent, notificationEvent, scheduleJob } from "./events.js";

const unfinished = ["scheduled", "active"];
const liveWindow = { $and: [{ $lte: ["$startsAt", "$$NOW"] }, { $gt: ["$endsAt", "$$NOW"] }] };
const legacy = () => new ErrorHandler("This auction requires an approved legacy data migration.", 503, "MAINTENANCE");
const conflict = () => new ErrorHandler("The auction state changed. Refresh and try again.", 409, "AUCTION_CHANGED");

export function requireEngine(req, res, next) {
  if (!req.app.locals.engineReady()) {
    return next(new ErrorHandler("The transactional auction engine is unavailable.", 503, "ENGINE_UNAVAILABLE"));
  }
  next();
}

function requireRun(lot) {
  if (!lot) throw new ErrorHandler("Auction not found.", 404);
  if (lot.engineVersion !== 1) throw legacy();
  return lot;
}

async function reserveSeller(sellerId, session) {
  const seller = await User.findOneAndUpdate({ _id: sellerId, role: "Auctioneer" }, {
    $inc: { auctionWriteVersion: 1 },
    $currentDate: { auctionWriteAt: true },
  }, { returnDocument: "after", session }).select("+auctionWriteAt");
  if (!seller) throw new ErrorHandler("Auctioneer account unavailable.", 403);
  if (seller.unpaidCommission > 0 || seller.unpaidCommissionMinor > 0) {
    throw new ErrorHandler("Outstanding commission must be settled before creating an auction.", 403);
  }
  const listings = await Auction.find({
    createdBy: sellerId, status: { $nin: ["ended", "settled", "cancelled"] },
    $or: [{ endsAt: { $gt: seller.auctionWriteAt } }, { endsAt: null }],
  }).select("startTime endTime startsAt endsAt").session(session).lean();
  if (listings.some((listed) => auctionWindow(listed).end > seller.auctionWriteAt)) {
    throw new ErrorHandler("You already have a scheduled or active auction.", 409);
  }
  return seller.auctionWriteAt;
}

async function insertRun(input, sellerId, image, rate, now, session, previousRunId) {
  const { startsAt, endsAt, startingBidMinor, title, description, category, condition } = input;
  if (startsAt < now || endsAt <= startsAt) {
    throw new ErrorHandler("Choose a future start time and a later end time.", 422);
  }
  const [lot] = await Auction.create([{
    title, description, category, condition, createdBy: sellerId, image, previousRunId,
    startsAt, endsAt, startTime: startsAt.toISOString(), endTime: endsAt.toISOString(),
    startingBidMinor, startingBid: startingBidMinor / 100, currentBid: 0, currentBidMinor: 0,
    engineVersion: 1, status: "scheduled", currency: "INR", revision: 0, bidCount: 0, commissionRateBps: rate,
  }], { session });
  await scheduleJob("auction-activate", lot._id, startsAt, session);
  await scheduleJob("auction-close", lot._id, endsAt, session);
  return lot;
}

export async function createRun(sellerId, input, image, rate) {
  return withMongoTransaction(mongoose.connection, async (session) => {
    const now = await reserveSeller(sellerId, session);
    const lot = await insertRun({
      ...input, startsAt: input.startTime, endsAt: input.endTime, startingBidMinor: input.startingBid,
    }, sellerId, { public_id: image.public_id, url: image.secure_url }, rate, now, session);
    return auctionView(lot, lot.status);
  });
}

export async function republishRun(id, seller, input, rate) {
  return withMongoTransaction(mongoose.connection, async (session) => {
    const previous = requireRun(await Auction.findOne({ _id: id, createdBy: seller }).session(session));
    if (!["settled", "cancelled"].includes(previous.status) || previous.successorRunId) throw conflict();
    const now = await reserveSeller(seller, session);
    const lot = await insertRun({
      title: previous.title, description: previous.description, category: previous.category, condition: previous.condition,
      startsAt: input.startTime, endsAt: input.endTime, startingBidMinor: previous.startingBidMinor,
    }, seller, { url: previous.image.url, public_id: previous.image.public_id }, rate, now, session, previous._id);
    previous.successorRunId = lot._id;
    await previous.save({ session });
    return auctionView(lot, lot.status);
  });
}

function bidReply(event, replayed) {
  return {
    bidId: event._id, currentBid: event.amountMinor / 100, currentBidMinor: event.amountMinor,
    acceptedAt: event.acceptedAt, version: event.auctionVersion, replayed,
  };
}

export async function acceptBid(auctionId, bidder, amountMinor, key) {
  return withMongoTransaction(mongoose.connection, async (session) => {
    const prior = await BidEvent.findOne({ auctionId, bidderId: bidder._id, idempotencyKey: key }).session(session);
    if (prior) {
      if (prior.amountMinor !== amountMinor) {
        throw new ErrorHandler("This idempotency key belongs to another bid amount.", 409, "IDEMPOTENCY_CONFLICT");
      }
      return bidReply(prior, true);
    }
    const lot = requireRun(await Auction.findById(auctionId).session(session));
    if (lot.createdBy.equals(bidder._id)) throw new ErrorHandler("You cannot bid on your own auction.", 403);
    const minimum = lot.bidCount === 0 ? lot.startingBidMinor : lot.currentBidMinor + 1;
    if (amountMinor < minimum) {
      const error = new ErrorHandler("The bid is below the minimum.", lot.bidCount === 0 ? 422 : 409, "BID_TOO_LOW");
      error.auction = liveSnapshot(lot);
      throw error;
    }
    const bidId = new mongoose.Types.ObjectId();
    const updated = await Auction.findOneAndUpdate({
      _id: lot._id, engineVersion: 1, revision: lot.revision, currentBidMinor: lot.currentBidMinor,
      status: { $in: unfinished }, $expr: liveWindow,
    }, {
      $set: {
        status: "active", winningBidEventId: bidId, highestBidder: bidder._id,
        currentBidMinor: amountMinor, currentBid: amountMinor / 100,
      },
      $inc: { revision: 1, bidCount: 1 },
      $currentDate: { acceptedAt: true },
    }, { returnDocument: "after", session });
    if (!updated) throw conflict();
    const [event] = await BidEvent.create([{
      _id: bidId, auctionId, bidderId: bidder._id, currency: "INR", amountMinor, idempotencyKey: key,
      sequence: updated.bidCount, auctionVersion: updated.revision, acceptedAt: updated.acceptedAt,
      bidderName: bidder.userName, bidderImage: bidder.profileImage?.url,
    }], { session });
    await auctionEvent("bid.accepted", updated, event.acceptedAt, session, bidId);
    if (lot.highestBidder && !lot.highestBidder.equals(bidder._id)) {
      await notificationEvent("outbid", { auctionId: lot._id, bidEventId: bidId }, lot.highestBidder, event.acceptedAt, session);
    }
    return bidReply(event, false);
  });
}

export function liveSnapshot(lot) {
  return {
    auctionId: lot._id, currency: lot.currency, status: lot.status,
    currentBidMinor: lot.currentBidMinor, startingBidMinor: lot.startingBidMinor,
    bidCount: lot.bidCount, version: lot.revision, serverTime: new Date(), outcome: lot.outcome,
  };
}

export async function activateRun(id) {
  return withMongoTransaction(mongoose.connection, async (session) => {
    const lot = await Auction.findOneAndUpdate({ _id: id, engineVersion: 1, status: "scheduled", $expr: liveWindow },
      { $set: { status: "active" }, $inc: { revision: 1 } }, { returnDocument: "after", session });
    if (lot) await auctionEvent("auction.status", lot, new Date(), session);
    return Boolean(lot);
  });
}

export async function closeRun(id) {
  return withMongoTransaction(mongoose.connection, async (session) => {
    const lot = await Auction.findOneAndUpdate({
      _id: id, engineVersion: 1, status: { $in: unfinished }, $expr: { $lte: ["$endsAt", "$$NOW"] },
    }, {
      $set: { status: "settled" }, $inc: { revision: 1 }, $currentDate: { closedAt: true },
    }, { returnDocument: "after", session });
    if (!lot) return false;
    const winning = lot.winningBidEventId
      ? await BidEvent.findOne({ _id: lot.winningBidEventId, auctionId: lot._id }).session(session)
      : null;
    if ((lot.bidCount > 0 && !winning) || (winning && (winning.amountMinor !== lot.currentBidMinor
      || winning.sequence !== lot.bidCount))) {
      throw new ErrorHandler("Auction requires winner reconciliation.", 409, "WINNER_RECONCILIATION");
    }
    lot.outcome = winning ? "sold" : "unsold";
    if (winning) {
      lot.highestBidder = winning.bidderId;
      const fee = commissionInPaise(winning.amountMinor, lot.commissionRateBps);
      const limit = Number.MAX_SAFE_INTEGER;
      const winnerUpdate = await User.updateOne({
        _id: winning.bidderId,
        $expr: { $and: [
          { $lte: [{ $ifNull: ["$moneySpentMinor", 0] }, limit - winning.amountMinor] },
          { $lt: [{ $ifNull: ["$auctionsWon", 0] }, limit] },
        ] },
      }, { $inc: { auctionsWon: 1, moneySpentMinor: winning.amountMinor } }, { session });
      const sellerUpdate = await User.updateOne({
        _id: lot.createdBy, $expr: { $lte: [{ $ifNull: ["$unpaidCommissionMinor", 0] }, limit - fee] },
      }, { $inc: { unpaidCommissionMinor: fee } }, { session });
      if (!winnerUpdate.matchedCount || !sellerUpdate.matchedCount) {
        throw new ErrorHandler("Auction accounts require reconciliation.", 409, "ACCOUNT_RECONCILIATION");
      }
      await Commission.create([{
        auctionId: lot._id, user: lot.createdBy, operationKey: `accrual:${lot._id}`,
        kind: "auction-accrual", amountMinor: fee, amount: fee / 100, currency: "INR", createdAt: lot.closedAt,
      }], { session });
      await notificationEvent("winner", { auctionId: lot._id, bidEventId: winning._id }, winning.bidderId, lot.closedAt, session);
    }
    await lot.save({ session });
    await auctionEvent("auction.closed", lot, lot.closedAt, session);
    return true;
  });
}

export async function cancelRun(id, actor, reason) {
  return withMongoTransaction(mongoose.connection, async (session) => {
    const admin = actor.role === "Super Admin";
    const lot = requireRun(await Auction.findOne({ _id: id, ...(!admin && { createdBy: actor._id }) }).session(session));
    if (admin && !reason) throw new ErrorHandler("A cancellation reason is required for an administrative action.", 422);
    if (lot.status === "cancelled") return auctionView(lot, lot.status);
    if (!unfinished.includes(lot.status) || !admin && lot.bidCount > 0) {
      throw new ErrorHandler("This auction cannot be cancelled by this account in its current state.", 409);
    }
    const cancelled = await Auction.findOneAndUpdate({
      _id: id, revision: lot.revision, status: { $in: unfinished }, ...(!admin && { bidCount: 0 }),
      $expr: { $gt: ["$endsAt", "$$NOW"] },
    }, {
      $set: {
        status: "cancelled", outcome: "cancelled", cancelledBy: actor._id,
        cancellationReason: reason || "Cancelled by the seller before bidding.",
      },
      $inc: { revision: 1 }, $currentDate: { closedAt: true },
    }, { returnDocument: "after", session });
    if (!cancelled) throw conflict();
    await auctionEvent("auction.status", cancelled, cancelled.closedAt, session);
    return auctionView(cancelled, cancelled.status);
  });
}
