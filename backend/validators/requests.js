import { z } from "zod";
import { internationalPhone } from "./phone.js";
import ErrorHandler from "../middlewares/error.js";
import { auctionDate } from "../utils/dates.js";
import { toMinorUnits } from "../utils/money.js";

const required = (max, min = 1) => z.string().trim().min(min).max(max);
const email = z.string().trim().max(254).pipe(z.email()).transform((value) => value.toLowerCase());
export const newPassword = z.string().min(8).max(72)
  .refine((value) => Buffer.byteLength(value) <= 72, "Password must fit in 72 UTF-8 bytes.");
const loginPassword = z.string().min(1).max(72)
  .refine((value) => Buffer.byteLength(value) <= 72, "Password must fit in 72 UTF-8 bytes.");
const date = required(128).transform((value, ctx) => {
  const parsed = auctionDate(value);
  if (parsed) return parsed;
  ctx.addIssue({ code: "custom", message: "Date must include an explicit UTC offset." });
  return z.NEVER;
});
const money = z.union([z.number(), z.string().max(20)]).transform((value, ctx) => {
  const minor = toMinorUnits(value);
  if (minor !== null && minor > 0) return minor;
  ctx.addIssue({ code: "custom", message: "Expected a positive amount with up to two decimal places." });
  return z.NEVER;
});
const page = {
  page: z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.number().int().min(1).max(100)).default(1),
  limit: z.string().regex(/^\d{1,2}$/).transform(Number).pipe(z.number().int().min(1).max(50)).default(20),
};

const account = {
  userName: required(40, 3),
  email,
  password: newPassword,
  phone: internationalPhone,
  address: required(500),
};
const optionalText = (max) => z.string().trim().max(max).optional();
const payout = {
  bankAccountNumber: z.string().regex(/^\d{1,64}$/),
  bankAccountName: required(120),
  bankName: required(100),
  easypaisaAccountNumber: z.string().regex(/^\d{1,15}$/),
  paypalEmail: email,
};
const token = z.string().regex(/^[a-f0-9]{64}$/);
const windowDay = z.iso.date().transform((value) => new Date(value + "T00:00:00Z"));
const registration = z.discriminatedUnion("role", [
  z.strictObject({
    ...account,
    role: z.literal("Bidder"),
    bankAccountNumber: optionalText(64),
    bankAccountName: optionalText(120),
    bankName: optionalText(100),
    easypaisaAccountNumber: optionalText(32),
    paypalEmail: optionalText(254),
  }),
  z.strictObject({
    ...account,
    role: z.literal("Auctioneer"),
    ...payout,
  }),
]);

export const requests = {
  registration,
  login: z.strictObject({ email, password: loginPassword }),
  id: z.strictObject({ id: z.string().regex(/^[a-f0-9]{24}$/i) }),
  auction: z.strictObject({
    title: required(150),
    description: required(5000),
    category: required(100),
    condition: z.enum(["New", "Used"]),
    startingBid: money,
    startTime: date,
    endTime: date,
  }),
  bid: z.strictObject({ amount: money }),
  cancellation: z.strictObject({ reason: required(500).optional() }).default({}),
  republish: z.strictObject({ startTime: date, endTime: date }),
  proofDecision: z.strictObject({ status: z.enum(["Approved", "Rejected"]), amount: money.optional(), reason: required(500).optional() }),
  proof: z.strictObject({ amount: money, comment: z.string().trim().max(2000).default("") }),
  proofs: z.strictObject({ ...page, status: z.enum(["Pending", "Approved", "Rejected", "Settled"]).optional() }),
  ownedLots: z.strictObject({
    ...page, q: required(80).optional(),
    status: z.enum(["active", "scheduled", "completed", "cancelled", "sold", "unsold"]).optional(),
  }),
  dateRange: z.strictObject({ from: windowDay, to: windowDay }).refine(({ from, to }) =>
    to >= from && to.getTime() - from.getTime() <= 366 * 5 * 86400000, "Choose a date range of up to five years."),

  adminUser: z.strictObject(account),
  profile: z.strictObject({ userName: account.userName, phone: account.phone, address: account.address })
    .partial().refine((input) => Object.keys(input).length > 0),
  passwordChange: z.strictObject({ currentPassword: loginPassword, password: newPassword })
    .refine(({ currentPassword, password }) => currentPassword !== password, "Choose a different password."),
  emailChange: z.strictObject({ currentPassword: loginPassword, email }),
  emailConfirmation: z.strictObject({ token }),
  payout: z.strictObject({ currentPassword: loginPassword, ...payout }),
  revokeOthers: z.strictObject({ currentPassword: loginPassword }),
  forgot: z.strictObject({ email }),
  reset: z.strictObject({ token: z.string().regex(/^[a-f0-9]{64}$/), password: newPassword }),
  page: z.strictObject(page),
  discovery: z.strictObject({
    ...page,
    q: required(80).optional(),
    category: required(100).optional(),
    status: z.enum(["active", "scheduled", "ended", "settled", "cancelled"]).optional(),
    sort: z.enum(["recent", "ending", "price-asc", "price-desc"]).default("recent"),
    minPrice: money.optional(),
    maxPrice: money.optional(),
  }).refine(({ minPrice, maxPrice }) => minPrice === undefined || maxPrice === undefined || minPrice <= maxPrice),
  myBids: z.strictObject({
    ...page, q: required(80).optional(), status: z.enum(["active", "leading", "outbid", "won", "lost"]).optional(),
  }),
  analytics: z.strictObject({
    year: z.string().regex(/^\d{4}$/).transform(Number)
      .pipe(z.number().int().min(2000).max(2100)).optional(),
  }),
};

export function requireIdempotencyKey(req, res, next) {
  const key = req.get("Idempotency-Key");
  if (!key || !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) {
    return next(new ErrorHandler("A valid Idempotency-Key header is required.", 422, "IDEMPOTENCY_KEY_REQUIRED"));
  }
  req.idempotencyKey = key;
  next();
}

export function validate(schema, field = "body") {
  return (req, res, next) => {
    const result = schema.safeParse(req[field]);
    if (!result.success) {
      return next(new ErrorHandler(
        field === "params" ? "Invalid resource identifier." : "One or more fields are invalid.",
        422,
        "INVALID_INPUT",
        result.error.issues.map(({ path, code }) => ({ field: path.join("."), code }))
      ));
    }
    if (field === "params") req.validatedId = result.data.id;
    else if (field === "query") req.validatedQuery = result.data;
    else req.body = result.data;
    next();
  };
}
