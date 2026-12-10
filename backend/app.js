import { randomUUID } from "node:crypto";
import express from "express";
import { z } from "zod";
import { catchAsyncErrors } from "./middlewares/catchAsyncErrors.js";
import { internationalPhone } from "./validators/phone.js";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import pino from "pino";
import { rateLimit } from "express-rate-limit";
import ErrorHandler, { errorMiddleware, notFound } from "./middlewares/error.js";
import userRouter from "./router/userRoutes.js";
import auctionItemRouter from "./router/auctionItemRoutes.js";
import bidRouter from "./router/bidRoutes.js";
import commissionRouter from "./router/commissionRouter.js";
import superAdminRouter from "./router/superAdminRoutes.js";

export function createLogger(level = "info") {
  return pino({
    level,
    redact: {
      paths: [
        "req.headers", "req.body", "res.headers", "password", "email", "phone", "address",
        "token", "authorization", "cookie", "paymentMethods", "proof", "mongoUri", "secret",
      ],
      remove: true,
    },
  });
}

function limiter(max, windowMs) {
  return rateLimit({
    limit: max,
    windowMs,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (req, res, next) => next(new ErrorHandler("Too many requests. Try again later.", 429)),
  });
}

const localContact = z.strictObject({
  name: z.string().trim().min(2).max(100),
  email: z.email().max(254),
  phone: z.literal("").or(internationalPhone),
  subject: z.enum(["General inquiry", "Auction support", "Account support", "Commission question"]),
  message: z.string().trim().min(10).max(2000),
});

export function createApp({ settings, media, mailer, isReady = () => false, engineReady = () => false, logger = createLogger() }) {
  const app = express();
  app.locals.settings = settings;
  app.locals.media = media;
  app.locals.mailer = mailer;
  app.locals.logger = logger;
  app.locals.engineReady = engineReady;
  app.set("trust proxy", settings.trustProxyHops);
  app.disable("x-powered-by");

  app.use((req, res, next) => {
    req.id = randomUUID();
    res.set("X-Request-Id", req.id);
    next();
  });
  app.use(helmet({
    strictTransportSecurity: settings.cookie.secure ? undefined : false,
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"] },
    },
  }));
  const allowed = new Set(settings.origins);
  app.use(cors({
    origin: (origin, callback) => callback(null, allowed.has(origin) ? origin : false),
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "X-StarkBid-CSRF", "Idempotency-Key"],
    credentials: true,
  }));

  app.get("/healthz", (req, res) => res.json({ status: "ok" }));
  app.get("/readyz", (req, res) => {
    const ready = isReady();
    return res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable" });
  });

  app.use("/api/v1", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    if (!allowed.has(req.get("Origin")) || req.get("X-StarkBid-CSRF") !== "1") {
      return next(new ErrorHandler("Request origin could not be verified.", 403, "CSRF_REJECTED"));
    }
    next();
  });
  app.use(express.json({ limit: "32kb" }));
  app.use(cookieParser());
  if (settings.localMedia && settings.environment === "development") {
    app.get("/api/v1/dev/media/:category/:file", catchAsyncErrors(async (req, res) => {
      const image = await media.readPublic(req.params.category, req.params.file);
      res.type(image.type).send(image.data);
    }));
  }
  if (settings.localMail && settings.environment === "development") {
    app.post("/api/v1/dev/contact", limiter(10, 15 * 60 * 1000), catchAsyncErrors(async (req, res) => {
      const result = localContact.safeParse(req.body);
      if (!result.success) throw new ErrorHandler("Invalid contact message.", 422);
      const { name, email, phone, subject, message } = result.data;
      await mailer.send({ to: "contact@starkbid.test", replyTo: email, subject, text: `${name}
${email}
${phone}

${message}` });
      res.status(202).json({ success: true });
    }));
  }
  const authLimiter = limiter(30, 15 * 60 * 1000);
  const registrationLimiter = limiter(10, 60 * 60 * 1000);
  const uploadLimiter = limiter(30, 60 * 60 * 1000);
  app.use("/api/v1/user", userRouter(settings, {
    authLimiter, registrationLimiter, uploadLimiter, recoveryLimiter: limiter(10, 15 * 60 * 1000),
    emailChangeLimiter: limiter(10, 15 * 60 * 1000),
  }));
  app.use("/api/v1/auctionitem", auctionItemRouter(settings, uploadLimiter));
  app.use("/api/v1/bid", bidRouter(limiter(80, 60 * 1000)));
  app.use("/api/v1/commission", commissionRouter(settings, uploadLimiter));
  app.use("/api/v1/superadmin", superAdminRouter);
  app.use(notFound);
  app.use(errorMiddleware);
  return app;
}
