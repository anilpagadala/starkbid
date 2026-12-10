import { useState } from "react";
import { Link } from "react-router-dom";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import PropTypes from "prop-types";
import { State } from "@/components/common/States";
import { FormField, RequestFeedback } from "@/components/common/FormFields";
import { Button, Table } from "@/components/ui/controls";
import { buttonClass } from "@/components/ui/buttonStyles";
import { Dialog } from "@/components/ui/dialog";
import { AuctionBadge, ProductImage } from "@/features/market/AuctionCard";
import { bidPrice } from "@/features/market/presentation";
import { AccountHeading, FilterControls, LotLink, PageControls, QueryState } from "./DashboardParts";
import { useListFilters } from "./listFilters";
import { auctionStatuses, dateTime } from "./presentation";
import { useAccountMutation, useAccountQuery } from "./requests";
import { scheduleSchema } from "./schedule";
import { useAccountUpdates } from "./useAccountUpdates";
import { useSession } from "@/features/auth/session";
import api from "@/lib/api";

const cancelRequired = z.object({ reason: z.string().trim().min(1, "Record a reason for cancellation.").max(500) });
const cancelOptional = z.object({ reason: z.string().trim().max(500) });
const refresh = { auctions: true, scopes: ["my-auctions", "seller-overview", "admin-auctions", "admin-overview", "managed-lot"], silent: true };

function LotAction({ auction, admin, mode }) {
  const [open, setOpen] = useState(false);
  const cancel = mode === "cancel";
  const schema = cancel ? (admin ? cancelRequired : cancelOptional) : scheduleSchema;
  const form = useForm({ resolver: zodResolver(schema), defaultValues: cancel ? { reason: "" } : { startTime: "", endTime: "" } });
  const id = auction._id;
  const mutation = useAccountMutation((data) => cancel ?
    api.delete(`${admin ? "/superadmin/auctionitem" : "/auctionitem"}/delete/${id}`, { data }) :
    api.put(`/auctionitem/item/republish/${id}`, { startTime: new Date(data.startTime).toISOString(), endTime: new Date(data.endTime).toISOString() }), refresh);
  const title = cancel ? "Cancel auction" : "Republish auction";
  return <Dialog title={title} description={cancel ? `Cancel ${auction.title}. The run and its history will be retained.` :
    `Start a new run of ${auction.title}. The original listing and its bid history will remain accessible.`}
    open={open} onOpenChange={(value) => { if (!mutation.isPending) setOpen(value); }}
    trigger={<Button variant={cancel ? "danger" : "outline"}>{cancel ? "Cancel" : "Republish"}</Button>}>
    <FormProvider {...form}><form className="grid gap-3" noValidate onSubmit={form.handleSubmit((data) => {
      const payload = cancel && !data.reason ? {} : data;
      mutation.mutate(payload, { onSuccess: () => { form.reset(); setOpen(false); } });
    })}>
      {cancel ? <FormField name="reason" label={admin ? "Cancellation reason" : "Cancellation reason (optional)"} type="textarea" maxLength={500} /> : <>
        <FormField name="startTime" label="New start time" type="datetime-local" />
        <FormField name="endTime" label="New end time" type="datetime-local" />
      </>}
      <RequestFeedback error={mutation.error} />
      <Button type="submit" variant={cancel ? "danger" : "primary"} disabled={mutation.isPending}>
        {mutation.isPending ? "Saving…" : cancel ? "Confirm cancellation" : "Publish new run"}
      </Button>
    </form></FormProvider>
  </Dialog>;
}
LotAction.propTypes = { auction: PropTypes.object.isRequired, admin: PropTypes.bool, mode: PropTypes.oneOf(["cancel", "republish"]).isRequired };

export function ManagedLots({ admin = false }) {
  const { data: user } = useSession();
  const { filters, update, setPage, queryString } = useListFilters(auctionStatuses);
  const path = admin ? "/superadmin/auctions" : "/auctionitem/mine";
  const scope = admin ? "admin-auctions" : "my-auctions";
  const query = useAccountQuery(scope, `${path}?${queryString}`, undefined, true, { refetchInterval: 20000 });
  useAccountUpdates(user?._id, [scope], query.data?.items.map((auction) => auction._id));
  return <div className="space-y-5">
    <AccountHeading title={admin ? "Auction management" : "My auctions"}
      description={admin ? "Inspect runs and record authorized cancellations." : "Track each run and manage eligible listings."}>
      {!admin && <Link to="/create-auction" className={buttonClass()}>Create auction</Link>}
    </AccountHeading>
    <FilterControls filters={filters} update={update} statuses={auctionStatuses} search />
    <QueryState query={query} label="auction runs">{({ items, page }) => <>
      {items.length ? <Table aria-label={admin ? "Auction management" : "My auction runs"}>
        <thead><tr><th scope="col">Auction</th><th scope="col">Status</th><th scope="col">Price</th><th scope="col">Bids</th>
          <th scope="col">Ends</th><th scope="col">Actions</th></tr></thead>
        <tbody>{items.map((auction) => {
          const modern = Number.isSafeInteger(auction.version);
          const canCancel = modern && ["active", "scheduled"].includes(auction.status) && (admin || auction.bidCount === 0);
          const canRepublish = !admin && modern && !auction.successorRunId && ["settled", "cancelled"].includes(auction.status);
          return <tr key={auction._id}>
            <td className="min-w-36"><div className="flex min-w-0 items-center gap-2">
              <div className="hidden size-10 shrink-0 overflow-hidden rounded-md sm:block"><ProductImage src={auction.image?.url} alt="" /></div>
              <div><LotLink id={auction._id} title={auction.title} managed />
                <p className="muted-copy">{auction.category}</p></div></div></td>
            <td><AuctionBadge auction={auction} /></td><td>{bidPrice(auction)}</td><td>{auction.bidCount ?? "Unavailable"}</td>
            <td>{dateTime(auction.endsAt)}</td>
            <td><div className="flex flex-wrap gap-2">
              <Link className={buttonClass("outline")} to={`/auction/details/${auction._id}`}>Inspect</Link>
              {canCancel && <LotAction auction={auction} admin={admin} mode="cancel" />}
              {canRepublish && <LotAction auction={auction} mode="republish" />}
            </div></td>
          </tr>;
        })}</tbody>
      </Table> : <State compact title="No auctions match this view" />}
      <PageControls page={page} setPage={setPage} />
    </>}</QueryState>
  </div>;
}
ManagedLots.propTypes = { admin: PropTypes.bool };
