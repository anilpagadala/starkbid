import { Auction } from "../models/auctionSchema.js";
import { BidEvent } from "../models/bidEventSchema.js";
import { PaymentProof } from "../models/commissionProofSchema.js";
import { auctionStatusStages } from "./auctions.js";
import { Commission } from "../models/commissionSchema.js";
import { User } from "../models/userSchema.js";

const months = () => Array(12).fill(0);
const period = (year) => ({
  createdAt: { $gte: new Date(Date.UTC(year, 0)), $lt: new Date(Date.UTC(year + 1, 0)) },
});

export async function registrationsByMonth(year = new Date().getUTCFullYear()) {
  const rows = await User.aggregate([
    { $match: { ...period(year), role: { $in: ["Bidder", "Auctioneer"] } } },
    { $group: { _id: { month: { $month: "$createdAt" }, role: "$role" }, count: { $sum: 1 } } },
  ]);
  const biddersArray = months();
  const auctioneersArray = months();
  for (const { _id, count } of rows) {
    const target = _id.role === "Bidder" ? biddersArray : auctioneersArray;
    target[_id.month - 1] = count;
  }
  return { year, timezone: "UTC", biddersArray, auctioneersArray };
}

export async function revenueByMonth(year = new Date().getUTCFullYear()) {
  const rows = await Commission.aggregate([
    { $match: { ...period(year), kind: { $ne: "auction-accrual" } } },
    { $group: {
      _id: { month: { $month: "$createdAt" }, currency: { $ifNull: ["$currency", null] } },
      minor: { $sum: "$amountMinor" },
      legacy: { $sum: "$amount" },
      count: { $sum: 1 },
    } },
  ]);
  const totalMonthlyRevenue = months();
  const inrMonthlyRevenueMinor = months();
  const legacyMonthlyRevenue = months();
  const legacyEntryCount = months();
  for (const row of rows) {
    const index = row._id.month - 1;
    if (row._id.currency === "INR") {
      inrMonthlyRevenueMinor[index] = row.minor;
      totalMonthlyRevenue[index] += row.minor / 100;
    } else {
      legacyMonthlyRevenue[index] = row.legacy;
      legacyEntryCount[index] = row.count;
      totalMonthlyRevenue[index] += row.legacy;
    }
  }
  return { year, timezone: "UTC", totalMonthlyRevenue, inrMonthlyRevenueMinor, legacyMonthlyRevenue, legacyEntryCount };
}

export async function adminDashboard({ from, to }, now = new Date()) {
  const until = new Date(to.getTime() + 86400000);
  const matchDate = (field) => ({ [field]: { $gte: from, $lt: until } });
  const unit = (until - from) / 86400000 <= 62 ? "day" : "month";
  const bucket = (field) => ({ $dateTrunc: { date: "$" + field, unit, timezone: "UTC" } });
  const limit = { maxTimeMS: 4500 };
  const [registrations, opened, completed, fees, balances, pendingProofs, activity] = await Promise.all([
    User.aggregate([
      { $match: matchDate("createdAt") },
      { $group: { _id: { date: bucket("createdAt"), role: "$role" }, count: { $sum: 1 } } },
    ]).option(limit),
    Auction.aggregate([
      { $match: matchDate("createdAt") },
      { $project: { createdAt: 1, startsAt: 1, endsAt: 1, startTime: 1, endTime: 1, status: 1 } },
      ...auctionStatusStages(now),
      { $group: { _id: bucket("createdAt"), count: { $sum: 1 }, active: { $sum: { $cond: [{ $eq: ["$viewStatus", "active"] }, 1, 0] } } } },
    ]).option(limit),
    Auction.aggregate([
      { $match: { ...matchDate("closedAt"), engineVersion: 1, status: "settled", outcome: { $in: ["sold", "unsold"] } } },
      { $group: { _id: bucket("closedAt"), count: { $sum: 1 },
        saleMinor: { $sum: { $cond: [{ $eq: ["$outcome", "sold"] }, { $toDecimal: "$currentBidMinor" }, 0] } } } },
    ]).option(limit),
    Commission.aggregate([
      { $match: { ...matchDate("createdAt"), currency: "INR", kind: { $in: ["auction-accrual", "proof-settlement"] } } },
      { $group: { _id: { date: bucket("createdAt"), kind: "$kind" }, amount: { $sum: { $toDecimal: "$amountMinor" } } } },
    ]).option(limit),
    User.aggregate([{ $match: { role: "Auctioneer" } }, { $group: { _id: null,
      canonical: { $sum: { $toDecimal: { $ifNull: ["$unpaidCommissionMinor", 0] } } },
      legacyCount: { $sum: { $cond: [{ $gt: ["$unpaidCommission", 0] }, 1, 0] } },
    } }]).option(limit),
    PaymentProof.countDocuments({ status: "Pending" }).maxTimeMS(limit.maxTimeMS),
    BidEvent.aggregate([
      { $match: matchDate("acceptedAt") },
      { $group: { _id: bucket("acceptedAt"), count: { $sum: 1 } } },
    ]).option(limit),
  ]);
  const metrics = { registrations: 0, bidders: 0, auctioneers: 0, auctionsCreated: 0, active: 0, completed: 0,
    pendingProofs, committedBids: 0, outstandingMinor: balances[0]?.canonical.toString() ?? "0",
    legacyBalanceAccounts: balances[0]?.legacyCount ?? 0 };
  const rows = new Map();
  const cursor = new Date(from);
  if (unit === "month") cursor.setUTCDate(1);
  while (cursor < until) {
    const date = cursor.toISOString().slice(0, 10);
    rows.set(date, { date, bidders: 0, auctioneers: 0, created: 0, completed: 0, bids: 0,
      assessedMinor: "0", collectedMinor: "0", saleMinor: "0" });
    if (unit === "month") cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  const rowAt = (date) => rows.get(date.toISOString().slice(0, 10));
  for (const { _id, count } of registrations) {
    metrics.registrations += count;
    const key = { Bidder: "bidders", Auctioneer: "auctioneers" }[_id.role];
    if (key) {
      rowAt(_id.date)[key] = count;
      metrics[key] += count;
    }
  }
  for (const { _id, count, active } of opened) {
    rowAt(_id).created = count;
    metrics.auctionsCreated += count;
    metrics.active += active;
  }
  for (const { _id, count, saleMinor } of completed) {
    Object.assign(rowAt(_id), { completed: count, saleMinor: saleMinor.toString() });
    metrics.completed += count;
  }
  for (const { _id, count } of activity) {
    rowAt(_id).bids = count;
    metrics.committedBids += count;
  }
  for (const { _id, amount } of fees) {
    rowAt(_id.date)[_id.kind === "auction-accrual" ? "assessedMinor" : "collectedMinor"] = amount.toString();
  }
  const buckets = [...rows.values()];
  for (const field of ["assessedMinor", "collectedMinor", "saleMinor"]) {
    metrics[field] = buckets.reduce((total, row) => total + BigInt(row[field]), 0n).toString();
  }
  return { timezone: "UTC", currency: "INR", unit, metrics, buckets };
}
