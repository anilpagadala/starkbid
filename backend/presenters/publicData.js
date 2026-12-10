import { auctionStatus, auctionWindow } from "../utils/dates.js";

export function publicUser(user) {
  return {
    _id: user._id,
    userName: user.userName,
    profileImage: { url: user.profileImage?.url },
    auctionsWon: user.auctionsWon,
    moneySpent: user.moneySpent > 0 || user.moneySpentMinor === undefined ? user.moneySpent : user.moneySpentMinor / 100,
    ...(user.moneySpentMinor !== undefined && { moneySpentMinor: user.moneySpentMinor }),
  };
}

export function ownUser(user) {
  return {
    ...publicUser(user),
    email: user.email,
    address: user.address,
    phone: user.phone,
    role: user.role,
    createdAt: user.createdAt,
    ...(user.role === "Auctioneer" && {
      unpaidCommission: user.unpaidCommission > 0 || user.unpaidCommissionMinor === undefined
        ? user.unpaidCommission : user.unpaidCommissionMinor / 100,
    unpaidCommissionMinor: user.unpaidCommissionMinor,
      paymentMethods: {
        bankTransfer: {
          bankAccountNumber: user.paymentMethods?.bankTransfer?.bankAccountNumber,
          bankAccountName: user.paymentMethods?.bankTransfer?.bankAccountName,
          bankName: user.paymentMethods?.bankTransfer?.bankName,
        },
        easypaisa: {
          easypaisaAccountNumber: user.paymentMethods?.easypaisa?.easypaisaAccountNumber,
        },
        paypal: { paypalEmail: user.paymentMethods?.paypal?.paypalEmail },
      },
    }),
  };
}

export function bidSummary(bid) {
  return {
    userName: bid.userName,
    profileImage: bid.profileImage,
    amount: bid.amount,
  };
}

export function auctionView(auction, status = auctionStatus(auction)) {
  const { start, end } = auctionWindow(auction);
  return {
    _id: auction._id,
    title: auction.title,
    description: auction.description,
    category: auction.category,
    condition: auction.condition,
    startingBid: auction.startingBid,
    currentBid: auction.currentBid,
    startTime: auction.startTime,
    endTime: auction.endTime,
    startsAt: start?.toISOString() ?? null,
    endsAt: end?.toISOString() ?? null,
    status,
    ...(auction.engineVersion === 1 && {
      version: auction.revision, bidCount: auction.bidCount,
      previousRunId: auction.previousRunId, successorRunId: auction.successorRunId,
      minimumNextBidMinor: ["active", "scheduled"].includes(status)
        ? auction.bidCount ? auction.currentBidMinor + 1 : auction.startingBidMinor
        : null,
    }),
    ...(auction.outcome && { outcome: auction.outcome }),
    ...(auction.currency && { currency: auction.currency }),
    ...(Number.isSafeInteger(auction.startingBidMinor) && {
      startingBidMinor: auction.startingBidMinor,
      currentBidMinor: auction.currentBidMinor,
    }),
    createdAt: auction.createdAt,
    image: { url: auction.image?.url },
  };
}

export function proofView(proof, admin = false) {
  return {
    _id: proof._id,
    amount: proof.amount,
    ...(proof.currency && { currency: proof.currency }),
    ...(Number.isSafeInteger(proof.amountMinor) && { amountMinor: proof.amountMinor }),
    comment: proof.comment,
    status: proof.status,
    engineEligible: proof.engineVersion === 1,
    ...(proof.appliedAmountMinor !== undefined && { appliedAmountMinor: proof.appliedAmountMinor }),
    ...(proof.reviewReason && { reviewReason: proof.reviewReason }),
    uploadedAt: proof.uploadedAt,
    reviewedAt: proof.reviewedAt,
    settledAt: proof.settledAt,
    ...(admin && {
      userId: proof.userId,
      mediaAvailable: proof.proof?.deliveryType === "authenticated",
    }),
  };
}
