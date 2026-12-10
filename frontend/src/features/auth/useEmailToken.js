import { useEffect, useState } from "react";

export function useEmailToken() {
  const [token] = useState(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get("token");
    return /^[a-f0-9]{64}$/.test(value ?? "") ? value : null;
  });
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }, []);
  return token;
}
