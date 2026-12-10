import mongoose from "mongoose";
import { Auction } from "../models/auctionSchema.js";
import { PaymentProof } from "../models/commissionProofSchema.js";
import { Commission } from "../models/commissionSchema.js";
import { User } from "../models/userSchema.js";
import { Job } from "../models/jobSchema.js";
import { withMongoTransaction } from "../database/transactions.js";
import ErrorHandler from "../middlewares/error.js";
import { pageResponse } from "../http/responses.js";
import { proofView } from "../presenters/publicData.js";

const proofFields = "status amount amountMinor currency comment uploadedAt proof.deliveryType engineVersion appliedAmountMinor reviewReason reviewedAt settledAt";

export async function sellerProofs(userId, query) {
  const rows = await PaymentProof.find({ userId, ...(query.status && { status: query.status }) }).select(proofFields)
    .sort({ uploadedAt: -1, _id: -1 }).skip((query.page - 1) * query.limit).limit(query.limit + 1).lean();
  return pageResponse(rows.map((proof) => proofView(proof)), query);
}

export async function adminProofs() {
  const rows = await PaymentProof.find().select(`userId ${proofFields}`).lean();
  return rows.map((proof) => proofView(proof, true));
}

export async function adminProof(id) {
  const record = await PaymentProof.findById(id).select(`userId ${proofFields}`).lean();
  if (!record) throw new ErrorHandler("Payment proof not found.", 404);
  const user = await User.findById(record.userId).select("userName unpaidCommissionMinor unpaidCommission").lean();
  return { ...proofView(record, true), sellerName: user?.userName, balanceMinor: user?.unpaidCommissionMinor ?? 0,
    legacyBalance: user?.unpaidCommission ?? 0 };
}

export async function getPrivateProofAsset(id) {
  const record = await PaymentProof.findById(id).select("proof.public_id proof.deliveryType proof.format").lean();
  if (!record) throw new ErrorHandler("Payment proof not found.", 404);
  const proof = record.proof;
  if (!proof || proof.deliveryType !== "authenticated" || !proof.public_id || !proof.format) {
    throw new ErrorHandler("This legacy proof has no private media available.", 409);
  }
  return { publicId: proof.public_id, format: proof.format };
}

export async function reconcileSeller(id) {
  const sellerId = new mongoose.Types.ObjectId(id);
  return withMongoTransaction(mongoose.connection, async (session) => {
    const seller = await User.findOne({ _id: sellerId, role: "Auctioneer" })
      .select("unpaidCommission unpaidCommissionMinor").session(session).lean();
    if (!seller) throw new ErrorHandler("Seller not found.", 404);
    const ledger = await Commission.aggregate([
      { $match: { user: sellerId, currency: "INR", kind: { $in: ["auction-accrual", "proof-settlement"] } } },
      { $group: { _id: "$kind", amount: { $sum: { $toDecimal: "$amountMinor" } }, entries: { $sum: 1 } } },
    ]).session(session);
    const getAmount = (kind) => BigInt(ledger.find((row) => row._id === kind)?.amount.toString() ?? "0");
    const accruedMinor = getAmount("auction-accrual");
    const settledMinor = getAmount("proof-settlement");
    const expectedMinor = accruedMinor - settledMinor;
    const balanceMinor = seller.unpaidCommissionMinor ?? 0;
    const soldRuns = await Auction.countDocuments({ createdBy: sellerId, engineVersion: 1, outcome: "sold" }).session(session);
    const accruedRuns = ledger.find((row) => row._id === "auction-accrual")?.entries ?? 0;
    const approvedProofs = await PaymentProof.find({ userId: sellerId, engineVersion: 1, status: "Approved" })
      .select("_id").sort({ _id: 1 }).limit(50).session(session).lean();
    const failedProofs = await Job.find({ _id: { $in: approvedProofs.map((proof) => `proof-settle:${proof._id}`) },
      failedAt: { $type: "date" } }).select("resourceId errorCode").session(session).lean();
    return {
      currency: "INR", accruedMinor: String(accruedMinor), settledMinor: String(settledMinor), expectedMinor: String(expectedMinor),
      balanceMinor, balancesMatch: expectedMinor === BigInt(balanceMinor), soldRuns, accruedRuns,
      legacyUnclassifiedBalance: seller.unpaidCommission ?? 0,
      failedProofs: failedProofs.map(({ resourceId, errorCode }) => ({ proofId: resourceId, code: errorCode })),
    };
  });
}

export async function listAdminProofs(query) {
  const rows = await PaymentProof.aggregate([
    { $match: query.status ? { status: query.status } : {} },
    { $sort: { uploadedAt: -1, _id: -1 } },
    { $skip: (query.page - 1) * query.limit }, { $limit: query.limit + 1 },
    { $project: Object.fromEntries(`userId ${proofFields}`.split(" ").map((key) => [key, 1])) },
    { $lookup: { from: User.collection.name, localField: "userId", foreignField: "_id",
      as: "seller", pipeline: [{ $project: { userName: 1 } }] } },
  ]).option({ maxTimeMS: 3500 });
  return pageResponse(rows.map((row) => ({ ...proofView(row, true), sellerName: row.seller[0]?.userName })), query);
}

export async function sellerCommission(user) {
  const rows = await Commission.aggregate([
    { $match: { user: user._id, currency: "INR", kind: { $in: ["auction-accrual", "proof-settlement"] } } },
    { $group: { _id: "$kind", amount: { $sum: { $toDecimal: "$amountMinor" } } } },
  ]).option({ maxTimeMS: 3500 });
  const totals = Object.fromEntries(rows.map(({ _id, amount }) => [_id, amount.toString()]));
  return {
    currency: "INR", assessedMinor: totals["auction-accrual"] ?? "0", settledMinor: totals["proof-settlement"] ?? "0",
    outstandingMinor: user.unpaidCommissionMinor ?? 0, legacyBalance: user.unpaidCommission ?? 0,
  };
}

export async function sellerSettlements(userId, query) {
  const rows = await Commission.find({ user: userId, currency: "INR", kind: "proof-settlement" })
    .select("proofId amountMinor currency createdAt").sort({ createdAt: -1, _id: -1 })
    .skip((query.page - 1) * query.limit).limit(query.limit + 1).maxTimeMS(3500).lean();
  return pageResponse(rows, query);
}
