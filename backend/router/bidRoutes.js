import express from "express";
import { getBidderOverview, getMyBids, placeBid } from "../controllers/bidController.js";
import { isAuthenticated, isAuthorized } from "../middlewares/auth.js";
import { requests, validate, requireIdempotencyKey } from "../validators/requests.js";
import { requireEngine } from "../engine/auctions.js";

export default function bidRouter(bidLimiter) {
  const router = express.Router();
  router.post("/place/:id", bidLimiter, isAuthenticated, isAuthorized("Bidder"),
    validate(requests.id, "params"), validate(requests.bid), requireIdempotencyKey, requireEngine, placeBid);
  router.get("/overview", isAuthenticated, isAuthorized("Bidder"), getBidderOverview);
  router.get("/mine", isAuthenticated, isAuthorized("Bidder"), validate(requests.myBids, "query"), getMyBids);
  return router;
}
