import { catchAsyncErrors } from "../middlewares/catchAsyncErrors.js";
import ErrorHandler from "../middlewares/error.js";
import { saveWithMedia } from "../integrations/media.js";
import { assertOwner, discoverAuctions, getAuction, getManagedAuction, listAuctions, listManagedAuctions, sellerOverview } from "../services/auctions.js";
import { bidHistory } from "../services/bids.js";
import { ok } from "../http/responses.js";
import { Auction } from "../models/auctionSchema.js";
import { User } from "../models/userSchema.js";
import { auctionStatus } from "../utils/dates.js";
import { cancelRun, createRun, liveSnapshot, republishRun } from "../engine/auctions.js";

export const addNewAuctionItem = catchAsyncErrors(async (req, res) => {
  const owner = req.user._id;
  const auctionItem = await saveWithMedia(req, "MERN_AUCTION_PLATFORM_AUCTIONS", (image) =>
    createRun(owner, req.body, image, req.app.locals.settings.commissionRateBps), false,
  (publicId) => Auction.exists({ "image.public_id": publicId }));
  ok(res, { message: "Auction created.", auctionItem }, 201);
});
export const getAllItems = catchAsyncErrors(async (req, res) => ok(res, { items: await listAuctions() }));
export const getAuctionDetails = catchAsyncErrors(async (req, res) => ok(res, await getAuction(req.validatedId, req.user._id)));
export const getPublicAuction = catchAsyncErrors(async (req, res) => ok(res, await getAuction(req.validatedId)));
export const getMyAuctionItems = catchAsyncErrors(async (req, res) => ok(res, { items: await listAuctions(req.user._id) }));
export const getDiscovery = catchAsyncErrors(async (req, res) => ok(res, await discoverAuctions(req.validatedQuery)));
export const getBidHistory = catchAsyncErrors(async (req, res) => ok(res, await bidHistory(req.validatedId, req.validatedQuery)));

export const requireOwner = catchAsyncErrors(async (req, res, next) => {
  await assertOwner(req.validatedId, req.user._id);
  next();
});

export const removeAuction = catchAsyncErrors(async (req, res) => {
  const auctionItem = await cancelRun(req.validatedId, req.user, req.body?.reason);
  ok(res, { message: "Auction cancelled. Its history was preserved.", auctionItem });
});
export const republishAuction = catchAsyncErrors(async (req, res) => {
  const auctionItem = await republishRun(req.validatedId, req.user._id, req.body, req.app.locals.settings.commissionRateBps);
  ok(res, { message: "Auction republished as a new run.", auctionItem }, 201);
});
export const getSnapshot = catchAsyncErrors(async (req, res, next) => {
  const auction = await Auction.findById(req.validatedId).select("startsAt endsAt startTime endTime status outcome currency startingBidMinor currentBidMinor bidCount revision engineVersion").lean();
  if (!auction || auction.engineVersion !== 1) return next(new ErrorHandler("Live auction snapshot unavailable.", 404));
  ok(res, { auction: { ...liveSnapshot(auction), status: auctionStatus(auction),
    startsAt: auction.startsAt, endsAt: auction.endsAt } });
});
export const getPaymentInstructions = catchAsyncErrors(async (req, res, next) => {
  const auction = await Auction.findOne({ _id: req.validatedId, engineVersion: 1, outcome: "sold", highestBidder: req.user._id })
    .select("createdBy currentBidMinor currency").lean();
  if (!auction) return next(new ErrorHandler("Payment instructions are unavailable for this account.", 404));
  const seller = await User.findById(auction.createdBy).select("userName email +paymentMethods").lean();
  if (!seller) return next(new ErrorHandler("Seller payment information is unavailable.", 404));
  const { bankTransfer, easypaisa, paypal } = seller.paymentMethods ?? {};
  ok(res, { payment: { amountMinor: auction.currentBidMinor, currency: auction.currency,
    sellerName: seller.userName, sellerEmail: seller.email,
    bankTransfer: bankTransfer && { bankAccountName: bankTransfer.bankAccountName,
      bankName: bankTransfer.bankName, bankAccountNumber: bankTransfer.bankAccountNumber },
    easypaisa: easypaisa && { easypaisaAccountNumber: easypaisa.easypaisaAccountNumber },
    paypal: paypal && { paypalEmail: paypal.paypalEmail },
  } });
});

export const getSellerLots = catchAsyncErrors(async (req, res) => {
  ok(res, await listManagedAuctions(req.user._id, req.validatedQuery));
});
export const getSellerOverview = catchAsyncErrors(async (req, res) => {
  ok(res, { overview: await sellerOverview(req.user._id) });
});

export const getOwnedDetail = catchAsyncErrors(async (req, res) => {
  ok(res, { auctionItem: await getManagedAuction(req.validatedId, req.user) });
});
