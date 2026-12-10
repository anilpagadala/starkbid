import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mongoose from "mongoose";

async function fixturePort() {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

function awaitListener(mongod) {
  return new Promise((resolve, reject) => {
    let output = "";
    const timeout = setTimeout(() => finish(new Error("MongoDB fixture did not become ready.")), 20000);
    const finish = (error) => {
      clearTimeout(timeout);
      mongod.off("error", onError);
      mongod.off("exit", onExit);
      mongod.stdout.off("data", onData);
      mongod.stdout.resume();
      if (error) reject(error);
      else resolve();
    };
    const onError = () => finish(new Error("MongoDB fixture could not start. Install mongod or set STARKBID_TEST_MONGOD."));
    const onExit = (code) => {
      const lines = output.trim().split("\n");
      const diagnostic = lines.find((line) => /"s"\s*:\s*"[EF]"/.test(line)) || lines.at(-1);
      finish(new Error(`MongoDB fixture stopped before readiness (${code}). ${diagnostic}`));
    };
    const onData = (chunk) => {
      output = (output + chunk).slice(-8192);
      if (output.includes("Waiting for connections")) finish();
    };
    mongod.once("error", onError);
    mongod.once("exit", onExit);
    mongod.stdout.on("data", onData);
  });
}

export async function startFixtureDatabase({ replicaSet = false } = {}) {
  const port = await fixturePort();
  const directory = await mkdtemp(join(tmpdir(), "starkbid-test-"));
  const name = "starkbid_test_rs";
  const address = `127.0.0.1:${port}`;
  const mongod = spawn(process.env.STARKBID_TEST_MONGOD || "mongod", [
    "--bind_ip", "127.0.0.1", "--port", String(port), "--dbpath", directory,
    ...(process.platform === "win32" ? [] : ["--nounixsocket"]),
    ...(replicaSet ? ["--replSet", name] : []),
  ], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  // Only the process and directory created by this fixture are removed.
  async function stop() {
    if (mongod.pid && mongod.exitCode === null && mongod.signalCode === null) {
      const exited = once(mongod, "exit");
      mongod.kill();
      await exited;
    }
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  try {
    await awaitListener(mongod);
    const directUri = `mongodb://${address}/?directConnection=true`;
    if (!replicaSet) return { uri: directUri, stop };
    const client = new mongoose.mongo.MongoClient(directUri, { serverSelectionTimeoutMS: 10000 });
    try {
      await client.db("admin").command({ replSetInitiate: { _id: name, members: [{ _id: 0, host: address }] } });
    } finally {
      await client.close();
    }
    return { uri: `mongodb://${address}/?replicaSet=${name}`, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
