import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Camera, Gavel, Gem, Grid2X2, Laptop, PackageCheck, Palette, ShieldCheck, Sofa, Trophy, Watch, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import PropTypes from "prop-types";
import { useSession } from "@/features/auth/session";
import { AuctionCard, AuctionCountdown, ProductImage } from "@/features/market/AuctionCard";
import { discoveryOptions, leaderboardOptions } from "@/features/market/marketApi";
import { bidPrice } from "@/features/market/presentation";
import { LeaderboardTable } from "@/features/market/LeaderboardTable";
import { CardSkeletons, Reveal, State } from "@/components/common/States";
import { Badge, Skeleton } from "@/components/ui/controls";
import { buttonClass } from "@/components/ui/buttonStyles";

const benefits = [
  [Zap, "Real-time bidding", "See accepted bids as they happen."],
  [Gavel, "Transparent auctions", "Know the current bid and when each lot closes."],
  [ShieldCheck, "Secure accounts", "Sign in to bid and manage your activity."],
  [PackageCheck, "Reliable results", "See the recorded outcome after an auction closes."],
];
const steps = [
  ["Browse the catalogue", "Explore current and upcoming lots by category."],
  ["Place your bid", "Sign in, check the minimum and confirm your amount."],
  ["Follow the result", "Return to the lot for the outcome and payment instructions if you win."],
];
const icons = { Electronics: Laptop, Furniture: Sofa, "Art & Antiques": Palette, "Jewelry & Watches": Watch, Collectibles: Gem, Photography: Camera };

function AuctionGroup({ title, text, query, href, count = 3, tone = false }) {
  return <section className={`section-space ${tone ? "border-y bg-card" : ""}`}>
    <div className="shell">
      <Reveal className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="section-title">{title}</h2>{text && <p className="mt-1 muted-copy">{text}</p>}</div>
        <Link to={href} className="text-link inline-flex items-center gap-1 text-sm">View auctions <ArrowRight size={15} /></Link>
      </Reveal>
      {query.isPending ? <CardSkeletons count={count} /> : query.isError ?
        <State compact kind="error" title="Auctions are unavailable" retry={query.refetch} /> : !query.data.items.length ?
          <State compact title="No auctions here yet" text="Check the catalogue for other listings." /> :
          <div className={`grid gap-5 sm:grid-cols-2 ${count === 3 ? "lg:grid-cols-3" : ""}`}>
            {query.data.items.slice(0, count).map((auction) => <AuctionCard key={auction._id} auction={auction} compact={count === 2} />)}
          </div>}
    </div>
  </section>;
}
AuctionGroup.propTypes = { title: PropTypes.string.isRequired, text: PropTypes.string, query: PropTypes.object.isRequired,
  href: PropTypes.string.isRequired, count: PropTypes.number, tone: PropTypes.bool };

