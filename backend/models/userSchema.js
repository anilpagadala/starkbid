import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { minorField } from "../utils/money.js";

const userSchema = new mongoose.Schema({
  userName: {
    type: String,
    minLength: [3, "Username must caontain at least 3 characters."],
    maxLength: [40, "Username cannot exceed 40 characters."],
  },
  password: {
    type: String,
    select: false,
    minLength: [8, "Password must caontain at least 8 characters."],
  },
  email: String,
  normalizedEmail: { type: String, trim: true, lowercase: true, select: false },
  address: String,
  phone: String,
  profileImage: { type: new mongoose.Schema({
    public_id: { type: String, required: true },
    url: { type: String, required: true },
  }, { _id: false }) },
  paymentMethods: { select: false, type: new mongoose.Schema({
    bankTransfer: {
      bankAccountNumber: String,
      bankAccountName: String,
      bankName: String,
    },
    easypaisa: {
      easypaisaAccountNumber: Number,
    },
    paypal: {
      paypalEmail: String,
    },
  }, { _id: false }) },
  role: {
    type: String,
    enum: ["Auctioneer", "Bidder", "Super Admin"],
  },
  unpaidCommission: {
    type: Number,
    default: 0,
  },
  auctionsWon: {
    type: Number,
    default: 0,
  },
  moneySpent: {
    type: Number,
    default: 0,
  },
  unpaidCommissionMinor: minorField(),
  auctionWriteVersion: minorField(),
  commissionWriteVersion: minorField(),
  auctionWriteAt: { type: Date, select: false },
  moneySpentMinor: minorField(),
  credentialVersion: minorField(),
  emailChange: {
    type: new mongoose.Schema({
      email: { type: String, required: true },
      digest: { type: String, required: true },
      expiresAt: { type: Date, required: true },
    }, { _id: false }),
    select: false,
  },
  recovery: {
    type: new mongoose.Schema({
      digest: { type: String, required: true },
      expiresAt: { type: Date, required: true },
    }, { _id: false }),
    select: false,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
}, { timestamps: true });

userSchema.index({ normalizedEmail: 1 }, {
  name: "user_normalized_email_unique", unique: true,
  partialFilterExpression: { normalizedEmail: { $type: "string" } },
});
userSchema.index({ email: 1 }, { name: "user_legacy_email_lookup", collation: { locale: "en", strength: 2 } });
userSchema.index({ moneySpent: -1, _id: 1 }, { name: "user_leaderboard" });
userSchema.index({ createdAt: 1, role: 1 }, { name: "user_registration_analytics" });
userSchema.index({ "recovery.digest": 1 }, {
  name: "user_recovery_digest_unique", unique: true,
  partialFilterExpression: { "recovery.digest": { $type: "string" } },
});

userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.comparePassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

export const User = mongoose.model("User", userSchema);
