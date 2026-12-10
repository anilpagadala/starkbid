import ErrorHandler from "../middlewares/error.js";

export async function transactionCapability(db) {
  const hello = await db.admin().command({ hello: 1 });
  const kind = hello.msg === "isdbgrid" ? "sharded" : hello.setName ? "replicaSet" : "standalone";
  const supported = kind !== "standalone" && Number.isInteger(hello.logicalSessionTimeoutMinutes)
    && hello.maxWireVersion >= (kind === "sharded" ? 8 : 7);
  return { kind, supported };
}

export async function withMongoTransaction(connection, operation) {
  if (!(await transactionCapability(connection.db)).supported) {
    throw new ErrorHandler("This operation requires a MongoDB replica set or sharded cluster.", 503, "TRANSACTIONS_UNAVAILABLE");
  }
  return connection.transaction(operation, {
    readConcern: { level: "snapshot" }, writeConcern: { w: "majority" },
  });
}

export async function verifySnapshotRead(client, db, { requireReplicaPrimary = false } = {}) {
  if (requireReplicaPrimary) {
    const hello = await db.admin().command({ hello: 1 });
    if (!hello.setName || !hello.isWritablePrimary) throw new Error("The local replica set primary is unavailable.");
  }
  const session = client.startSession();
  try {
    session.startTransaction({ readConcern: { level: "snapshot" } });
    await db.collection("users").findOne({}, { session, projection: { _id: 1 }, maxTimeMS: 2000 });
    await session.commitTransaction();
  } finally {
    await session.endSession();
  }
}
