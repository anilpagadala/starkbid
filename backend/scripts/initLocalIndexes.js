import mongoose from "mongoose";
import { connection } from "../database/connection.js";
import { verifySnapshotRead } from "../database/transactions.js";
import { enginePreflight } from "../engine/preflight.js";
import { Auction } from "../models/auctionSchema.js";
import { Bid } from "../models/bidSchema.js";
import { BidEvent } from "../models/bidEventSchema.js";
import { Commission } from "../models/commissionSchema.js";
import { PaymentProof } from "../models/commissionProofSchema.js";
import { Job } from "../models/jobSchema.js";
import { Outbox } from "../models/outboxSchema.js";
import { Session } from "../models/sessionSchema.js";
import { User } from "../models/userSchema.js";

const [mongoUri, ...extra] = process.argv.slice(2);
const localTarget = /^mongodb:\/\/(?:localhost|127\.0\.0\.1):\d{1,5}\/(starkbid_[a-z0-9_]+)\?replicaSet=[a-zA-Z0-9_-]+$/;
const mongoDbName = localTarget.exec(mongoUri)?.[1];

if (!mongoDbName || extra.length) {
  console.error("Provide an explicit loopback MongoDB URI with a starkbid_ database name and a replicaSet parameter.");
  process.exitCode = 1;
} else {
  try {
    await connection({ mongoUri, mongoDbName, localMedia: true });
    const db = mongoose.connection;
    await verifySnapshotRead(db.getClient(), db.db, { requireReplicaPrimary: true });
    for (const model of [Auction, Bid, BidEvent, Commission, PaymentProof, Job, Outbox, Session, User]) {
      await model.createCollection();
      await model.createIndexes();
    }
    if (await enginePreflight(db)) throw new Error("Engine index verification failed.");
    console.log("Local schema indexes are ready. All nine engine index signatures passed.");
  } catch (error) {
    console.error("Local index setup failed:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
