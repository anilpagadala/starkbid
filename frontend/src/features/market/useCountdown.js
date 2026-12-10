import { useEffect, useState } from "react";
import { secondsRemaining } from "./presentation";

export function useCountdown(target, offset = 0) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!target) return;
    let timer;
    function check() {
      clearTimeout(timer);
      const at = Date.now();
      setNow(at);
      if (secondsRemaining(target, at + offset) > 0 && document.visibilityState !== "hidden") timer = setTimeout(check, 1000);
    }
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [target, offset]);
  return target ? secondsRemaining(target, now + offset) : null;
}
