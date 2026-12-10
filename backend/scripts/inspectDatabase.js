import mongoose from "mongoose";
import { loadEnvironment, parseDatabaseConfig } from "../configuration/env.js";
import { enginePreflight } from "../engine/preflight.js";
import { transactionCapability, verifySnapshotRead } from "../database/transactions.js";

let client;
try {
  loadEnvironment();
  const { mongoUri, mongoDbName } = parseDatabaseConfig(process.env);
  client = new mongoose.mongo.MongoClient(mongoUri, { serverSelectionTimeoutMS: 6000 });
  const db = client.db(mongoDbName);
  const topology = await transactionCapability(db);
  const core = ["users", "auctions", "bids", "paymentproofs", "commissions"];
  const presence = await Promise.all(core.map(async (name) => [
    name, Boolean(await db.collection(name).findOne({}, { projection: { _id: 1 }, maxTimeMS: 2000 })),
  ]));
  if (topology.supported) await verifySnapshotRead(client, db);
  const snapshotReadVerified = topology.supported;
  const enginePreflightResult = await enginePreflight({ db });
  process.stdout.write(JSON.stringify({ ...topology, snapshotReadVerified, enginePreflight: enginePreflightResult ?? "passed", containsRecords: Object.fromEntries(presence) }) + "\n");
} catch {
  process.stderr.write("Database inspection unavailable. Check the configuration, connectivity and read permissions.\n");
  process.exitCode = 1;
} finally {
  await client?.close();
}
