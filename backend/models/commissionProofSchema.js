import mongoose from "mongoose";
import { currencyField, minorField } from "../utils/money.js";

const paymentProofSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  proof: {
    public_id: {
      type: String,
      required: true,
    },
    url: {
      type: String,
    },
    format: String,
    deliveryType: { type: String, enum: ["authenticated"] },
  },
  uploadedAt: {
    type: Date,
    default: Date.now,
  },
  status: {
    type: String,
    default: "Pending",
    enum: ["Pending", "Approved", "Rejected", "Settled"],
  },
  amount: Number,
  engineVersion: { type: Number, enum: [1] },
  submissionKey: String,
  submissionDigest: { type: String, select: false },
  amountMinor: { ...minorField(1), required() { return Boolean(this.currency); } },
  appliedAmountMinor: minorField(),
  currency: currencyField,
  reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  reviewedAt: Date,
  settledAt: Date,
  reviewReason: { type: String, maxlength: 2000 },
  comment: String,
});

paymentProofSchema.index({ status: 1, uploadedAt: 1, _id: 1 }, { name: "proof_status_date" });
paymentProofSchema.index({ userId: 1, uploadedAt: -1, _id: -1 }, { name: "proof_seller_date" });
paymentProofSchema.index({ userId: 1, submissionKey: 1 }, { name: "proof_request_unique", unique: true,
  partialFilterExpression: { submissionKey: { $type: "string" } } });

export const PaymentProof = mongoose.model("PaymentProof", paymentProofSchema);
