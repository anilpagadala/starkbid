import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { Skeleton } from "@/components/ui/controls";
import { State } from "@/components/common/States";
import { LeaderboardTable } from "@/features/market/LeaderboardTable";
import { leaderboardOptions } from "@/features/market/marketApi";

export default function Leaderboard() {
  const query = useQuery(leaderboardOptions);
  return <div className="shell section-space">
    <header className="page-intro">
      <Trophy className="mb-4 size-7 text-primary" aria-hidden="true" />
      <h1 className="display-title">Top Bidders Leaderboard</h1>
      <p className="muted-copy">Browse bidder rankings based on recorded winning bids.</p>
    </header>
    {query.isPending ? <div role="status" aria-label="Loading leaderboard"><Skeleton className="h-48 w-full" /></div> :
      query.isError ? <State compact kind="error" title="Leaderboard is unavailable" retry={query.refetch} /> :
        query.data.length ? <LeaderboardTable bidders={query.data} title="Top bidders" /> :
          <State compact title="No bidder rankings yet" text="Rankings appear once auctions have recorded winners." />}
  </div>;
}
