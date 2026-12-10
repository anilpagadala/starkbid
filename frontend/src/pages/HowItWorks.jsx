import { Link } from "react-router-dom";
import { ArrowRight, ClipboardCheck, Gavel, Trophy, UserRound } from "lucide-react";
import { Reveal } from "@/components/common/States";
import { buttonClass } from "@/components/ui/buttonStyles";

const steps = [
  [UserRound, "Account creation", "Choose a bidder account to place bids, or an auctioneer account to list and manage lots."],
  [Gavel, "Real-time bidding", "Open a live auction, check the current minimum, and review your amount before submitting. The auction page shows bids after the server accepts them."],
  [Trophy, "Winning a lot", "When the auction settles, the highest accepted bidder wins. The winning account can open the seller’s payment instructions."],
  [ClipboardCheck, "Seller commission workflow", "Auctioneers submit payment proof for review. An administrator records the decision and any approved amount."],
];

export default function HowItWorks() {
  return <div className="shell section-space max-w-4xl">
    <header className="page-intro text-center">
      <h1 className="display-title">How StarkBid works</h1>
      <p className="muted-copy">From opening an account to settling a sold lot.</p>
    </header>
    <ol className="space-y-4">
      {steps.map(([Icon, title, description], index) => <li key={title}><Reveal className="editorial-card flex items-start gap-4 p-5 sm:p-6">
        <div className="grid size-11 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><Icon size={22} aria-hidden="true" /></div>
        <div className="space-y-2"><h2 className="text-xl font-bold">{index + 1}. {title}</h2><p className="muted-copy">{description}</p></div>
      </Reveal></li>)}
    </ol>
    <div className="mt-7 flex flex-wrap justify-center gap-2">
      <Link to="/auctions" className={buttonClass()}>Explore auctions <ArrowRight size={16} /></Link>
      <Link to="/contact" className={buttonClass("outline")}>Contact StarkBid</Link>
    </div>
  </div>;
}
