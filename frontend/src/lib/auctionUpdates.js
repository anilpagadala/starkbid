export function mergeAuctionSnapshot(current, incoming) {
  if (!incoming || !Number.isSafeInteger(incoming.version)) return current;
  if (current && (current.auctionId !== incoming.auctionId || incoming.version < current.version)) return current;
  return incoming;
}

export function nextAuctionUpdate(current, event) {
  if (!current || !event || event.schema !== 1 || event.auctionId !== current.auctionId
    || !Number.isSafeInteger(event.version)) return { snapshot: current, refresh: !current };
  if (event.version <= current.version) return { snapshot: current, refresh: false };
  if (event.version !== current.version + 1) return { snapshot: current, refresh: true };
  const { version, currentBidMinor, bidCount, status, outcome, serverTime } = event;
  return { snapshot: { ...current, version, currentBidMinor, bidCount, status, outcome, serverTime }, refresh: false };
}
