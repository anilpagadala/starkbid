import express from "express";
import {
  changeOwnPassword, deleteProfileImage, patchPayout, patchProfileImage, requestEmailChange, revokeOtherSessions, verifyEmailChange,
  fetchLeaderboard, getProfile, login, logout, patchProfile, register, requestRecovery, resetPassword,
} from "../controllers/userController.js";
import { isAuthenticated, isAuthorized } from "../middlewares/auth.js";
import { upload } from "../middlewares/uploads.js";
import { requests, validate } from "../validators/requests.js";

export default function userRouter(settings, { authLimiter, registrationLimiter, uploadLimiter, recoveryLimiter, emailChangeLimiter }) {
  const router = express.Router();
  router.post("/register", registrationLimiter, uploadLimiter, ...upload("profileImage", settings.uploads, { optional: true }),
    validate(requests.registration), register);
  router.post("/login", authLimiter, validate(requests.login), login);
  router.get("/me", isAuthenticated, getProfile);
  router.delete("/me/image", isAuthenticated, uploadLimiter, deleteProfileImage);
  router.patch("/me/image", isAuthenticated, uploadLimiter, ...upload("profileImage", settings.uploads), patchProfileImage);
  router.patch("/me", isAuthenticated, validate(requests.profile), patchProfile);
  router.post("/password/forgot", recoveryLimiter, validate(requests.forgot), requestRecovery);
  router.post("/password/reset", recoveryLimiter, validate(requests.reset), resetPassword);
  router.post("/password/change", authLimiter, isAuthenticated, validate(requests.passwordChange), changeOwnPassword);
  router.post("/sessions/revoke-others", authLimiter, isAuthenticated, validate(requests.revokeOthers), revokeOtherSessions);
  router.patch("/me/payout", authLimiter, isAuthenticated, isAuthorized("Auctioneer"), validate(requests.payout), patchPayout);
  router.post("/email/change", emailChangeLimiter, isAuthenticated, validate(requests.emailChange), requestEmailChange);
  router.post("/email/verify", emailChangeLimiter, isAuthenticated, validate(requests.emailConfirmation), verifyEmailChange);
  router.post("/logout", isAuthenticated, logout);
  router.get("/leaderboard", fetchLeaderboard);
  return router;
}
