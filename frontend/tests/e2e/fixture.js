import { once } from "node:events";
import { createServer } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer as createVite } from "vite";
import { createApp, createLogger } from "../../../backend/app.js";
import { parseConfig } from "../../../backend/configuration/env.js";
import { connection } from "../../../backend/database/connection.js";
import { createProcessor, startWorker } from "../../../backend/engine/worker.js";
import { Auction } from "../../../backend/models/auctionSchema.js";
import { BidEvent } from "../../../backend/models/bidEventSchema.js";
import { Commission } from "../../../backend/models/commissionSchema.js";
import { Job } from "../../../backend/models/jobSchema.js";
import { Outbox } from "../../../backend/models/outboxSchema.js";
import { PaymentProof } from "../../../backend/models/commissionProofSchema.js";
import { Session } from "../../../backend/models/sessionSchema.js";
import { User } from "../../../backend/models/userSchema.js";
import { attachSockets } from "../../../backend/realtime/socket.js";
import { startFixtureDatabase } from "../../../backend/tests/helpers/mongodb.js";

export const bidderEmail = "marketplace-bidder@example.test";
export const sellerEmail = "phase5-seller@example.test";
export const commissionEmail = "phase5-commission@example.test";
export const adminEmail = "phase5-admin@example.test";

export async function startMarketplace() {
  const replica = await startFixtureDatabase({ replicaSet: true });
  const port = 4317;
  const origin = `http://127.0.0.1:${port}`;
  const logger = createLogger("silent");
  const password = randomBytes(24).toString("base64url");
  const mail = [];
  const settings = parseConfig({
    NODE_ENV: "test", MONGO_URI: replica.uri, MONGO_DB_NAME: "starkbid_phase4_fixture",
    FRONTEND_URL: origin, JWT_SECRET_KEY: randomBytes(40).toString("base64url"),
    CLOUDINARY_CLOUD_NAME: "fixture", CLOUDINARY_API_KEY: "fixture", CLOUDINARY_API_SECRET: "fixture",
    RECOVERY_ENABLED: "true", RECOVERY_URL: `${origin}/account/reset`, SMTP_HOST: "mail.example.test",
    SMTP_PORT: "2525", SMTP_MAIL: "service@example.test", SMTP_PASSWORD: "fixture",
  });
  let vite;
  let realtime;
  let stopWorker;
  const server = createServer(createApp({ settings, logger, engineReady: () => true,
    mailer: { send: async (message) => { mail.push(message); } },
    media: {
      upload: async () => ({ public_id: randomUUID(), secure_url: "/editorial/hero-watch.webp", format: "png" }),
      remove: async () => {},
      proofLink: () => origin + "/editorial/hero-watch.webp",
    },
  }));
  async function stop() {
    await stopWorker?.();
    await vite?.close();
    if (realtime) await realtime.io.close();
    else if (server.listening) await new Promise((resolve) => server.close(resolve));
    await Auction.db.close();
    await replica.stop();
  }
  try {
    await connection(settings);
    for (const model of [Auction, BidEvent, Commission, Job, Outbox, PaymentProof, Session, User]) {
      await model.createCollection();
      await model.createIndexes();
    }
    const watch = { public_id: "fixture/chronograph", url: "/editorial/hero-watch.webp" };
    const seller = await User.create({ role: "Auctioneer", userName: "Fixture seller", email: "marketplace-seller@example.test",
      password, phone: "+12025550123", address: "Synthetic address", profileImage: watch });
    await User.create({ role: "Bidder", userName: "Fixture bidder", email: bidderEmail,
      password, phone: "+12025550123", address: "Synthetic address", profileImage: watch, auctionsWon: 2, moneySpentMinor: 475000 });
    const phase5Accounts = await User.create([
      { role: "Auctioneer", userName: "Phase Five Seller", email: sellerEmail },
      { role: "Auctioneer", userName: "Commission Seller", email: commissionEmail, unpaidCommissionMinor: 6000 },
      { role: "Super Admin", userName: "Phase Five Admin", email: adminEmail },
    ].map((account) => ({ ...account, password, phone: "+12025550123", address: "Synthetic address", profileImage: watch })));
    await Commission.create({ user: phase5Accounts[1]._id, operationKey: randomUUID(), currency: "INR", kind: "auction-accrual", amountMinor: 6000 });
    const sold = await Auction.create({
      title: "Sold fixture chronograph", description: "A previously settled synthetic auction.", category: "Collectibles",
      condition: "Used", startingBid: 1200, startingBidMinor: 120000, currentBid: 1500, currentBidMinor: 150000,
      startsAt: new Date(Date.now() - 7200000), endsAt: new Date(Date.now() - 3600000), status: "settled", outcome: "sold",
      currency: "INR", engineVersion: 1, revision: 2, bidCount: 1, commissionRateBps: 500, createdBy: seller._id, image: watch,
    });
    const lots = await Auction.create(Array.from({ length: 15 }, (_, index) => {
      const startsAt = new Date(Date.now() + (index >= 12 ? 1800000 : -3600000));
      const endsAt = new Date(startsAt.getTime() + (index + 2) * 3600000);
      return {
        title: index === 0 ? "Heritage chronograph" : index === 1 ? "Collector’s mechanical watch" : `Collector’s fixture lot ${index}`,
        description: "A synthetic listing for browser verification. Mechanical movement and a stainless steel case.",
        category: index % 3 === 0 ? "Jewelry & Watches" : index % 3 === 1 ? "Collectibles" : "Art & Antiques",
        condition: "Used", image: watch, createdBy: seller._id, engineVersion: 1, revision: 0, bidCount: 0,
        startsAt, endsAt, startTime: startsAt.toISOString(), endTime: endsAt.toISOString(),
        status: index >= 12 ? "scheduled" : "active", currency: "INR", commissionRateBps: 500,
        startingBid: 1250 + index * 50, startingBidMinor: 125000 + index * 5000, currentBidMinor: 0,
      };
    }));
    realtime = attachSockets(server, settings, logger);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    stopWorker = startWorker(createProcessor({ publisher: realtime.publish, frontendOrigin: origin, logger }), logger);
    const target = `http://127.0.0.1:${server.address().port}`;
    vite = await createVite({
      envDir: false, logLevel: "error",
      server: { host: "127.0.0.1", port, strictPort: true, proxy: {
        "/api": { target, changeOrigin: true },
        "/socket.io": { target, changeOrigin: true, ws: true },
      } },
    });
    await vite.listen();
    return { origin, password, mail, lot: lots[0].id, upcoming: lots.at(-1).id, sold: sold.id, stop,
      reconnect() { for (const socket of realtime.io.sockets.sockets.values()) socket.conn.close(); } };
  } catch (error) {
    await stop();
    throw error;
  }
}
