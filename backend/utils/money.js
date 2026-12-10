const majorUnits = /^(\d{1,16})(?:\.(\d{1,2}))?$/;

export function toMinorUnits(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const match = majorUnits.exec(String(value));
  if (!match) return null;
  const [, whole, fraction = ""] = match;
  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null;
}

export const minorField = (min = 0) => ({
  type: Number,
  min,
  max: Number.MAX_SAFE_INTEGER,
  validate: { validator: Number.isSafeInteger, message: "Expected an integer amount in minor units." },
});

export const currencyField = { type: String, enum: ["INR"] };

export function commissionInPaise(amountMinor, rateBps) {
  return Number((BigInt(amountMinor) * BigInt(rateBps) + 5000n) / 10000n);
}
