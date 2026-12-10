const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const legacy = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

export function displayMoney({ minor, major, currency }) {
  if (currency === "INR" && Number.isSafeInteger(minor)) return money.format(`${Math.trunc(minor / 100)}.${String(minor % 100).padStart(2, "0")}`);
  if (currency === "INR" && Number.isFinite(major)) return money.format(major);
  if (Number.isFinite(major)) return legacy.format(major);
  if (Number.isSafeInteger(minor)) return legacy.format(minor / 100);
  return "—";
}

export function bidPrice(auction, starting = false) {
  const useCurrent = !starting && ((auction.currentBidMinor ?? auction.currentBid) > 0);
  return displayMoney({
    minor: useCurrent ? auction.currentBidMinor : auction.startingBidMinor,
    major: useCurrent ? auction.currentBid : auction.startingBid,
    currency: auction.currency,
  });
}

export function statusPresentation(auction) {
  if (auction.outcome === "sold") return ["Sold", "live"];
  if (auction.outcome === "unsold") return ["Unsold", "neutral"];
  if (auction.status === "cancelled" || auction.outcome === "cancelled") return ["Cancelled", "danger"];
  return {
    active: ["Live", "live"], scheduled: ["Upcoming", "soon"], ended: ["Ended", "neutral"],
    settled: ["Settled", "neutral"], unknown: ["Status unavailable", "neutral"],
  }[auction.status] ?? ["Status unavailable", "neutral"];
}

export function secondsRemaining(target, now) {
  const end = typeof target === "number" ? target : Date.parse(target);
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - now) / 1000)) : null;
}

export function countdownText(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  const remaining = seconds % 60;
  const pad = (value) => String(value).padStart(2, "0");
  return days ? `${days}d ${pad(hours)}h ${pad(minutes)}m` : `${pad(hours)}h ${pad(minutes)}m ${pad(remaining)}s`;
}

export function minorUnits(value) {
  if (typeof value !== "string" || !/^\d{1,16}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const minor = Number(whole + fraction.padEnd(2, "0"));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}
