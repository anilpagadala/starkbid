import { Server } from "socket.io";
import { Auction } from "../models/auctionSchema.js";
import { resolvePrincipal } from "../middlewares/auth.js";
import { cookieName } from "../services/sessions.js";

const lotRoom = (id) => `auction:${id}`;
const viewerRoom = (id) => `account:${id}`;
const idPattern = /^[a-f0-9]{24}$/i;

function sessionToken(cookie = "") {
  if (typeof cookie !== "string") return null;
  const values = cookie.split(";").map((part) => part.trim()).filter((part) => part.startsWith(`${cookieName}=`));
  if (values.length !== 1) return null;
  const token = values[0].slice(cookieName.length + 1);
  return /^[A-Za-z0-9_.-]{30,2048}$/.test(token) ? token : null;
}

function publicEvent(record) {
  const { auctionId, bidEventId, revision, status, outcome, amountMinor, bidCount, eventAt } = record.payload;
  return {
    schema: 1, eventId: record.eventId, type: record.type, auctionId: String(auctionId),
    version: revision, status, outcome, currentBidMinor: amountMinor, bidCount, currency: "INR",
    serverTime: new Date(), occurredAt: eventAt, bidId: bidEventId && String(bidEventId),
  };
}

export function attachSockets(server, settings, logger) {
  const origins = new Set(settings.origins);
  const io = new Server(server, {
    transports: ["websocket"], serveClient: false, maxHttpBufferSize: 4096,
    cors: { origin: settings.origins, credentials: true },
    allowRequest: (request, done) => done(null, origins.has(request.headers.origin) && io.engine.clientsCount < 1000),
  });
  io.use(async (socket, next) => {
    try {
      const principal = await resolvePrincipal(sessionToken(socket.request.headers.cookie), settings);
      if (principal) socket.data.userId = String(principal.user._id);
      next();
    } catch {
      next(new Error("Session verification unavailable."));
    }
  });
  io.on("connection", (socket) => {
    if (socket.data.userId) void socket.join(viewerRoom(socket.data.userId));
    let windowStart = Date.now();
    let count = 0;
    socket.on("auction:subscribe", async (id, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      if (Date.now() - windowStart >= 60000) {
        count = 0;
        windowStart = Date.now();
      }
      if (++count > 30) return acknowledge({ ok: false, code: "RATE_LIMITED" });
      if (typeof id !== "string" || !idPattern.test(id)) return acknowledge({ ok: false, code: "INVALID_AUCTION" });
      if (socket.rooms.size > (socket.data.userId ? 9 : 8)) return acknowledge({ ok: false, code: "ROOM_LIMIT" });
      try {
        if (!await Auction.exists({ _id: id, engineVersion: 1 })) return acknowledge({ ok: false, code: "AUCTION_UNAVAILABLE" });
        if (!socket.connected) return;
        await socket.join(lotRoom(id.toLowerCase()));
        acknowledge({ ok: true });
      } catch {
        logger.warn({ event: "socket_subscription_failed" });
        acknowledge({ ok: false, code: "UNAVAILABLE" });
      }
    });
    socket.on("auction:unsubscribe", (id) => {
      if (typeof id === "string" && idPattern.test(id)) void socket.leave(lotRoom(id.toLowerCase()));
    });
  });
  return {
    io,
    async publish(record) {
      if (record.type === "notification.requested") {
        const { recipientId, notification, auctionId, proofId } = record.payload;
        const room = viewerRoom(recipientId);
        for (const id of io.sockets.adapter.rooms.get(room) ?? []) {
          const socket = io.sockets.sockets.get(id);
          if (!socket) continue;
          const principal = await resolvePrincipal(sessionToken(socket.request.headers.cookie), settings);
          if (String(principal?.user._id) !== String(recipientId)) {
            await socket.leave(room);
            continue;
          }
          socket.emit("account:update", {
            schema: 1, eventId: record.eventId.replace(/:[^:]+$/, ""), type: notification,
            auctionId: auctionId && String(auctionId), proofId: proofId && String(proofId), serverTime: new Date(),
          });
        }
      } else if (["bid.accepted", "auction.status", "auction.closed"].includes(record.type)) {
        io.to(lotRoom(record.payload.auctionId)).emit("auction:update", publicEvent(record));
      }
    },
  };
}
