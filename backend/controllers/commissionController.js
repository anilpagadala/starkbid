import { catchAsyncErrors } from "../middlewares/catchAsyncErrors.js";
import { saveWithMedia } from "../integrations/media.js";
import { sellerCommission, sellerProofs, sellerSettlements } from "../services/commissions.js";
import { checkProofBalance, priorSubmission, proofDigest, recordProof } from "../engine/commissions.js";
import { proofView } from "../presenters/publicData.js";
import { PaymentProof } from "../models/commissionProofSchema.js";
import { ok } from "../http/responses.js";

export const proofOfCommission = catchAsyncErrors(async (req, res) => {
  const digest = proofDigest(req.body, req.imageBuffer);
  const previous = await priorSubmission(req.user._id, req.idempotencyKey, digest);
  if (previous) return ok(res, { message: "Proof already submitted.", commissionProof: proofView(previous) });
  if (!checkProofBalance(req.user, req.body.amount)) {
    return ok(res, { message: "You don't have any unpaid commissions." });
  }
  const result = await saveWithMedia(req, "MERN_AUCTION_PAYMENT_PROOFS", async (image) => {
    const result = await recordProof(req.user._id, req.body, image, req.idempotencyKey, digest);
    if (result.replayed) {
      try {
        await req.app.locals.media.remove(image.public_id, true);
      } catch {
        req.app.locals.logger.warn({ requestId: req.id, event: "media_cleanup_failed" });
      }
    }
    return result;
  }, true, (publicId) => PaymentProof.exists({ "proof.public_id": publicId })
  );
  return ok(res, {
    message: result.proof.engineEligible ? "Proof submitted for review." : "Proof retained for legacy reconciliation.",
    commissionProof: result.proof,
  }, result.replayed ? 200 : 201);
});

export const getSellerProofs = catchAsyncErrors(async (req, res) => {
  ok(res, await sellerProofs(req.user._id, req.validatedQuery));
});

export const getCommissionOverview = catchAsyncErrors(async (req, res) => {
  ok(res, { overview: await sellerCommission(req.user) });
});
export const getSellerSettlements = catchAsyncErrors(async (req, res) => {
  ok(res, await sellerSettlements(req.user._id, req.validatedQuery));
});
