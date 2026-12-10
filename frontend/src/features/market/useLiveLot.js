import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { toast } from "react-toastify";
import api from "@/lib/api";
import { mergeAuctionSnapshot, nextAuctionUpdate } from "@/lib/auctionUpdates";
import { snapshotOptions } from "./marketApi";

const receipt = (snapshot) => ({ ...snapshot, clockOffset: Date.parse(snapshot.serverTime) - Date.now() });

export function useLiveLot(id, enabled) {
  const client = useQueryClient();
  const [connected, setConnected] = useState(false);
  const options = snapshotOptions(id);
  const query = useQuery({
    ...options, enabled, staleTime: 0, refetchInterval: connected ? false : 5000,
    structuralSharing: (old, incoming) => mergeAuctionSnapshot(old, receipt(incoming)),
  });

  useEffect(() => {
    if (!enabled) return;
    const key = snapshotOptions(id).queryKey;
    const origin = new URL(api.defaults.baseURL, window.location.origin).origin;
    const socket = io(origin, { transports: ["websocket"], withCredentials: true });
    const seen = new Set();
    const refresh = (force = false) => client.invalidateQueries({ queryKey: key, exact: true }, { cancelRefetch: force });
    socket.on("connect", () => {
      socket.timeout(4000).emit("auction:subscribe", id, (error, reply) => {
        if (!socket.connected) return;
        setConnected(!error && reply?.ok === true);
        void refresh();
      });
    });
    socket.on("disconnect", () => { setConnected(false); void refresh(); });
    socket.on("auction:update", (event) => {
      if (event?.auctionId !== id) return;
      const current = client.getQueryData(key);
      const update = nextAuctionUpdate(current, event);
      if (update.refresh) void refresh(true);
      else if (update.snapshot !== current) client.setQueryData(key, update.snapshot);
    });
    socket.on("account:update", (event) => {
      if (event?.schema !== 1 || event.auctionId !== id || seen.has(event.eventId)) return;
      if (seen.size >= 100) seen.delete(seen.values().next().value);
      seen.add(event.eventId);
      if (event.type === "outbid") toast.info("You were outbid.");
      if (event.type === "winner") toast.success("You won this auction.");
    });
    return () => { socket.removeAllListeners(); socket.disconnect(); };
  }, [client, enabled, id]);

  return { ...query, connected: enabled && connected };
}
