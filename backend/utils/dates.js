const explicitOffset = /(?:Z|[+-]\d{2}:\d{2})$/i;
const browserOffset = / GMT[+-]\d{4}(?: \([^\r\n]*\))?$/;
const isoParts = /^(\d{4})-(\d{2})-(\d{2})T/i;

export function auctionDate(value) {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  if (typeof value !== "string") return null;
  const iso = isoParts.exec(value);
  if (iso) {
    if (!explicitOffset.test(value)) return null;
    const [, year, month, day] = iso.map(Number);
    const calendar = new Date(0);
    calendar.setUTCFullYear(year, month - 1, day);
    if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return null;
  } else if (!browserOffset.test(value)) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export function auctionWindow(auction) {
  return {
    start: auctionDate(auction.startsAt ?? auction.startTime),
    end: auctionDate(auction.endsAt ?? auction.endTime),
  };
}

export function auctionStatus(auction, now = new Date()) {
  if (["ended", "settled", "cancelled"].includes(auction.status)) return auction.status;
  const { start, end } = auctionWindow(auction);
  if (!start || !end || start >= end) return "unknown";
  if (now < start) return "scheduled";
  return now >= end ? "ended" : "active";
}
