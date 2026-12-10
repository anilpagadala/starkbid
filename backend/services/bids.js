import mongoose from "mongoose";
import { Auction } from "../models/auctionSchema.js";
import { Bid } from "../models/bidSchema.js";
import { BidEvent } from "../models/bidEventSchema.js";
import { auctionView } from "../presenters/publicData.js";
import { pageResponse } from "../http/responses.js";
import ErrorHandler from "../middlewares/error.js";
import { auctionStatusStages, literalSearch } from "./auctions.js";

function combinedBids(legacyMatch, eventMatch) {
  return [
    { $match: legacyMatch },
    { $project: {
      auctionId: "$auctionItem", amount: 1, amountMinor: 1, currency: 1,
      acceptedAt: { $literal: null }, source: { $literal: "legacy-summary" },
    } },
    { $unionWith: {
      coll: BidEvent.collection.name,
      pipeline: [
        { $match: eventMatch },
        { $project: {
          auctionId: 1, amount: { $divide: ["$amountMinor", 100] }, amountMinor: 1,
          currency: 1, acceptedAt: 1, source: { $literal: "bid-event" },
        } },
      ],
    } },
  ];
}

function summary(entry) {
  return {
    amount: entry.amount,
    ...(entry.currency && { currency: entry.currency }),
    ...(Number.isSafeInteger(entry.amountMinor) && { amountMinor: entry.amountMinor }),
    acceptedAt: entry.acceptedAt,
    source: entry.source,
  };
}

export async function bidHistory(id, page) {
  if (!await Auction.exists({ _id: id })) throw new ErrorHandler("Auction not found.", 404);
  const auctionId = new mongoose.Types.ObjectId(id);
  const rows = await Bid.aggregate([
    ...combinedBids({ auctionItem: auctionId }, { auctionId }),
    { $sort: { acceptedAt: -1, _id: -1 } },
    { $skip: (page.page - 1) * page.limit }, { $limit: page.limit + 1 },
  ]).option({ maxTimeMS: 3500 });
  return pageResponse(rows.map(summary), page);
}

function myBidStages(bidderId, now) {
  return [
    ...combinedBids({ "bidder.id": bidderId }, { bidderId }),
    { $sort: { amount: -1, acceptedAt: -1, _id: -1 } },
    { $group: { _id: "$auctionId", bid: { $first: "$$ROOT" } } },
    { $lookup: {
      from: Auction.collection.name, localField: "_id", foreignField: "_id", as: "auction",
      pipeline: [
        { $project: {
          title: 1, condition: 1, category: 1, "image.url": 1, startTime: 1, endTime: 1, startsAt: 1, endsAt: 1,
          startingBid: 1, currentBid: 1, startingBidMinor: 1, currentBidMinor: 1, currency: 1, status: 1,
          outcome: 1, highestBidder: 1, winningBidEventId: 1, createdAt: 1, engineVersion: 1,
        } },
        ...auctionStatusStages(now),
        { $lookup: { from: BidEvent.collection.name, localField: "winningBidEventId", foreignField: "_id",
          as: "winnerEvent", pipeline: [{ $project: { bidderId: 1 } }] } },
        { $set: { winner: { $ifNull: [{ $first: "$winnerEvent.bidderId" }, "$highestBidder", null] } } },
      ],
    } },
    { $unwind: "$auction" },
    { $set: { participation: { $switch: { branches: [
      { case: { $eq: ["$auction.viewStatus", "cancelled"] }, then: "cancelled" },
      { case: { $eq: ["$auction.viewStatus", "active"] }, then: {
        $cond: [
          { $cond: [
            { $and: [{ $ne: [{ $ifNull: ["$bid.amountMinor", null] }, null] }, { $ne: [{ $ifNull: ["$auction.currentBidMinor", null] }, null] }] },
            { $eq: ["$bid.amountMinor", "$auction.currentBidMinor"] },
            { $gte: ["$bid.amount", "$auction.currentBid"] },
          ] }, "leading", "outbid",
        ],
      } },
      { case: { $and: [{ $or: [
        { $eq: ["$auction.viewStatus", "settled"] },
        { $and: [{ $eq: ["$auction.viewStatus", "ended"] }, { $ne: ["$auction.engineVersion", 1] }] },
      ] }, { $ne: ["$auction.winner", null] }] },
        then: { $cond: [{ $eq: ["$auction.winner", bidderId] }, "won", "lost"] } },
    ], default: "awaiting-result" } } } },
  ];
}

export async function listMyBids(bidderId, query, now = new Date()) {
  const { page, limit, status, q } = query;
  const statusFilter = status === "active" ? { $in: ["leading", "outbid"] } : status;
  const rows = await Bid.aggregate([
    ...myBidStages(bidderId, now),
    ...(q ? [{ $match: { "auction.title": literalSearch(q) } }] : []),
    ...(status ? [{ $match: { participation: statusFilter } }] : []),
    { $sort: { "bid.acceptedAt": -1, _id: -1 } },
    { $skip: (page - 1) * limit }, { $limit: limit + 1 },
  ]).option({ maxTimeMS: 3500 });
  return pageResponse(rows.map(({ bid, auction, participation }) => ({
    auction: auctionView(auction, auction.viewStatus), bid: summary(bid), participation,
  })), query);
}

export async function bidderOverview(bidderId) {
  const [rows, committedBids, recent] = await Promise.all([
    Bid.aggregate([
      ...myBidStages(bidderId, new Date()),
      { $group: { _id: "$participation", count: { $sum: 1 } } },
    ]).option({ maxTimeMS: 3500 }),
    BidEvent.countDocuments({ bidderId }).maxTimeMS(3500),
    BidEvent.aggregate([
      { $match: { bidderId } },
      { $sort: { acceptedAt: -1, _id: -1 } },
      { $limit: 5 },
      { $lookup: { from: Auction.collection.name, localField: "auctionId", foreignField: "_id",
        as: "lot", pipeline: [{ $project: { title: 1 } }] } },
      { $project: { auctionId: 1, amountMinor: 1, currency: 1, acceptedAt: 1, title: { $first: "$lot.title" } } },
    ]).option({ maxTimeMS: 3500 }),
  ]);
  const counts = Object.fromEntries(rows.map(({ _id, count }) => [_id, count]));
  return { counts, committedBids, recent };
}