export default function Home() {
  const { data: user } = useSession();
  const latest = useQuery(discoveryOptions({ sort: "recent", limit: 24 }));
  const ending = useQuery(discoveryOptions({ sort: "ending", status: "active", limit: 3 }));
  const upcoming = useQuery(discoveryOptions({ sort: "ending", status: "scheduled", limit: 3 }));
  const leaders = useQuery(leaderboardOptions);
  const lot = ending.data?.items?.[0];
  const categories = [...new Set((latest.data?.items ?? []).map(({ category }) => category).filter(Boolean))].slice(0, 8);
  const featured = latest.isSuccess ? { ...latest, data: { ...latest.data,
    items: latest.data.items.filter((item) => item.status === "active" || item.status === "scheduled") } } : latest;
  const sellerLink = user?.role === "Auctioneer" ? "/create-auction" : user ? "/how-it-works-info" : "/sign-up";

  return <>
    <section className="border-b bg-card">
      <div className="shell grid items-center gap-8 py-9 sm:py-12 lg:grid-cols-[.92fr_1.08fr] lg:py-16">
        <div className="space-y-5">
          <h1 className="display-title">Discover. Bid. <span className="text-primary">Win.</span></h1>
          <p className="max-w-lg text-base leading-relaxed text-muted-foreground sm:text-lg">
            Find distinctive pieces from auctioneers, follow live bids and compete for the lots you want.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <Link to="/auctions" className={buttonClass()}>Explore Auctions <ArrowRight size={16} /></Link>
            <Link to="/how-it-works-info" className={buttonClass("outline")}>How It Works</Link>
          </div>
        </div>
        <div className="relative isolate">
          <div className="aspect-[4/3] overflow-hidden rounded-xl bg-secondary sm:aspect-[1.55]">
            <ProductImage src={lot?.image?.url || "/editorial/hero-watch.webp"} alt={lot?.title || "Editorial photograph of a mechanical chronograph"} priority />
          </div>
          {lot && <Link to={`/auction/item/${lot._id}`} className="editorial-card absolute bottom-3 right-3 w-[min(85%,19rem)] space-y-2 p-3 shadow-lg sm:bottom-5 sm:right-5 sm:p-4">
            <Badge tone="live"><span className="size-1.5 rounded-full bg-current" /> Live auction</Badge>
            <h2 className="truncate text-sm font-bold sm:text-base">{lot.title}</h2>
            <div className="flex flex-wrap justify-between gap-1 border-t pt-2 text-sm font-semibold">
              <span>{bidPrice(lot)}</span><AuctionCountdown target={lot.endsAt} label="Ends in" className="text-primary" />
            </div>
          </Link>}
        </div>
      </div>
    </section>
    <section className="section-space border-b bg-card" aria-label="Marketplace benefits">
      <div className="shell grid grid-cols-2 gap-3 lg:grid-cols-4">
        {benefits.map(([Icon, title, text]) => <Reveal key={title} className="rounded-xl border p-3 sm:p-5">
          <Icon className="mb-3 size-5 text-primary" aria-hidden="true" /><h2 className="text-sm font-bold">{title}</h2><p className="mt-1 muted-copy">{text}</p>
        </Reveal>)}
      </div>
    </section>
    <section className="shell section-space">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><h2 className="section-title">Browse Categories</h2>
        <Link className="text-link text-sm" to="/auctions">All auctions <ArrowRight size={14} className="inline" /></Link></div>
      {latest.isPending ? <Skeleton className="h-28 w-full" /> : latest.isError ?
        <State compact kind="error" title="Categories are unavailable" retry={latest.refetch} /> : categories.length ?
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {categories.map((category) => {
              const Icon = icons[category] || Grid2X2;
              return <Link to={`/auctions?${new URLSearchParams({ category })}`} key={category}
                className="editorial-card flex min-h-20 items-center gap-2 p-3 text-sm font-semibold hover:border-primary sm:gap-3 sm:p-4">
                <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />{category}
              </Link>;
            })}
          </div> : <State compact title="No categories to show" text="Categories appear as auctioneers publish lots." />}
    </section>
    <AuctionGroup title="Featured Auctions" query={featured} href="/auctions" tone />
    <AuctionGroup title="Ending Soon" text="Live auctions, ordered by closing time." query={ending} href="/auctions?status=active&sort=ending" count={2} />
    <AuctionGroup title="Upcoming Auctions" query={upcoming} href="/auctions?status=scheduled&sort=ending" tone />
    <section className="shell section-space">
      <Reveal><h2 className="section-title mb-5">How It Works</h2></Reveal>
      <div className="grid gap-4 md:grid-cols-3">{steps.map(([title, text], index) => <Reveal key={title} className="editorial-card p-5">
        <span className="mb-3 inline-grid size-8 place-items-center rounded-lg bg-secondary text-sm font-bold text-primary">{index + 1}</span>
        <h3 className="font-bold">{title}</h3><p className="mt-1 muted-copy">{text}</p>
      </Reveal>)}</div>
    </section>
    <section className="shell pb-10 lg:pb-16">
      <Reveal className="editorial-card grid overflow-hidden lg:grid-cols-[.9fr_1.1fr]">
        <div className="space-y-4 p-6 sm:p-9"><h2 className="section-title">Bring your collection to auction.</h2>
          <p className="max-w-md muted-copy">List a lot, choose an auction window and follow the bids as they come in.</p>
          <Link to={sellerLink} className={buttonClass()}>Start Selling <ArrowRight size={15} /></Link></div>
        <div className="max-h-60 min-h-44 overflow-hidden"><ProductImage src="/editorial/auction-specialist.webp" alt="Auction specialist inspecting a watch" /></div>
      </Reveal>
    </section>
    <section className="border-t bg-card section-space">
      <div className="shell">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="section-title flex items-center gap-2"><Trophy className="size-5 text-primary" /> Leaderboard</h2>
          <Link className="text-link text-sm" to="/leaderboard">Full leaderboard <ArrowRight size={15} className="inline" /></Link>
        </div>
        {leaders.isPending ? <Skeleton className="h-28 w-full" /> : leaders.isError ?
          <State compact kind="error" title="Leaderboard is unavailable" retry={leaders.refetch} /> : leaders.data.length ?
            <LeaderboardTable bidders={leaders.data.slice(0, 5)} title="Leaderboard preview" /> :
            <State compact title="No bidder rankings yet" />}
      </div>
    </section>
  </>;
}
