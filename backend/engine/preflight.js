import { transactionCapability } from "../database/transactions.js";
import { Auction } from "../models/auctionSchema.js";
import { BidEvent } from "../models/bidEventSchema.js";
import { Commission } from "../models/commissionSchema.js";
import { PaymentProof } from "../models/commissionProofSchema.js";
import { Job } from "../models/jobSchema.js";
import { Outbox } from "../models/outboxSchema.js";

export async function enginePreflight(connection) {
  if (!(await transactionCapability(connection.db)).supported) return "TRANSACTIONS_UNAVAILABLE";
  const required = [
    [Auction, ["auction_predecessor_unique"]], [BidEvent, ["bid_event_sequence_unique", "bid_event_request_unique"]],
    [Commission, ["commission_operation_unique", "commission_proof_unique"]],
    [PaymentProof, ["proof_request_unique"]], [Job, ["job_claim"]], [Outbox, ["outbox_event_unique", "outbox_claim"]],
  ];
  try {
    for (const [model, names] of required) {
      const existing = await connection.db.collection(model.collection.name).indexes();
      const expected = model.schema.indexes();
      if (names.some((name) => {
        const [key, options] = expected.find(([, index]) => index.name === name);
        const actual = existing.find((index) => index.name === name);
        return !actual || JSON.stringify(actual.key) !== JSON.stringify(key) || Boolean(actual.unique) !== Boolean(options.unique)
          || JSON.stringify(actual.partialFilterExpression) !== JSON.stringify(options.partialFilterExpression);
      })) return "ENGINE_INDEXES_UNAVAILABLE";
    }
  } catch {
    return "ENGINE_INDEXES_UNAVAILABLE";
  }
  return null;
}
