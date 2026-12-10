import { useId, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import PropTypes from "prop-types";
import { Button, Input } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import api, { apiErrorMessage, apiStatus } from "@/lib/api";
import { displayMoney, minorUnits } from "./presentation";

const schema = z.object({ amount: z.string().trim().refine(minorUnits, "Enter a positive amount with up to two decimal places.") });
const rupees = (minor) => displayMoney({ minor, currency: "INR" });

export function BidForm({ id, actorId, minimum, blocked }) {
  const field = useId();
  const client = useQueryClient();
  const attempt = useRef(null);
  const submitLock = useRef(false);
  const reviewButton = useRef(null);
  const [review, setReview] = useState(null);
  const { register, reset, handleSubmit, setError, formState: { errors } } = useForm({ resolver: zodResolver(schema) });
  const mutation = useMutation({
    mutationFn: async ({ amount, key }) => (await api.post(`/bid/place/${id}`, { amount }, { headers: { "Idempotency-Key": key } })).data,
  });

  function checkAmount({ amount }) {
    if (minorUnits(amount) < minimum) {
      setError("amount", { message: `The minimum bid is ${rupees(minimum)}.` }, { shouldFocus: true });
      return;
    }
    mutation.reset();
    setReview(amount);
  }

  async function confirm() {
    if (!review || blocked || submitLock.current) return;
    if (minorUnits(review) < minimum) {
      setError("amount", { message: `The minimum bid rose to ${rupees(minimum)}. Review your amount and try again.` });
      setReview(null);
      return;
    }
    const identity = JSON.stringify([id, actorId, minorUnits(review)]);
    attempt.current = attempt.current?.identity === identity ? attempt.current : { identity, key: crypto.randomUUID() };
    submitLock.current = true;
    setReview(null);
    try {
      await mutation.mutateAsync({ amount: review, key: attempt.current.key });
      attempt.current = null;
      reset();
    } catch (error) {
      const status = apiStatus(error);
      if (status && status < 500) attempt.current = null;
    } finally {
      submitLock.current = false;
      void client.invalidateQueries({ queryKey: ["snapshot", id] }, { cancelRefetch: false });
    }
  }

  return <div className="space-y-3">
    <form className="grid gap-2" onSubmit={handleSubmit(checkAmount)} noValidate>
      <label className="text-sm font-semibold" htmlFor={field}>Your bid (₹)</label>
      <Input id={field} inputMode="decimal" maxLength={20} autoComplete="off" aria-invalid={Boolean(errors.amount)}
        aria-describedby={errors.amount ? `${field}-error` : `${field}-hint`} {...register("amount")} />
      <p id={`${field}-hint`} className="muted-copy">Minimum next bid {rupees(minimum)}</p>
      {errors.amount && <p id={`${field}-error`} className="text-sm text-destructive" role="alert">{errors.amount.message}</p>}
      <Button ref={reviewButton} type="submit" disabled={blocked || mutation.isPending}>{mutation.isPending ? "Submitting…" : "Review bid"}</Button>
    </form>
    <Dialog open={Boolean(review)} onOpenChange={(open) => { if (!open) setReview(null); }} title="Confirm your bid"
      description={review ? `Submit a bid of ${rupees(minorUnits(review))} for this auction?` : undefined}
      restoreFocus={reviewButton}>
      {review && minorUnits(review) < minimum && <p className="mb-3 text-sm text-destructive" role="alert">The current minimum is {rupees(minimum)}.</p>}
      <Button onClick={confirm} disabled={blocked || mutation.isPending}>Confirm bid</Button>
    </Dialog>
    {mutation.isSuccess && <p className="text-sm font-semibold text-primary" role="status">Bid accepted.</p>}
    {mutation.isError && <p className="text-sm text-destructive" role="alert">{apiErrorMessage(mutation.error, "Could not submit your bid. Try again.")}</p>}
  </div>;
}
BidForm.propTypes = { id: PropTypes.string.isRequired, actorId: PropTypes.string.isRequired, minimum: PropTypes.number.isRequired, blocked: PropTypes.bool };
