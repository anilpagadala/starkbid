import mongoose from "mongoose";
import { currencyField, minorField } from "../utils/money.js";

const bidSchema = new mongoose.Schema({
  amount: Number,
  amountMinor: { ...minorField(1), required() { return Boolean(this.currency); } },
  currency: currencyField,
  bidder: {
    id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    userName: String,
    profileImage: String,
  },
  auctionItem: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Auction",
    required: true,
  },
});

bidSchema.index({ auctionItem: 1, "bidder.id": 1 }, { name: "legacy_bid_auction_bidder" });
bidSchema.index({ "bidder.id": 1, _id: -1 }, { name: "legacy_bidder_activity" });

export const Bid = mongoose.model("Bid", bidSchema);
