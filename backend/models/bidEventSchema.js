import mongoose from "mongoose";
import { currencyField, minorField } from "../utils/money.js";

const ref = (name) => ({ type: mongoose.Schema.Types.ObjectId, ref: name, required: true, immutable: true });
const bidEventSchema = new mongoose.Schema({
  auctionId: ref("Auction"),
  bidderId: ref("User"),
  amountMinor: { ...minorField(1), required: true, immutable: true },
  currency: { ...currencyField, required: true, immutable: true },
  acceptedAt: { type: Date, required: true, immutable: true },
  auctionVersion: { ...minorField(1), immutable: true },
  bidderName: { type: String, immutable: true, maxlength: 40 },
  bidderImage: { type: String, immutable: true },
  sequence: { ...minorField(1), required: true, immutable: true },
  idempotencyKey: { type: String, required: true, immutable: true, maxlength: 128 },
});

bidEventSchema.index({ auctionId: 1, sequence: -1 }, { unique: true, name: "bid_event_sequence_unique" });
bidEventSchema.index({ auctionId: 1, bidderId: 1, idempotencyKey: 1 }, {
  unique: true, name: "bid_event_request_unique",
});
bidEventSchema.index({ bidderId: 1, acceptedAt: -1, _id: -1 }, { name: "bid_event_bidder_date" });
export const BidEvent = mongoose.model("BidEvent", bidEventSchema);
