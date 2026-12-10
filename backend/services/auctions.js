import { Auction } from "../models/auctionSchema.js";
import { BidEvent } from "../models/bidEventSchema.js";
import ErrorHandler from "../middlewares/error.js";
import { auctionStatus, auctionWindow } from "../utils/dates.js";
import { auctionView, bidSummary } from "../presenters/publicData.js";
import { pageResponse } from "../http/responses.js";

const lotFields = "title description category condition startingBid currentBid startTime endTime image.url createdAt startsAt endsAt status outcome currency startingBidMinor currentBidMinor engineVersion revision bidCount previousRunId successorRunId";
const lotProjection = Object.fromEntries(lotFields.split(" ").map((field) => [field, 1]));
const terminal = ["ended", "settled", "cancelled"];
const sorter = {
  recent: { createdAt: -1, _id: -1 },
  ending: { sortEnd: 1, _id: 1 },
  "price-asc": { sortPriceMinor: 1, _id: 1 },
  "price-desc": { sortPriceMinor: -1, _id: -1 },
};

export async function listAuctions(ownerId) {
  const query = ownerId ? { createdBy: ownerId } : {};
  const items = await Auction.find(query).select(lotFields).lean();
  return items.map((item) => auctionView(item));
}

export async function getAuction(id, viewer) {
  const auction = await Auction.findById(id)
    .select(viewer ? `${lotFields} bids.userName bids.profileImage bids.amount highestBidder` : lotFields).lean();
  if (!auction) throw new ErrorHandler("Auction not found.", 404);
  const auctionItem = auctionView(auction);
  if (!viewer) return { auctionItem };
  let bidders;
  if (auction.engineVersion === 1) {
    const events = await BidEvent.find({ auctionId: auction._id })
      .select("bidderName bidderImage amountMinor acceptedAt").sort({ sequence: -1 }).limit(100).lean();
    bidders = events.map((event) => ({
      userName: event.bidderName, profileImage: event.bidderImage,
      amount: event.amountMinor / 100, acceptedAt: event.acceptedAt,
    }));
  } else {
    bidders = (auction.bids ?? []).sort((a, b) => b.amount - a.amount).map(bidSummary);
  }
  return { auctionItem, bidders, wonByViewer: auction.outcome === "sold" && Boolean(auction.highestBidder?.equals(viewer)) };
}

export async function assertOwner(id, owner) {
  if (!await Auction.exists({ _id: id, createdBy: owner })) throw new ErrorHandler("Auction not found.", 404);
}

function normalizedDate(field, legacy) {
  const raw = { $ifNull: [legacy, ""] };
  return { $ifNull: [
    field,
    {
      $cond: [
        { $regexMatch: { input: raw, regex: /(?:[T ].*(?:Z|[+-]\d{2}:?\d{2})| GMT[+-]\d{4}(?: \([^\r\n]*\))?)$/i } },
        { $convert: { input: { $arrayElemAt: [{ $split: [raw, " ("] }, 0] }, to: "date", onError: null, onNull: null } },
        null,
      ],
    },
  ] };
}

export function auctionStatusStages(now) {
  return [
    { $set: { startsAt: normalizedDate("$startsAt", "$startTime"), endsAt: normalizedDate("$endsAt", "$endTime") } },
    { $set: {
      viewStatus: { $switch: { branches: [
        { case: { $in: ["$status", terminal] }, then: "$status" },
        { case: { $or: [{ $eq: ["$startsAt", null] }, { $eq: ["$endsAt", null] }, { $gte: ["$startsAt", "$endsAt"] }] }, then: "unknown" },
        { case: { $lt: [now, "$startsAt"] }, then: "scheduled" },
        { case: { $gte: [now, "$endsAt"] }, then: "ended" },
      ], default: "active" } },
    } },
  ];
}

export const literalSearch = (text) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

