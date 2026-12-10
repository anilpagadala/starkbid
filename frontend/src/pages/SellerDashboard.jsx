import { Avatar } from "@/components/common/Avatar";
import { Link } from "react-router-dom";
import { buttonClass } from "@/components/ui/buttonStyles";
import { State } from "@/components/common/States";
import { Table } from "@/components/ui/controls";
import { AuctionBadge } from "@/features/market/AuctionCard";
import { AccountHeading, LotLink, MetricGrid, QueryState } from "@/features/account/DashboardParts";
import { dateTime, inrPaise } from "@/features/account/presentation";
import { useAccountQuery } from "@/features/account/requests";
import { useAccountUpdates } from "@/features/account/useAccountUpdates";
import { useSession } from "@/features/auth/session";

export default function SellerDashboard() {
  const { data: user } = useSession();
  const overview = useAccountQuery("seller-overview", "/auctionitem/seller-overview", (data) => data.overview, true, { refetchInterval: 20000 });
  const lots = useAccountQuery("my-auctions", "/auctionitem/mine?limit=5", (data) => data.items, true, { refetchInterval: 20000 });
  const balance = useAccountQuery("commission-overview", "/commission/overview", (data) => data.overview, true, { refetchInterval: 20000 });
  useAccountUpdates(user?._id, ["seller-overview", "my-auctions", "commission-overview"], lots.data?.map((lot) => lot._id));
  return <div className="space-y-5">
    <div className="flex items-start gap-3">
    <Avatar name={user?.userName} src={user?.profileImage?.url} className="size-10 shrink-0 sm:size-12" />
    <div className="min-w-0 flex-1"><AccountHeading title="Auctioneer overview" description={`Welcome, ${user?.userName ?? "auctioneer"}.`}>
      <Link className={buttonClass()} to="/create-auction">Create auction</Link>
    </AccountHeading></div></div>
    <QueryState query={overview} label="auction summary">{(data) => <MetricGrid metrics={[
      { title: "All runs", value: data.total }, { title: "Active", value: data.active ?? 0 }, { title: "Upcoming", value: data.scheduled ?? 0 },
      { title: "Completed", value: data.completed }, { title: "Cancelled", value: data.cancelled ?? 0 },
      { title: "Sold", value: data.sold ?? 0 }, { title: "Unsold", value: data.unsold ?? 0 }, { title: "Accepted bids", value: data.bids },
    ]} />}</QueryState>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <section className="editorial-card min-w-0 space-y-4 p-4">
        <header className="flex flex-wrap items-center justify-between gap-2"><h2 className="section-title">Recent auction activity</h2>
          <Link className="text-link text-sm" to="/view-my-auctions">My auctions</Link></header>
        <QueryState query={lots} label="recent auction activity">{(items) => items.length ? <Table aria-label="Recent seller auctions">
          <thead><tr><th scope="col">Auction</th><th scope="col">Status</th><th scope="col">Ends</th></tr></thead>
          <tbody>{items.map((auction) => <tr key={auction._id}><td><LotLink id={auction._id} title={auction.title} managed /></td>
            <td><AuctionBadge auction={auction} /></td><td>{dateTime(auction.endsAt)}</td></tr>)}</tbody>
        </Table> : <State compact title="No auctions yet" />}</QueryState>
      </section>
      <section className="editorial-card min-w-0 space-y-3 p-4">
        <h2 className="section-title">Commission balance</h2>
        <QueryState query={balance} label="commission balance">{(data) => <>
          <p className="break-words text-2xl font-bold text-primary">{inrPaise(data.outstandingMinor)}</p>
          {data.legacyBalance > 0 && <p className="muted-copy">A legacy balance needs reconciliation.</p>}
        </>}</QueryState>
        <Link className={buttonClass("outline")} to="/submit-commission">Manage commission</Link>
      </section>
    </div>
  </div>;
}
