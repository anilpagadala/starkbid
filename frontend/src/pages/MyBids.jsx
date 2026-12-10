import { Badge, Table } from "@/components/ui/controls";
import { State } from "@/components/common/States";
import { AuctionCountdown, ProductImage } from "@/features/market/AuctionCard";
import { bidPrice, displayMoney } from "@/features/market/presentation";
import { AccountHeading, FilterControls, LotLink, PageControls, QueryState } from "@/features/account/DashboardParts";
import { bidStatuses, dateTime } from "@/features/account/presentation";
import { useAccountQuery } from "@/features/account/requests";
import { useListFilters } from "@/features/account/listFilters";
import { useAccountUpdates } from "@/features/account/useAccountUpdates";
import { useSession } from "@/features/auth/session";

const labels = { ...bidStatuses, cancelled: "Cancelled", "awaiting-result": "Awaiting result" };

export default function MyBids() {
  const { data: user } = useSession();
  const { filters, update, setPage, queryString } = useListFilters(bidStatuses);
  const query = useAccountQuery("my-bids", `/bid/mine?${queryString}`, undefined, true, { refetchInterval: 20000 });
  useAccountUpdates(user?._id, ["my-bids"], query.data?.items.map(({ auction }) => auction._id));
  return <div className="space-y-5">
    <AccountHeading title="My bids" description="Track your highest accepted bid and the outcome of each auction." />
    <FilterControls filters={filters} update={update} statuses={bidStatuses} search label="Search my bids" />
    <QueryState query={query} label="your bids">{({ items, page }) => <>
      {!items.length ? <State compact title="No bids match this view" /> : <Table aria-label="My auction bids">
        <thead><tr><th scope="col">Auction</th><th scope="col">Your bid</th><th scope="col">Current price</th><th scope="col">Status</th><th scope="col">Ends</th></tr></thead>
        <tbody>{items.map(({ auction, bid, participation }) => <tr key={auction._id}>
          <td><div className="flex min-w-32 items-center gap-2"><div className="hidden size-10 shrink-0 overflow-hidden rounded-md sm:block">
            <ProductImage src={auction.image?.url} alt="" /></div><LotLink id={auction._id} title={auction.title} /></div></td>
          <td>{displayMoney({ major: bid.amount, minor: bid.amountMinor, currency: bid.currency })}</td><td>{bidPrice(auction)}</td>
          <td><Badge tone={["won", "leading"].includes(participation) ? "live" : participation === "outbid" ? "soon" : "neutral"}>{labels[participation]}</Badge></td>
          <td>{auction.status === "active" ? <AuctionCountdown target={auction.endsAt} label="Ends in" /> : dateTime(auction.endsAt)}</td>
        </tr>)}</tbody>
      </Table>}
      <PageControls page={page} setPage={setPage} />
    </>}</QueryState>
  </div>;
}
