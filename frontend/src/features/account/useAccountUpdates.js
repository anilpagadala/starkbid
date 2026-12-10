import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import api from "@/lib/api";

export function useAccountUpdates(userId, scopes, ids = []) {
  const client = useQueryClient();
  const scopeKey = scopes.join(",");
  const rooms = [...new Set(ids)].slice(0, 8).sort().join(",");
  useEffect(() => {
    if (!userId) return;
    const target = new URL(api.defaults.baseURL, window.location.origin);
    const socket = io(target.origin, { transports: ["websocket"], withCredentials: true });
    let timer;
    function refresh() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void client.invalidateQueries({ predicate: ({ queryKey }) =>
          queryKey[0] === "private" && queryKey[1] === userId && scopeKey.split(",").includes(queryKey[2]) },
        { cancelRefetch: false });
      }, 120);
    }
    socket.on("connect", () => {
      for (const id of rooms.split(",").filter(Boolean)) socket.timeout(4000).emit("auction:subscribe", id, () => {});
      refresh();
    });
    socket.on("auction:update", (event) => { if (event?.schema === 1) refresh(); });
    socket.on("account:update", (event) => { if (event?.schema === 1) refresh(); });
    return () => { clearTimeout(timer); socket.removeAllListeners(); socket.disconnect(); };
  }, [client, userId, scopeKey, rooms]);
}
