import { useEffect, useState } from "react";
import { Clock3, ImageOff } from "lucide-react";
import { Link } from "react-router-dom";
import { m, useReducedMotion } from "motion/react";
import PropTypes from "prop-types";
import { Badge } from "@/components/ui/controls";
import { cn } from "@/lib/utils";
import { bidPrice, countdownText, statusPresentation } from "./presentation";

import { useCountdown } from "./useCountdown";

export function AuctionCountdown({ target, offset = 0, label, onComplete, className }) {
  const seconds = useCountdown(target, offset);
  useEffect(() => {
    if (seconds === 0) onComplete?.();
  }, [seconds, onComplete]);
  if (seconds === null) return null;
  return <span role="timer" className={cn("inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap tabular-nums", className)}
    aria-label={`${label} ${seconds === 0 ? "now" : countdownText(seconds)}`}>
    <Clock3 size={13} aria-hidden="true" />
    <span>{seconds === 0 ? "Time reached" : countdownText(seconds)}</span>
  </span>;
}
AuctionCountdown.propTypes = { target: PropTypes.string, offset: PropTypes.number, label: PropTypes.string.isRequired,
  onComplete: PropTypes.func, className: PropTypes.string };

export function ProductImage({ src, alt, className, priority = false }) {
  const [failed, setFailed] = useState(null);
  return src && failed !== src ? <img src={src} alt={alt} loading={priority ? "eager" : "lazy"}
    decoding="async"
    className={cn("h-full w-full", src.includes("/api/v1/dev/media/auctions/") ? "object-contain" : "object-cover", className)} onError={() => setFailed(src)} />
    : <span className={cn("grid size-full min-h-20 place-items-center bg-secondary text-muted-foreground", className)}
      role="img" aria-label="Image unavailable"><ImageOff size={28} aria-hidden="true" /></span>;
}
ProductImage.propTypes = { src: PropTypes.string, alt: PropTypes.string.isRequired, className: PropTypes.string, priority: PropTypes.bool };

export function AuctionBadge({ auction }) {
  const [label, tone] = statusPresentation(auction);
  return <Badge tone={tone}>{label === "Live" && <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />}{label}</Badge>;
}
AuctionBadge.propTypes = { auction: PropTypes.object.isRequired };

export function AuctionCard({ auction, compact = false }) {
  const reduce = useReducedMotion();
  const upcoming = auction.status === "scheduled";
  const target = upcoming ? auction.startsAt : auction.status === "active" ? auction.endsAt : null;
  return <m.article whileHover={reduce ? undefined : { y: -3 }} transition={{ duration: .18 }}
    className={cn("editorial-card min-w-0 overflow-hidden transition-shadow hover:shadow-md", compact && "max-w-full")}>
    <Link to={`/auction/item/${auction._id}`} className="group relative flex h-full flex-col focus-visible:outline-offset-[-3px]">
      <div className={cn("relative overflow-hidden bg-secondary", compact ? "aspect-[16/9]" : "aspect-[4/3]")}>
        <ProductImage src={auction.image?.url} alt={auction.title || "Auction item"} />
        <div className="absolute left-3 top-3"><AuctionBadge auction={auction} /></div>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <span className="text-xs font-semibold text-muted-foreground">{auction.category || "Auction"}</span>
        <h3 className="line-clamp-2 text-base font-bold group-hover:text-primary">{auction.title}</h3>
        <div className="mt-auto grid grid-cols-2 gap-2 border-t pt-3">
          <div className="min-w-0"><div className="text-xs text-muted-foreground">{(auction.currentBidMinor ?? auction.currentBid) > 0 ? "Current bid" : "Starting bid"}</div>
            <div className="truncate pt-1 text-sm font-bold tabular-nums">{bidPrice(auction)}</div></div>
          <div className="min-w-0 text-right"><div className="text-xs text-muted-foreground">{target ? upcoming ? "Starts in" : "Ends in" : "Bids"}</div>
            {target ? <AuctionCountdown target={target} className="pt-1 text-xs font-semibold text-primary" label={upcoming ? "Starts in" : "Ends in"} />
              : <div className="pt-1 text-sm font-bold">{auction.bidCount ?? "—"}</div>}</div>
        </div>
      </div>
    </Link>
  </m.article>;
}
AuctionCard.propTypes = { auction: PropTypes.object.isRequired, compact: PropTypes.bool };
