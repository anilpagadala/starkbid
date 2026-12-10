import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Gavel, History, Maximize2, Radio, ShieldCheck } from "lucide-react";
import PropTypes from "prop-types";
import { Button, Table } from "@/components/ui/controls";
import { buttonClass } from "@/components/ui/buttonStyles";
import { Dialog } from "@/components/ui/dialog";
import { LoadingPage, State } from "@/components/common/States";
import { AuctionBadge, AuctionCountdown, ProductImage } from "@/features/market/AuctionCard";
import { useCountdown } from "@/features/market/useCountdown";
import { activityOptions, lotOptions } from "@/features/market/marketApi";
import { bidPrice, displayMoney } from "@/features/market/presentation";
import { useLiveLot } from "@/features/market/useLiveLot";
import { BidForm } from "@/features/market/BidForm";
import { useAccountQuery } from "@/features/account/requests";
import { useSession } from "@/features/auth/session";
import api, { apiStatus } from "@/lib/api";

const validId = /^[a-f0-9]{24}$/i;
const dateLabel = (date) => date ? new Date(date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Unavailable";
const signIn = (id) => ({ returnTo: `/auction/item/${id}` });

function BidHistory({ id, user }) {
  const [page, setPage] = useState(1);
  const query = useQuery(activityOptions(id, user, page));
  return <section className="editorial-card min-w-0 space-y-4 p-4 sm:p-6" aria-label="Bid history">
    <h2 className="section-title flex items-center gap-2"><History size={20} aria-hidden="true" /> Bid history</h2>
    {!user ? <p className="muted-copy"><Link className="text-link" to="/login" state={signIn(id)}>Sign in</Link> to see bid history.</p> :
      query.isPending ? <p role="status" className="muted-copy">Loading bid history…</p> :
        query.isError ? <State kind="error" compact title="Bid history unavailable" retry={query.refetch} /> :
          !query.data.items.length ? <p className="muted-copy">No bids recorded on this page.</p> :
            <Table aria-label="Bids, newest first"><thead><tr><th scope="col">Amount</th><th scope="col">Accepted</th></tr></thead>
              <tbody>{query.data.items.map((entry, index) => <tr key={index}><td className="font-semibold">
                {displayMoney({ minor: entry.amountMinor, major: entry.amount, currency: entry.currency })}
              </td><td>{entry.acceptedAt ? <time dateTime={entry.acceptedAt}>{dateLabel(entry.acceptedAt)}</time> : "Legacy record"}</td></tr>)}</tbody>
            </Table>}
    {user && (page > 1 || query.data?.page?.hasNext) && <div className="flex flex-wrap items-center justify-between gap-2">
      <Button variant="outline" disabled={page === 1 || query.isPending} onClick={() => setPage(page - 1)}>Previous bids</Button>
      <span className="muted-copy">Page {page}</span>
      <Button variant="outline" disabled={page === 100 || !query.data?.page?.hasNext} onClick={() => setPage(page + 1)}>More bids</Button>
    </div>}
  </section>;
}
BidHistory.propTypes = { id: PropTypes.string.isRequired, user: PropTypes.object };

function WinnerInstructions({ auction, user }) {
  const [show, setShow] = useState(false);
  const id = auction._id;
  const winner = useQuery({
    queryKey: ["private", user?._id, "winner", id],
    queryFn: async ({ signal }) => (await api.get(`/auctionitem/auction/${id}`, { signal })).data.wonByViewer,
    enabled: auction.outcome === "sold" && user?.role === "Bidder",
  });
  const instructions = useQuery({
    queryKey: ["private", user?._id, "payment", id],
    queryFn: async ({ signal }) => (await api.get(`/auctionitem/auction/${id}/payment-instructions`, { signal })).data.payment,
    enabled: Boolean(winner.data && show),
  });
  if (!winner.data) return null;
  const payment = instructions.data;
  return <section className="space-y-3 border-t pt-4">
    <p className="font-semibold text-primary">You won this auction.</p>
    <Button variant="outline" onClick={() => setShow(!show)} aria-expanded={show}>{show ? "Hide payment instructions" : "View seller payment instructions"}</Button>
    {show && (instructions.isPending ? <p role="status">Loading payment instructions…</p> : instructions.isError ?
      <State kind="error" compact title="Payment instructions unavailable" retry={instructions.refetch} /> : payment && <dl className="grid gap-2 break-words text-sm">
        <dt className="font-semibold">Seller contact</dt><dd>{payment.sellerName} · {payment.sellerEmail}</dd>
        <dt className="font-semibold">Winning bid</dt><dd>{displayMoney({ minor: payment.amountMinor, currency: payment.currency })}</dd>
        {payment.bankTransfer?.bankAccountNumber && <><dt className="font-semibold">Bank transfer</dt><dd>{payment.bankTransfer.bankName} · {payment.bankTransfer.bankAccountName} · {payment.bankTransfer.bankAccountNumber}</dd></>}
        {payment.paypal?.paypalEmail && <><dt className="font-semibold">PayPal</dt><dd>{payment.paypal.paypalEmail}</dd></>}
        {payment.easypaisa?.easypaisaAccountNumber && <><dt className="font-semibold">Easypaisa</dt><dd>{payment.easypaisa.easypaisaAccountNumber}</dd></>}
      </dl>)}
  </section>;
}
WinnerInstructions.propTypes = { auction: PropTypes.object.isRequired, user: PropTypes.object };

function LotContent({ lot, management }) {
  const { data: user, isPending: checkingSession } = useSession();
  const client = useQueryClient();
  const modern = Number.isSafeInteger(lot.version);
  const live = useLiveLot(lot._id, modern);
  const auction = { ...lot, ...live.data };
  const waiting = auction.status === "scheduled";
  const active = auction.status === "active";
  const target = waiting ? auction.startsAt : auction.endsAt;
  const seconds = useCountdown(active || waiting ? target : null, auction.clockOffset ?? 0);
  const boundary = seconds === 0;
  const minimum = auction.bidCount ? auction.currentBidMinor + 1 : auction.startingBidMinor;
  const version = live.data?.version;
  const previousVersion = useRef(version);
  useEffect(() => {
    if (!modern || !boundary) return;
    void client.invalidateQueries({ queryKey: ["snapshot", lot._id] });
  }, [boundary, client, lot._id, modern, target]);
  useEffect(() => {
    const changed = previousVersion.current !== undefined && version !== previousVersion.current;
    previousVersion.current = version;
    if (!changed || !user) return;
    void client.invalidateQueries({
      predicate: ({ queryKey }) => queryKey[0] === "private" && queryKey[1] === user._id
        && ["bid-history", "winner"].includes(queryKey[2]) && queryKey[3] === lot._id,
    });
  }, [client, lot._id, user, version]);

  const returnTo = management ? user?.role === "Super Admin" ? "/dashboard/auctions" : "/view-my-auctions" : "/auctions";
  const returnLabel = management ? user?.role === "Super Admin" ? "Auction management" : "My auctions" : "Explore auctions";
  return <div className={management ? "section-space" : "shell section-space"}>
    <Link to={returnTo} className="text-link mb-5 inline-flex items-center gap-2 text-sm"><ArrowLeft size={16} /> {returnLabel}</Link>
    <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <div className="order-1 min-w-0 space-y-5 lg:col-start-1 lg:row-start-1">
        <header><div className="mb-2 flex flex-wrap items-center gap-2"><AuctionBadge auction={auction} /><span className="muted-copy">{lot.category}</span></div>
          <h1 className="display-title break-words">{lot.title}</h1>
        </header>
        <div className="relative aspect-[4/3] overflow-hidden rounded-xl border bg-secondary">
          <ProductImage src={lot.image?.url} alt={lot.title} priority />
          {lot.image?.url && <Dialog wide title={lot.title} description="Enlarged product photograph" trigger={
            <Button className="absolute bottom-3 right-3" variant="outline"><Maximize2 size={16} /> Zoom image</Button>
          }><ProductImage src={lot.image.url} alt={lot.title} className="max-h-[65dvh] object-contain" /></Dialog>}
        </div>
      </div>
      <aside className="editorial-card order-2 space-y-4 p-4 sm:p-6 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <h2 className="section-title flex items-center gap-2"><Gavel size={20} aria-hidden="true" /> Auction details</h2>
        <div className="grid grid-cols-2 gap-4 rounded-lg bg-secondary p-3">
          <div className="min-w-0"><p className="muted-copy">Starting price</p><p className="break-words text-xl font-bold">{bidPrice(auction, true)}</p></div>
          <div className="min-w-0"><p className="muted-copy">Highest bid</p><p className="break-words text-xl font-bold text-primary" aria-live="polite">
            {(auction.currentBidMinor ?? auction.currentBid) > 0 ? bidPrice(auction) : "No bids yet"}
          </p></div>
        </div>
        <dl className="grid gap-2 text-sm"><div><dt className="muted-copy">Starts</dt><dd>{dateLabel(auction.startsAt)}</dd></div><div><dt className="muted-copy">Ends</dt><dd>{dateLabel(auction.endsAt)}</dd></div></dl>
        {(active || waiting) && <AuctionCountdown target={target} offset={auction.clockOffset ?? 0} label={waiting ? "Starts in" : "Ends in"} />}
        {modern && <p className="muted-copy flex items-center gap-2" role="status"><Radio size={16} aria-hidden="true" className={live.connected ? "text-primary" : ""} />
          {live.connected ? "Live updates connected" : "Connecting to live updates. Checking over HTTP."}
        </p>}
        {!modern ? <p className="muted-copy">This listing is available to browse. Bidding requires a migrated auction.</p> :
          live.isError && !live.data ? <State compact kind="error" title="Auction updates unavailable" retry={live.refetch} /> :
            waiting ? <p className="muted-copy">Bidding opens when the auction starts.</p> :
              !active ? <p className="muted-copy">{auction.status === "cancelled" ? "This auction was cancelled." : "Bidding has ended."}</p> :
                !live.data || checkingSession ? <p className="muted-copy" role="status">Checking bidding availability…</p> :
                  !user ? <Link className={buttonClass()} to="/login" state={signIn(lot._id)}>Sign in to bid</Link> :
                    user.role !== "Bidder" ? <p className="muted-copy">Only bidder accounts can place bids.</p> :
                      <BidForm key={user._id} id={lot._id} actorId={user._id} minimum={minimum} blocked={boundary || !Number.isSafeInteger(minimum)} />}
        <p className="muted-copy flex gap-2 border-t pt-3"><ShieldCheck size={16} className="shrink-0 text-primary" aria-hidden="true" /> The latest confirmed bid is shown here.</p>
        <WinnerInstructions key={`winner-${user?._id || "guest"}`} auction={auction} user={user} />
      </aside>
      <div className="order-3 min-w-0 space-y-5 lg:col-start-1 lg:row-start-2">
        <section className="editorial-card space-y-3 p-4 sm:p-6">
          <h2 className="section-title">About this lot</h2>
          <p className="whitespace-pre-line break-words text-sm leading-relaxed">{lot.description}</p>
          <dl className="grid grid-cols-2 gap-4 border-t pt-4 text-sm">
            <div><dt className="muted-copy">Category</dt><dd className="break-words font-semibold">{lot.category}</dd></div>
            <div><dt className="muted-copy">Condition</dt><dd className="font-semibold">{lot.condition}</dd></div>
          </dl>
        </section>
        {management && (lot.previousRunId || lot.successorRunId || lot.cancellationReason) && <section className="editorial-card space-y-2 p-4">
          <h2 className="section-title">Run history</h2>
          {lot.cancellationReason && <p className="break-words muted-copy">Cancellation reason: {lot.cancellationReason}</p>}
          {lot.previousRunId && <Link className="text-link mr-4 inline-block" to={`/auction/details/${lot.previousRunId}`}>Previous run</Link>}
          {lot.successorRunId && <Link className="text-link inline-block" to={`/auction/details/${lot.successorRunId}`}>Successor run</Link>}
        </section>}
        <BidHistory key={user?._id || "guest"} id={lot._id} user={user} />
      </div>
    </div>
  </div>;
}
LotContent.propTypes = { lot: PropTypes.object.isRequired, management: PropTypes.bool };

export default function AuctionItem({ management = false }) {
  const { id } = useParams();
  const valid = validId.test(id);
  const publicLot = useQuery({ ...lotOptions(id), enabled: valid && !management });
  const managedLot = useAccountQuery("managed-lot", `/auctionitem/managed/${id}`, (data) => data.auctionItem, valid && management);
  const query = management ? managedLot : publicLot;
  if (!valid || apiStatus(query.error) === 404) return <div className="shell section-space">
    <State kind="missing" title="Auction not found"><Link className={buttonClass()} to="/auctions">Explore auctions</Link></State>
  </div>;
  if (query.isPending) return <LoadingPage />;
  if (query.isError && !query.data) return <div className="shell section-space"><State kind="error" title="Could not load this auction" retry={query.refetch} /></div>;
  return <LotContent key={id} lot={query.data} management={management} />;
}

AuctionItem.propTypes = { management: PropTypes.bool };
