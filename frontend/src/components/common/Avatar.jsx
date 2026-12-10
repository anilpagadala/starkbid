import { useState } from "react";
import PropTypes from "prop-types";
import { cn } from "@/lib/utils";

export function Avatar({ name = "", src, className }) {
  const [failed, setFailed] = useState(null);
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = [words[0], words.length > 1 ? words.at(-1) : undefined]
    .map((word) => Array.from(word || "")[0] || "").join("").toLocaleUpperCase() || "?";
  return <span aria-hidden="true" className={cn("relative inline-grid size-8 place-items-center overflow-hidden rounded-full bg-secondary text-sm font-semibold text-primary", className)}>
    {src && failed !== src ? <img src={src} alt="" className="size-full object-cover" onError={() => setFailed(src)} /> : initials}
  </span>;
}

Avatar.propTypes = { name: PropTypes.string, src: PropTypes.string, className: PropTypes.string };