export async function discoverAuctions(query, now = new Date()) {
  const { q, category, status, sort, minPrice, maxPrice, page, limit } = query;
  const filter = category ? { category } : {};
  if (q) {
    const term = literalSearch(q);
    filter.$or = [{ title: term }, { description: term }];
  }
  const stages = [
    { $match: filter },
    { $project: lotProjection },
    ...auctionStatusStages(now),
    { $set: {
      sortPriceMinor: { $cond: [
        { $gt: ["$currentBid", 0] },
        { $ifNull: ["$currentBidMinor", { $multiply: ["$currentBid", 100] }] },
        { $ifNull: ["$startingBidMinor", { $multiply: ["$startingBid", 100] }] },
      ] },
      sortEnd: { $ifNull: ["$endsAt", new Date("9999-12-31T00:00:00Z")] },
    } },
  ];
  const criteria = status ? { viewStatus: status } : {};
  if (minPrice !== undefined || maxPrice !== undefined) {
    criteria.sortPriceMinor = {
      ...(minPrice !== undefined && { $gte: minPrice }),
      ...(maxPrice !== undefined && { $lte: maxPrice }),
    };
  }
  const rows = await Auction.aggregate([
    ...stages, { $match: criteria }, { $sort: sorter[sort] },
    { $skip: (page - 1) * limit }, { $limit: limit + 1 },
  ]).option({ maxTimeMS: 3500 });
  return pageResponse(rows.map((item) => auctionView(item, item.viewStatus ?? auctionStatus(item, now))), query);
}

function ownedAuctionStages(owner, now) {
  return [
    ...(owner ? [{ $match: { createdBy: owner } }] : []),
    { $project: { ...lotProjection, closedAt: 1, cancellationReason: 1 } },
    ...auctionStatusStages(now),
  ];
}

export async function listManagedAuctions(owner, query, now = new Date()) {
  const { q, status, page, limit } = query;
  const statusFilter = status === "completed" ? { viewStatus: { $in: ["ended", "settled"] } } :
    ["sold", "unsold"].includes(status) ? { outcome: status } : status ? { viewStatus: status } : {};
  const rows = await Auction.aggregate([
    ...ownedAuctionStages(owner, now),
    { $match: { ...statusFilter, ...(q && { title: literalSearch(q) }) } },
    { $sort: sorter.recent }, { $skip: (page - 1) * limit }, { $limit: limit + 1 },
  ]).option({ maxTimeMS: 3500 });
  return pageResponse(rows.map((item) => ({
    ...auctionView(item, item.viewStatus), closedAt: item.closedAt, cancellationReason: item.cancellationReason,
  })), query);
}

export async function sellerOverview(owner, now = new Date()) {
  const results = await Auction.aggregate([
    ...ownedAuctionStages(owner, now),
    { $group: { _id: { status: "$viewStatus", outcome: "$outcome" }, count: { $sum: 1 },
      bids: { $sum: { $ifNull: ["$bidCount", 0] } },
    } },
  ]).option({ maxTimeMS: 3500 });
  const counts = { total: 0, completed: 0, bids: 0 };
  for (const { _id, count, bids } of results) {
    counts.total += count;
    counts.bids += bids;
    if (["ended", "settled"].includes(_id.status)) counts.completed += count;
    counts[_id.status] = (counts[_id.status] ?? 0) + count;
    if (["sold", "unsold"].includes(_id.outcome)) counts[_id.outcome] = (counts[_id.outcome] ?? 0) + count;
  }
  return counts;
}

export async function getManagedAuction(id, user) {
  const owner = user.role === "Auctioneer" ? { createdBy: user._id } : {};
  const lot = await Auction.findOne({ _id: id, ...owner }).select(`${lotFields} closedAt cancellationReason`).lean();
  if (!lot) throw new ErrorHandler("Auction not found.", 404);
  return { ...auctionView(lot), closedAt: lot.closedAt, cancellationReason: lot.cancellationReason };
}
