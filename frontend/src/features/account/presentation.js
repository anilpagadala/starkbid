export const auctionStatuses = { active: "Active", scheduled: "Upcoming", completed: "Completed", cancelled: "Cancelled", sold: "Sold", unsold: "Unsold" };
export const proofStatuses = { Pending: "Pending", Approved: "Approved", Rejected: "Rejected", Settled: "Settled" };
export const bidStatuses = { active: "Active", leading: "Leading", outbid: "Outbid", won: "Won", lost: "Lost" };
export const categories = ["Electronics", "Furniture", "Art & Antiques", "Jewelry & Watches", "Automobiles", "Real Estate",
  "Collectibles", "Fashion & Accessories", "Sports Memorabilia", "Books & Manuscripts"];

export function dateTime(value) {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Unavailable";
}

export function inrPaise(amount) {
  if (amount === undefined || amount === null || !/^\d+$/.test(String(amount))) return "Unavailable";
  const digits = String(amount).padStart(3, "0");
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 })
    .format(digits.slice(0, -2) + "." + digits.slice(-2));
}
