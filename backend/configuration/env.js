import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import { z } from "zod";

const duration = /^([1-9]\d{0,6})(s|m|h|d)$/;
const units = { s: 1, m: 60, h: 3600, d: 86400 };
const positive = (max) => z.coerce.number().int().min(1).max(max);
const origin = z.string().transform((input, ctx) => {
  try {
    const url = new URL(input);
    if (!["http:", "https:"].includes(url.protocol) || ![url.origin, `${url.origin}/`].includes(input)) {
      throw new Error();
    }
    return url.origin;
  } catch {
    ctx.addIssue({ code: "custom", message: "Expected an exact HTTP origin" });
    return z.NEVER;
  }
});
const databaseFields = {
  MONGO_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\//),
  MONGO_DB_NAME: z.string().regex(/^[A-Za-z0-9_-]{1,63}$/).default("MERN_AUCTION_PLATFORM"),
};
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: positive(65535).default(5000),
  ...databaseFields,
  FRONTEND_URL: origin,
  API_ORIGIN: origin.optional(),
  JWT_SECRET_KEY: z.string().min(32),
  JWT_ISSUER: z.string().trim().min(1).max(200).default("starkbid-api"),
  JWT_AUDIENCE: z.string().trim().min(1).max(200).default("starkbid-web"),
  JWT_EXPIRE: z.string().regex(duration).default("8h"),
  COOKIE_EXPIRE: z.coerce.number().min(60 / 86400).max(7).optional(),
  COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  MEDIA_MODE: z.enum(["cloudinary", "local-storage"]).default("cloudinary"),
  MAIL_MODE: z.enum(["smtp", "local-outbox"]).default("smtp"),
  LOCAL_UPLOAD_DIR: z.string().trim().min(1).optional(),
  UPLOAD_MAX_BYTES: positive(10 * 1024 * 1024).default(5 * 1024 * 1024),
  UPLOAD_MAX_PIXELS: positive(25_000_000).default(16_000_000),
  CLOUDINARY_CLOUD_NAME: z.string().trim().optional(),
  CLOUDINARY_API_KEY: z.string().trim().optional(),
  CLOUDINARY_API_SECRET: z.string().trim().optional(),
  MARKET_CURRENCY: z.enum(["INR"]).default("INR"),
  COMMISSION_RATE_BPS: z.coerce.number().int().min(0).max(10000).default(500),
  ENGINE_ENABLED: z.enum(["true", "false"]).default("false"),
  WORKER_ENABLED: z.enum(["true", "false"]).default("false"),
  NOTIFICATION_EMAIL_ENABLED: z.enum(["true", "false"]).default("false"),
  RECOVERY_ENABLED: z.enum(["true", "false"]).default("false"),
  RECOVERY_URL: z.url().optional(),
  RECOVERY_TOKEN_MINUTES: positive(60).default(15),
});

const smtpSchema = z.object({
  SMTP_HOST: z.string().trim().min(1),
  SMTP_PORT: positive(65535),
  SMTP_MAIL: z.email(),
  SMTP_PASSWORD: z.string().min(1),
});
const databaseSchema = z.object(databaseFields);

export function parseDatabaseConfig(environment) {
  const result = databaseSchema.safeParse(environment);
  if (!result.success) throw new Error("MONGO_URI or MONGO_DB_NAME is missing or invalid.");
  return { mongoUri: result.data.MONGO_URI, mongoDbName: result.data.MONGO_DB_NAME };
}

