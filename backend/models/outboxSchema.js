import mongoose from "mongoose";
import { minorField } from "../utils/money.js";

const outboxSchema = new mongoose.Schema({
  eventId: { type: String, required: true, immutable: true, maxlength: 200 },
  type: {
    type: String, required: true, immutable: true,
    enum: ["bid.accepted", "auction.status", "auction.closed", "commission.settled", "notification.requested", "email.requested"],
  },
  payload: {
    auctionId: mongoose.Schema.Types.ObjectId,
    bidEventId: mongoose.Schema.Types.ObjectId,
    proofId: mongoose.Schema.Types.ObjectId,
    recipientId: mongoose.Schema.Types.ObjectId,
    revision: minorField(),
    amountMinor: minorField(),
    bidCount: minorField(),
    status: String,
    outcome: String,
    eventAt: Date,
    notification: { type: String, enum: ["winner", "outbid", "commission-settled"] },
  },
  attempts: { ...minorField(), default: 0 },
  leaseUntil: Date,
  nextAttemptAt: { type: Date, required: true },
  completedAt: Date,
  failedAt: Date,
  leaseToken: String,
  errorCode: String,
  deliveryStartedAt: Date,
}, { timestamps: true, strict: "throw" });

outboxSchema.index({ eventId: 1 }, { unique: true, name: "outbox_event_unique" });
outboxSchema.index({ completedAt: 1, failedAt: 1, nextAttemptAt: 1, leaseUntil: 1, _id: 1 }, { name: "outbox_claim" });
export const Outbox = mongoose.model("Outbox", outboxSchema);
