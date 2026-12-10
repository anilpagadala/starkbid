import mongoose from "mongoose";
import { currencyField, minorField } from "../utils/money.js";

const commissionSchema = new mongoose.Schema({
  amount: { type: Number, immutable: true },
  kind: { type: String, enum: ["auction-accrual", "proof-settlement"], immutable: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", immutable: true },
  auctionId: { type: mongoose.Schema.Types.ObjectId, ref: "Auction", immutable: true },
  proofId: { type: mongoose.Schema.Types.ObjectId, ref: "PaymentProof", immutable: true },
  operationKey: { type: String, maxlength: 200, immutable: true, required() { return Boolean(this.currency); } },
  currency: { ...currencyField, immutable: true },
  amountMinor: { ...minorField(), immutable: true, required() { return Boolean(this.currency); } },
  createdAt: {
    type: Date,
    default: Date.now,
    immutable: true,
  },
});

commissionSchema.index({ operationKey: 1 }, {
  name: "commission_operation_unique", unique: true,
  partialFilterExpression: { operationKey: { $type: "string" } },
});
commissionSchema.index({ proofId: 1 }, {
  name: "commission_proof_unique", unique: true,
  partialFilterExpression: { proofId: { $type: "objectId" } },
});
commissionSchema.index({ user: 1, createdAt: -1, _id: -1 }, { name: "commission_seller_date" });
commissionSchema.index({ createdAt: 1 }, { name: "commission_analytics_date" });

export const Commission = mongoose.model("Commission", commissionSchema);
