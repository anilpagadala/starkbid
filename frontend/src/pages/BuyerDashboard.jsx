import { Avatar } from "@/components/common/Avatar";
import { Link } from "react-router-dom";
import { Table } from "@/components/ui/controls";
import { buttonClass } from "@/components/ui/buttonStyles";
import { State } from "@/components/common/States";
import { AccountHeading, LotLink, MetricGrid, QueryState } from "@/features/account/DashboardParts";
import { dateTime, inrPaise } from "@/features/account/presentation";
import { useAccountQuery } from "@/features/account/requests";
import { useAccountUpdates } from "@/features/account/useAccountUpdates";
import { useSession } from "@/features/auth/session";

export default function BuyerDashboard() {
  const { data: user } = useSession();
  const overview = useAccountQuery("buyer-overview", "/bid/overview", (data) => data.overview, true, { refetchInterval: 20000 });
  useAccountUpdates(user?._id, ["buyer-overview"], overview.data?.recent.map(({ auctionId }) => auctionId));
  return <div className="space-y-5">
    <div className="flex items-start gap-3">
    <Avatar name={user?.userName} src={user?.profileImage?.url} className="size-10 shrink-0 sm:size-12" />
    <div className="min-w-0 flex-1"><AccountHeading title="Bidder overview" description={`Welcome, ${user?.userName ?? "bidder"}.`}>
      <Link to="/my-bids" className={buttonClass()}>My bids</Link>
    </AccountHeading></div></div>
    <QueryState query={overview} label="bidder activity">{({ committedBids, counts, recent }) => <>
      <MetricGrid metrics={[
        { title: "Accepted bids", value: committedBids }, { title: "Active lots", value: (counts.leading ?? 0) + (counts.outbid ?? 0) },
        { title: "Leading", value: counts.leading ?? 0 }, { title: "Outbid", value: counts.outbid ?? 0 },
        { title: "Won", value: counts.won ?? 0 }, { title: "Lost", value: counts.lost ?? 0 },
      ]} />
      <section className="editorial-card space-y-4 p-4">
        <h2 className="section-title">Recent bidding activity</h2>
        {recent.length ? <Table aria-label="Recent accepted bids">
          <thead><tr><th scope="col">Auction</th><th scope="col">Accepted bid</th><th scope="col">Time</th></tr></thead>
          <tbody>{recent.map(({ _id, auctionId, title, amountMinor, acceptedAt }) => <tr key={_id}>
            <td><LotLink id={auctionId} title={title} /></td><td>{inrPaise(amountMinor)}</td><td>{dateTime(acceptedAt)}</td>
          </tr>)}</tbody>
        </Table> : <State compact title="No accepted bids yet"><Link className={buttonClass("outline")} to="/auctions">Explore auctions</Link></State>}
      </section>
    </>}</QueryState>
  </div>;
}
