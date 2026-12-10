import { catchAsyncErrors } from "../middlewares/catchAsyncErrors.js";
import { ok } from "../http/responses.js";
import { bidderOverview, listMyBids } from "../services/bids.js";
import { acceptBid } from "../engine/auctions.js";

export const placeBid = catchAsyncErrors(async (req, res) => {
  const result = await acceptBid(req.validatedId, req.user, req.body.amount, req.idempotencyKey);
  ok(res, { message: "Bid placed.", ...result }, result.replayed ? 200 : 201);
});

export const getMyBids = catchAsyncErrors(async (req, res) => {
  ok(res, await listMyBids(req.user._id, req.validatedQuery));
});

export const getBidderOverview = catchAsyncErrors(async (req, res) => {
  ok(res, { overview: await bidderOverview(req.user._id) });
});
