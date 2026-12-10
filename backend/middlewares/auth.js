import { User } from "../models/userSchema.js";
import { activeSession, cookieName, verifySession } from "../services/sessions.js";
import ErrorHandler from "./error.js";
import { catchAsyncErrors } from "./catchAsyncErrors.js";

const denied = () => new ErrorHandler("Sign in to continue.", 401);
const roles = new Set(["Bidder", "Auctioneer", "Super Admin"]);

export async function resolvePrincipal(token, settings) {
  if (typeof token !== "string") return null;
  let claims;
  try {
    claims = verifySession(token, settings);
  } catch {
    return null;
  }
  if (typeof claims.sub !== "string" || !/^[a-f0-9]{24}$/i.test(claims.sub)
    || typeof claims.jti !== "string" || !/^[a-f0-9]{64}$/.test(claims.jti)
    || !await activeSession(claims)) return null;
  const user = await User.findById(claims.sub);
  if (!user || !roles.has(user.role) || (claims.cv ?? 0) !== (user.credentialVersion ?? 0)) {
    return null;
  }
  return { user, sessionId: claims.jti, expiresAt: new Date(claims.exp * 1000) };
}

export const isAuthenticated = catchAsyncErrors(async (req, res, next) => {
  const principal = await resolvePrincipal(req.cookies[cookieName], req.app.locals.settings);
  if (!principal) return next(denied());
  req.user = principal.user;
  req.sessionId = principal.sessionId;
  req.sessionExpiresAt = principal.expiresAt;
  next();
});

export const isAuthorized = (...allowed) => (req, res, next) => {
  if (!req.user) return next(denied());
  if (!allowed.includes(req.user.role)) {
    return next(new ErrorHandler("You do not have access to this action.", 403));
  }
  next();
};