export function parseConfig(environment) {
  const result = schema.safeParse(environment);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map(({ path }) => path.join(".")))];
    throw new Error(`Invalid configuration keys: ${keys.join(", ")}`);
  }
  const env = result.data;
  const [, amount, unit] = duration.exec(env.JWT_EXPIRE);
  const jwtSeconds = Number(amount) * units[unit];
  if (jwtSeconds < 60 || jwtSeconds > 7 * 86400) {
    throw new Error("JWT_EXPIRE must be between 60 seconds and 7 days.");
  }
  const secure = env.NODE_ENV === "production";
  const localMedia = env.MEDIA_MODE === "local-storage";
  const localMail = env.MAIL_MODE === "local-outbox";
  const localHost = new Set(["localhost", "127.0.0.1", "[::1]"]);
  const origins = [...new Set([env.FRONTEND_URL, env.API_ORIGIN].filter(Boolean))];
  let containerDatabase = false;
  if (localMedia || localMail) {
    if (env.NODE_ENV !== "development" || origins.some((value) => !localHost.has(new URL(value).hostname))) {
      throw new Error("Local media and mail adapters require development mode and loopback web origins.");
    }
    const mongo = URL.parse(env.MONGO_URI);
    containerDatabase = mongo?.hostname === "mongo";
    if (mongo?.protocol !== "mongodb:" || (!localHost.has(mongo.hostname) && !containerDatabase)) {
      throw new Error("Local media and mail adapters require a local MongoDB target.");
    }
  }
  if (!localMedia && ![env.CLOUDINARY_CLOUD_NAME, env.CLOUDINARY_API_KEY, env.CLOUDINARY_API_SECRET].every(Boolean)) {
    throw new Error("Cloudinary mode requires the cloud name, API key, and API secret.");
  }
  if (secure && origins.some((value) => !value.startsWith("https://"))) {
    throw new Error("Production origins must use HTTPS.");
  }
  if (env.COOKIE_SAME_SITE === "none" && !secure) {
    throw new Error("COOKIE_SAME_SITE=none requires secure production cookies.");
  }
  let recovery;
  let notificationSmtp;
  if (!localMail && (env.RECOVERY_ENABLED === "true" || env.NOTIFICATION_EMAIL_ENABLED === "true")) {
    const parsed = smtpSchema.safeParse(environment);
    if (!parsed.success) {
      throw new Error("Enabled email features require complete SMTP settings.");
    }
    const mail = parsed.data;
    notificationSmtp = { host: mail.SMTP_HOST, port: mail.SMTP_PORT, from: mail.SMTP_MAIL, user: mail.SMTP_MAIL, password: mail.SMTP_PASSWORD };
  }
  if (env.RECOVERY_ENABLED === "true") {
    if (!env.RECOVERY_URL) throw new Error("Password recovery requires RECOVERY_URL.");
    const url = new URL(env.RECOVERY_URL);
    if (url.origin !== env.FRONTEND_URL || url.username || url.password || url.search || url.hash) {
      throw new Error("RECOVERY_URL must be a clean path on FRONTEND_URL.");
    }
    recovery = {
      url: url.href, minutes: env.RECOVERY_TOKEN_MINUTES,
      smtp: notificationSmtp,
    };
  }
  return {
    environment: env.NODE_ENV,
    port: env.PORT,
    mongoUri: env.MONGO_URI,
    mongoDbName: env.MONGO_DB_NAME,
    origins,
    trustProxyHops: env.TRUST_PROXY_HOPS,
    marketCurrency: env.MARKET_CURRENCY,
    commissionRateBps: env.COMMISSION_RATE_BPS,
    engineEnabled: env.ENGINE_ENABLED === "true",
    workerEnabled: env.WORKER_ENABLED === "true",
    notificationSmtp: env.NOTIFICATION_EMAIL_ENABLED === "true" ? notificationSmtp : undefined,
    recovery,
    jwt: {
      secret: env.JWT_SECRET_KEY,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      seconds: jwtSeconds,
    },
    cookie: {
      httpOnly: true,
      secure,
      sameSite: env.COOKIE_SAME_SITE,
      path: "/",
    },
    cookieSeconds: Math.min(jwtSeconds, Math.floor((env.COOKIE_EXPIRE ?? 7) * 86400)),
    uploads: { bytes: env.UPLOAD_MAX_BYTES, pixels: env.UPLOAD_MAX_PIXELS },
    localMedia,
    localMail,
    localUploadDir: env.LOCAL_UPLOAD_DIR ?? fileURLToPath(new URL("../uploads/", import.meta.url)),
    listenHost: (localMedia || localMail) && !containerDatabase ? "127.0.0.1" : undefined,
    notificationsEnabled: env.NOTIFICATION_EMAIL_ENABLED === "true",
    cloudinary: {
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
    },
  };
}

export function loadEnvironment() {
  loadDotenv({
    path: [
      fileURLToPath(new URL("../.env", import.meta.url)),
      fileURLToPath(new URL("../../.env", import.meta.url)),
      fileURLToPath(new URL("../config/.env", import.meta.url)),
      fileURLToPath(new URL("../config/config.env", import.meta.url)),
    ],
  });
}
