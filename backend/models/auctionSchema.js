import mongoose from "mongoose";
import { currencyField, minorField } from "../utils/money.js";

const auctionSchema = new mongoose.Schema({
  title: String,
  description: String,
  startingBid: Number,
  category: String,
  condition: {
    type: String,
    enum: ["New", "Used"],
  },
  currentBid: { type: Number, default: 0 },
  startTime: String,
  endTime: String,
  startsAt: Date,
  endsAt: Date,
  currency: currencyField,
  startingBidMinor: { ...minorField(1), required() { return Boolean(this.currency); } },
  currentBidMinor: { ...minorField(), required() { return Boolean(this.currency); } },
  status: { type: String, enum: ["scheduled", "active", "ended", "settled", "cancelled"] },
  engineVersion: { type: Number, enum: [1] },
  outcome: { type: String, enum: ["sold", "unsold", "cancelled"] },
  winningBidEventId: { type: mongoose.Schema.Types.ObjectId, ref: "BidEvent" },
  previousRunId: { type: mongoose.Schema.Types.ObjectId, ref: "Auction" },
  successorRunId: { type: mongoose.Schema.Types.ObjectId, ref: "Auction" },
  acceptedAt: Date,
  closedAt: Date,
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  cancellationReason: String,
  bidCount: minorField(),
  revision: minorField(),
  commissionRateBps: { ...minorField(), max: 10000 },
  image: {
    public_id: {
      type: String,
      required: true,
    },
    url: {
      type: String,
      required: true,
    },
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  bids: [
    {
      userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
      userName: String,
      profileImage: String,
      amount: Number,
    },
  ],
  highestBidder: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
  },
  commissionCalculated: {
    type: Boolean,
    default: false,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

auctionSchema.index({ endsAt: 1, _id: 1 }, { name: "auction_ending" });
auctionSchema.index({ category: 1, endsAt: 1, _id: 1 }, { name: "auction_category_ending" });
auctionSchema.index({ createdAt: -1, _id: -1 }, { name: "auction_recent" });
auctionSchema.index({ createdBy: 1, endsAt: 1, _id: 1 }, { name: "auction_owner_ending" });
auctionSchema.index({ status: 1, endsAt: 1, _id: 1 }, { name: "auction_status_ending" });
auctionSchema.index({ previousRunId: 1 }, { name: "auction_predecessor_unique", unique: true,
  partialFilterExpression: { previousRunId: { $type: "objectId" } } });

export const Auction = mongoose.model("Auction", auctionSchema);
