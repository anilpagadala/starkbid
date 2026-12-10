import { createHash, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { Session } from "../models/sessionSchema.js";

const algorithm = "HS256";
const hash = (id) => createHash("sha256").update(id).digest("hex");
export const cookieName = "token";

export async function createSession(user, settings) {
  const jti = randomBytes(32).toString("hex");
  const seconds = settings.cookieSeconds;
  const token = jwt.sign({ cv: user.credentialVersion ?? 0 }, settings.jwt.secret, {
    algorithm,
    issuer: settings.jwt.issuer,
    audience: settings.jwt.audience,
    subject: String(user._id),
    jwtid: jti,
    expiresIn: seconds,
  });
  await Session.create({
    _id: hash(jti),
    userId: user._id,
    expiresAt: new Date(Date.now() + seconds * 1000),
  });
  return token;
}

export function verifySession(token, settings) {
  return jwt.verify(token, settings.jwt.secret, {
    algorithms: [algorithm],
    issuer: settings.jwt.issuer,
    audience: settings.jwt.audience,
    maxAge: settings.jwt.seconds,
  });
}

export async function activeSession(payload) {
  return Session.exists({
    _id: hash(payload.jti),
    userId: payload.sub,
    expiresAt: { $gt: new Date() },
  });
}

export async function revokeSession(id) {
  await Session.deleteOne({ _id: hash(id) });
}
