import express from "express";
import { isAuthenticated, isAuthorized } from "../middlewares/auth.js";
import { removeAuction } from "../controllers/auctionItemController.js";
import {
  fetchAllUsers, getAllPaymentProofs, getPaymentProofDetail, getPaymentProofMedia, monthlyRevenue, proofMaintenance, updatePaymentProof,
  getReconciliation, listAuctions, listProofs, overview,
} from "../controllers/superAdminController.js";
import { requests, validate } from "../validators/requests.js";
import { requireEngine } from "../engine/auctions.js";

const router = express.Router();
const id = validate(requests.id, "params");
router.use(isAuthenticated, isAuthorized("Super Admin"));
router.delete("/auctionitem/delete/:id", id, requireEngine, validate(requests.cancellation), removeAuction);
router.get("/overview", validate(requests.dateRange, "query"), overview);
router.get("/auctions", validate(requests.ownedLots, "query"), listAuctions);
router.get("/paymentproofs", validate(requests.proofs, "query"), listProofs);
router.get("/paymentproofs/getall", getAllPaymentProofs);
router.get("/paymentproof/:id", id, getPaymentProofDetail);
router.get("/paymentproof/:id/media", id, getPaymentProofMedia);
router.put("/paymentproof/status/update/:id", id, requireEngine, validate(requests.proofDecision), updatePaymentProof);
router.delete("/paymentproof/delete/:id", id, proofMaintenance);
router.get("/users/getall", validate(requests.analytics, "query"), fetchAllUsers);
router.get("/monthlyincome", validate(requests.analytics, "query"), monthlyRevenue);
router.get("/reconciliation/:id", id, getReconciliation);

export default router;
