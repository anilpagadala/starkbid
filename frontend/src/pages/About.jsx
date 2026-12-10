import { Link } from "react-router-dom";
import { Clock3, ShieldCheck, UsersRound } from "lucide-react";
import { Reveal } from "@/components/common/States";
import { buttonClass } from "@/components/ui/buttonStyles";

const principles = [
  [Clock3, "Real-time precision", "Live updates show confirmed bids as they arrive. Each auction uses a server-controlled bidding window."],
  [UsersRound, "Role separation", "Bidders compete for lots. Auctioneers publish listings. A separate administration role oversees the marketplace."],
  [ShieldCheck, "Manual commission review", "Auctioneers submit payment proof for review. Approved payments are recorded against the auctioneer’s commission balance."],
];

export default function About() {
  return <>
    <section className="border-b bg-card"><div className="shell section-space max-w-4xl text-center">
      <h1 className="display-title">Built for transparent live auctions</h1>
      <p className="mx-auto mt-4 max-w-2xl muted-copy">StarkBid brings bidders and auctioneers together in a marketplace where the bidding window, confirmed price, and outcome are visible on each listing.</p>
    </div></section>
    <section className="shell section-space grid gap-5 md:grid-cols-3" aria-label="StarkBid principles">
      {principles.map(([Icon, title, description]) => <Reveal key={title} className="editorial-card space-y-3 p-6">
        <div className="grid size-11 place-items-center rounded-lg bg-secondary text-primary"><Icon size={22} aria-hidden="true" /></div>
        <h2 className="text-xl font-bold">{title}</h2><p className="muted-copy">{description}</p>
      </Reveal>)}
    </section>
    <section className="shell pb-10"><div className="editorial-card grid justify-items-center gap-3 p-6 text-center">
      <h2 className="section-title">Get to know the marketplace</h2>
      <div className="flex flex-wrap justify-center gap-2"><Link className={buttonClass()} to="/auctions">Explore auctions</Link><Link className={buttonClass("outline")} to="/how-it-works-info">How it works</Link></div>
    </div></section>
  </>;
}
