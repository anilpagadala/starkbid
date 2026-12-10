import { catchAsyncErrors } from "../middlewares/catchAsyncErrors.js";
import ErrorHandler from "../middlewares/error.js";
import { adminProof, adminProofs, getPrivateProofAsset, listAdminProofs, reconcileSeller } from "../services/commissions.js";
import { adminDashboard, registrationsByMonth, revenueByMonth } from "../services/analytics.js";
import { listManagedAuctions } from "../services/auctions.js";
import { ok } from "../http/responses.js";
import { reviewProof } from "../engine/commissions.js";

export const getAllPaymentProofs = catchAsyncErrors(async (req, res) => {
  ok(res, { paymentProofs: await adminProofs() });
});
export const getPaymentProofDetail = catchAsyncErrors(async (req, res) => {
  ok(res, { paymentProofDetail: await adminProof(req.validatedId) });
});
export const getPaymentProofMedia = catchAsyncErrors(async (req, res) => {
  const { publicId, format } = await getPrivateProofAsset(req.validatedId);
  const { media, settings } = req.app.locals;
  if (settings.localMedia) {
    if (req.query.content !== "local") {
      return res.redirect(302, `/api/v1/superadmin/paymentproof/${req.validatedId}/media?content=local`);
    }
    const image = await media.readPrivate(publicId);
    return res.type(image.type).send(image.data);
  }
  return res.redirect(302, media.proofLink(publicId, format));
});
export function proofMaintenance(req, res, next) {
  next(new ErrorHandler("Payment proofs are retained and cannot be deleted.", 503, "MAINTENANCE"));
}
export const updatePaymentProof = catchAsyncErrors(async (req, res) => {
  const proof = await reviewProof(req.validatedId, req.user._id, req.body);
  ok(res, { message: "Proof review recorded.", proof });
});
export const fetchAllUsers = catchAsyncErrors(async (req, res) => {
  ok(res, await registrationsByMonth(req.validatedQuery.year));
});
export const monthlyRevenue = catchAsyncErrors(async (req, res) => {
  ok(res, await revenueByMonth(req.validatedQuery.year));
});
export const getReconciliation = catchAsyncErrors(async (req, res) => {
  ok(res, { reconciliation: await reconcileSeller(req.validatedId) });
});

export const overview = catchAsyncErrors(async (req, res) => {
  ok(res, { overview: await adminDashboard(req.validatedQuery) });
});
export const listAuctions = catchAsyncErrors(async (req, res) => {
  ok(res, await listManagedAuctions(null, req.validatedQuery));
});
export const listProofs = catchAsyncErrors(async (req, res) => {
  ok(res, await listAdminProofs(req.validatedQuery));
});
