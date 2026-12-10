import { useRef, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import PropTypes from "prop-types";
import { Button, Table } from "@/components/ui/controls";
import { FormField, ImageField, RequestFeedback } from "@/components/common/FormFields";
import { State } from "@/components/common/States";
import { AccountHeading, FilterControls, MetricGrid, PageControls, QueryState } from "@/features/account/DashboardParts";
import { useListFilters } from "@/features/account/listFilters";
import { dateTime, inrPaise, proofStatuses } from "@/features/account/presentation";
import { ProofStatus } from "@/features/account/ProofStatus";
import { useAccountMutation, useAccountQuery } from "@/features/account/requests";
import { useAccountUpdates } from "@/features/account/useAccountUpdates";
import { singleImage } from "@/features/auth/schemas";
import { useSession } from "@/features/auth/session";
import { minorUnits } from "@/features/market/presentation";
import api from "@/lib/api";

const schema = z.object({
  amount: z.string().trim().refine(minorUnits, "Enter a positive rupee amount with up to two decimal places."),
  comment: z.string().trim().max(2000), proof: singleImage,
});

function ProofForm({ balance }) {
  const attempt = useRef(null);
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { amount: "", comment: "" } });
  const upload = useAccountMutation(({ body, key }) => api.post("/commission/proof", body, { headers: { "Idempotency-Key": key } }),
    { scopes: ["commission-proofs", "commission-overview", "commission-settlements"], silent: true });

  function submit({ amount, comment, proof }) {
    if (balance.outstandingMinor > 0 && minorUnits(amount) > balance.outstandingMinor) {
      form.setError("amount", { message: "The amount exceeds your unpaid commission balance." }, { shouldFocus: true });
      return;
    }
    const [image] = proof;
    const prior = attempt.current;
    if (!prior || prior.image !== image || prior.amount !== amount || prior.comment !== comment) {
      attempt.current = { image, amount, comment, key: crypto.randomUUID() };
    }
    const body = new FormData();
    body.append("amount", amount);
    body.append("comment", comment);
    body.append("proof", image);
    upload.mutate({ body, key: attempt.current.key }, { onSuccess(result) {
      if (result.data.commissionProof) {
        form.reset();
        attempt.current = null;
      }
    } });
  }

  return <section className="editorial-card space-y-3 p-4 sm:p-6">
    <h2 className="section-title">Submit commission proof</h2>
    {balance.outstandingMinor <= 0 && balance.legacyBalance <= 0 ? <p className="muted-copy">You have no unpaid commission.</p> :
      <FormProvider {...form}><form className="grid gap-3" noValidate onSubmit={form.handleSubmit(submit)}>
        <FormField name="amount" label="Payment amount (INR)" inputMode="decimal" />
        <ImageField name="proof" label="Payment proof image" />
        <FormField name="comment" label="Payment comment (optional)" type="textarea" maxLength={2000} />
        <RequestFeedback error={upload.error} success={upload.data?.data.message} />
        <Button type="submit" className="justify-self-start" disabled={upload.isPending}>{upload.isPending ? "Submitting…" : "Submit payment proof"}</Button>
      </form></FormProvider>}
  </section>;
}
ProofForm.propTypes = { balance: PropTypes.object.isRequired };

const scopes = ["commission-overview", "commission-proofs", "commission-settlements"];

export default function SubmitCommission() {
  const { data: user } = useSession();
  const { filters, update, setPage, queryString } = useListFilters(proofStatuses);
  const balance = useAccountQuery("commission-overview", "/commission/overview", (data) => data.overview, true, { refetchInterval: 20000 });
  const proofs = useAccountQuery("commission-proofs", `/commission/history?${queryString}`, undefined, true, { refetchInterval: 20000 });
  const [settlementPage, setSettlementPage] = useState(1);
  const ledger = useAccountQuery("commission-settlements", `/commission/settlements?page=${settlementPage}&limit=8`, undefined, true, { refetchInterval: 20000 });
  useAccountUpdates(user?._id, scopes);
  return <div className="space-y-5">
    <AccountHeading title="Commission management" description="Review assessed fees, submit payment proof, and follow settlements." />
    <QueryState query={balance} label="commission totals">{(data) => <>
      <MetricGrid metrics={[
        { title: "Outstanding", value: inrPaise(data.outstandingMinor) },
        { title: "Total assessed", value: inrPaise(data.assessedMinor) },
        { title: "Total settled", value: inrPaise(data.settledMinor) },
      ]} />
      {data.legacyBalance > 0 && <p className="editorial-card p-3 muted-copy">A legacy balance is recorded separately and requires reconciliation.</p>}
      <ProofForm balance={data} />
    </>}</QueryState>
    <section className="space-y-3">
      <h2 className="section-title">Commission proof history</h2>
      <FilterControls filters={filters} update={update} statuses={proofStatuses} />
      <QueryState query={proofs} label="proof history">{({ items, page }) => <>
        {items.length ? <Table aria-label="Payment proof history">
          <thead><tr><th scope="col">Submitted</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">Review</th></tr></thead>
          <tbody>{items.map((proof) => <tr key={proof._id}>
            <td>{dateTime(proof.uploadedAt)}</td><td>{proof.currency ? inrPaise(proof.amountMinor) : `${proof.amount} (legacy)`}</td>
            <td><ProofStatus status={proof.status} /></td>
            <td className="max-w-56 whitespace-normal break-words">{proof.reviewReason || (proof.settledAt ? dateTime(proof.settledAt) : "—")}</td>
          </tr>)}</tbody>
        </Table> : <State compact title="No payment proofs in this view" />}
        <PageControls page={page} setPage={setPage} />
      </>}</QueryState>
    </section>
    <section className="space-y-3">
      <h2 className="section-title">Settlement history</h2>
      <QueryState query={ledger} label="settlements">{({ items, page }) => <>
        {items.length ? <Table aria-label="Immutable settlements">
          <thead><tr><th scope="col">Settled date</th><th scope="col">Amount applied</th><th scope="col">Proof</th></tr></thead>
          <tbody>{items.map((item) => <tr key={item._id}><td>{dateTime(item.createdAt)}</td><td>{inrPaise(item.amountMinor)}</td>
            <td className="font-mono text-xs">{item.proofId}</td></tr>)}</tbody>
        </Table> : <State compact title="No settlements on this page" />}
        <PageControls page={page} setPage={setSettlementPage} />
      </>}</QueryState>
    </section>
  </div>;
}
