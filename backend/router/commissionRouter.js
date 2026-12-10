import express from "express";
import { getCommissionOverview, getSellerSettlements, getSellerProofs, proofOfCommission } from "../controllers/commissionController.js";
import { isAuthenticated, isAuthorized } from "../middlewares/auth.js";
import { upload } from "../middlewares/uploads.js";
import { requests, requireIdempotencyKey, validate } from "../validators/requests.js";
import { requireEngine } from "../engine/auctions.js";

export default function commissionRouter(settings, uploadLimiter) {
  const router = express.Router();
  router.post("/proof", isAuthenticated, isAuthorized("Auctioneer"), uploadLimiter,
    requireEngine, requireIdempotencyKey, ...upload("proof", settings.uploads), validate(requests.proof), proofOfCommission);
  router.get("/overview", isAuthenticated, isAuthorized("Auctioneer"), getCommissionOverview);
  router.get("/settlements", isAuthenticated, isAuthorized("Auctioneer"), validate(requests.page, "query"), getSellerSettlements);
  router.get("/history", isAuthenticated, isAuthorized("Auctioneer"),
    validate(requests.proofs, "query"), getSellerProofs);
  return router;
}
