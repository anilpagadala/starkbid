import mongoose from "mongoose";

const jobSchema = new mongoose.Schema({
  _id: String,
  type: { type: String, required: true, enum: ["auction-activate", "auction-close", "proof-settle"] },
  resourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  nextAttemptAt: { type: Date, required: true },
  attempts: { type: Number, default: 0 },
  leaseUntil: Date,
  leaseToken: String,
  completedAt: Date,
  failedAt: Date,
  errorCode: String,
});
jobSchema.index({ completedAt: 1, failedAt: 1, nextAttemptAt: 1, leaseUntil: 1, _id: 1 }, { name: "job_claim" });
export const Job = mongoose.model("Job", jobSchema);
