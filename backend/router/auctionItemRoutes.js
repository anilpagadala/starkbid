import express from "express";
import {
  addNewAuctionItem, removeAuction, republishAuction, getAllItems, getAuctionDetails, getMyAuctionItems, requireOwner,
  getOwnedDetail, getSellerLots, getSellerOverview, getDiscovery, getPublicAuction, getBidHistory, getSnapshot, getPaymentInstructions,
} from "../controllers/auctionItemController.js";
import { isAuthenticated, isAuthorized } from "../middlewares/auth.js";
import { trackCommissionStatus } from "../middlewares/trackCommissionStatus.js";
import { upload } from "../middlewares/uploads.js";
import { requests, validate } from "../validators/requests.js";
import { requireEngine } from "../engine/auctions.js";

export default function auctionItemRouter(settings, uploadLimiter) {
  const router = express.Router();
  const seller = [isAuthenticated, isAuthorized("Auctioneer")];
  const id = validate(requests.id, "params");
  router.post("/create", ...seller, requireEngine, trackCommissionStatus, uploadLimiter, ...upload("image", settings.uploads),
    validate(requests.auction), addNewAuctionItem);
  router.get("/allitems", getAllItems);
  router.get("/discovery", validate(requests.discovery, "query"), getDiscovery);
  router.get("/public/:id", id, getPublicAuction);
  router.get("/public/:id/snapshot", id, getSnapshot);
  router.get("/managed/:id", isAuthenticated, isAuthorized("Auctioneer", "Super Admin"), id, getOwnedDetail);
  router.get("/auction/:id", isAuthenticated, id, getAuctionDetails);
  router.get("/auction/:id/bids", isAuthenticated, id, validate(requests.page, "query"), getBidHistory);
  router.get("/auction/:id/payment-instructions", isAuthenticated, isAuthorized("Bidder"), id, getPaymentInstructions);
  router.get("/mine", ...seller, validate(requests.ownedLots, "query"), getSellerLots);
  router.get("/seller-overview", ...seller, getSellerOverview);
  router.get("/myitems", ...seller, getMyAuctionItems);
  router.delete("/delete/:id", ...seller, id, requireOwner, requireEngine, validate(requests.cancellation), removeAuction);
  router.put("/item/republish/:id", ...seller, id, requireOwner, requireEngine, validate(requests.republish), republishAuction);
  return router;
}
