import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import PropTypes from "prop-types";
import { Button, Table } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { FormField, RequestFeedback } from "@/components/common/FormFields";
import { State } from "@/components/common/States";
import { AccountHeading, FilterControls, PageControls, QueryState } from "@/features/account/DashboardParts";
import { useListFilters } from "@/features/account/listFilters";
import { dateTime, inrPaise, proofStatuses } from "@/features/account/presentation";
import { ProofStatus } from "@/features/account/ProofStatus";
import { useAccountQuery, useAccountMutation } from "@/features/account/requests";
import api, { proofMediaUrl } from "@/lib/api";

const reviewSchema = z.object({ reason: z.string().trim().max(500) });

function ProofReview({ proof, done }) {
  const [decision, setDecision] = useState(null);
  const form = useForm({ resolver: zodResolver(reviewSchema), defaultValues: { reason: "" } });
  const review = useAccountMutation((body) => api.put(`/superadmin/paymentproof/status/update/${proof._id}`, body),
    { scopes: ["admin-proofs", "admin-proof", "admin-overview"], silent: true });

  if (!proof.engineEligible || proof.status !== "Pending") return <p className="muted-copy">{proof.engineEligible ? "This record is read-only." : "Legacy proof requires reconciliation."}</p>;
  return <div className="grid gap-3 border-t pt-4">
    {decision ? <FormProvider {...form}><form className="grid gap-3" noValidate onSubmit={form.handleSubmit(({ reason }) => {
      if (decision === "Rejected" && !reason) {
        form.setError("reason", { message: "Record a rejection reason." }, { shouldFocus: true });
        return;
      }
      review.mutate({ status: decision, ...(reason && { reason }) }, { onSuccess: done });
    })}>
      <p className="font-semibold">{decision === "Approved" ? "Confirm approval for the submitted amount" : "Confirm rejection"}</p>
      {decision === "Rejected" && <FormField name="reason" label="Rejection reason" type="textarea" maxLength={500} />}
      <RequestFeedback error={review.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant={decision === "Rejected" ? "danger" : "primary"} disabled={review.isPending}>{review.isPending ? "Saving…" : decision === "Rejected" ? "Confirm rejection" : "Confirm approval"}</Button>
        <Button variant="outline" disabled={review.isPending} onClick={() => { setDecision(null); form.reset(); review.reset(); }}>Back</Button>
      </div>
    </form></FormProvider> :
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setDecision("Approved")}>Approve proof</Button>
        <Button variant="danger" onClick={() => setDecision("Rejected")}>Reject proof</Button>
      </div>}
  </div>;
}
ProofReview.propTypes = { proof: PropTypes.object.isRequired, done: PropTypes.func.isRequired };

const amount = (proof) => proof.currency === "INR" ? inrPaise(proof.amountMinor) : `${proof.amount ?? "Unavailable"} (legacy)`;

function ProofInspector({ entry }) {
  const [open, setOpen] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const query = useAccountQuery("admin-proof", `/superadmin/paymentproof/${entry._id}`, (data) => data.paymentProofDetail, open);
  return <Dialog wide side title="Proof inspection" open={open} onOpenChange={(value) => { setOpen(value); setMediaError(false); }}
    trigger={<Button variant="outline">Inspect</Button>}>
    <QueryState query={query} label="proof details">{(proof) => <div className="grid gap-4">
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div className="min-w-0"><dt className="muted-copy">Seller</dt><dd className="break-all">{proof.sellerName || proof.userId}</dd></div>
        <div><dt className="muted-copy">Amount submitted</dt><dd>{amount(proof)}</dd></div>
        <div><dt className="muted-copy">Outstanding balance</dt><dd>{inrPaise(proof.balanceMinor)}</dd></div>
        <div><dt className="muted-copy">Status</dt><dd><ProofStatus status={proof.status} /></dd></div>
        {proof.settledAt && <div><dt className="muted-copy">Settled at</dt><dd>{dateTime(proof.settledAt)}</dd></div>}
      </dl>
      {proof.comment && <p className="whitespace-pre-line break-words muted-copy">{proof.comment}</p>}
      {proof.reviewReason && <p className="break-words muted-copy">Review reason: {proof.reviewReason}</p>}
      {proof.mediaAvailable ? <>
        {mediaError ? <p role="alert" className="muted-copy">The authenticated preview could not be loaded.</p> :
          <img src={proofMediaUrl(proof._id)} alt="Submitted payment proof" onError={() => setMediaError(true)}
            className="max-h-60 w-full rounded-lg border bg-secondary object-contain" />}
        <a className="text-link text-sm" target="_blank" rel="noopener noreferrer" href={proofMediaUrl(proof._id)}>Open protected proof</a>
      </> : <p className="muted-copy">This record has no private preview.</p>}
      <ProofReview proof={proof} done={() => setOpen(false)} />
    </div>}</QueryState>
  </Dialog>;
}
ProofInspector.propTypes = { entry: PropTypes.object.isRequired };

export default function AdminProofs() {
  const { filters, update, setPage, queryString } = useListFilters(proofStatuses);
  const query = useAccountQuery("admin-proofs", `/superadmin/paymentproofs?${queryString}`, undefined, true, { refetchInterval: 15000 });
  return <div className="space-y-5">
    <AccountHeading title="Commission proof review" description="Inspect authenticated proof images and record review decisions." />
    <FilterControls filters={filters} update={update} statuses={proofStatuses} />
    <QueryState query={query} label="commission proof list">{({ items, page }) => <>
      {items.length ? <Table aria-label="Commission proofs">
        <thead><tr><th scope="col">Seller</th><th scope="col">Amount</th><th scope="col">Submitted</th><th scope="col">Status</th><th scope="col">Review</th></tr></thead>
        <tbody>{items.map((entry) => <tr key={entry._id}><td>{entry.sellerName || entry.userId}</td><td>{amount(entry)}</td>
          <td>{dateTime(entry.uploadedAt)}</td><td><ProofStatus status={entry.status} /></td><td><ProofInspector entry={entry} /></td></tr>)}</tbody>
      </Table> : <State compact title="No proofs match this view" />}
      <PageControls page={page} setPage={setPage} />
    </>}</QueryState>
  </div>;
}
