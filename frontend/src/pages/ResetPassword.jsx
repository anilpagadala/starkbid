import { useQueryClient, useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import api from "@/lib/api";
import { Button } from "@/components/ui/controls";
import { FormField, RequestFeedback } from "@/components/common/FormFields";
import { AuthHeading } from "@/features/auth/AuthParts";
import { confirmIssue, matchesPassword, password } from "@/features/auth/schemas";
import { useEmailToken } from "@/features/auth/useEmailToken";

const schema = z.object({ password, confirmation: z.string() }).refine(matchesPassword, confirmIssue);

export default function ResetPassword() {
  const token = useEmailToken();
  const client = useQueryClient();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { password: "", confirmation: "" } });
  const reset = useMutation({
    mutationFn: (value) => api.post("/user/password/reset", { password: value, token }),
    async onSuccess() {
      await client.cancelQueries({ queryKey: ["session"] });
      client.setQueryData(["session"], null);
      client.removeQueries({ queryKey: ["private"] });
      form.reset();
    },
  });
  return <section className="editorial-card p-5 sm:p-8">
    <AuthHeading title="Set new password" description="Choose a new password for your StarkBid account." />
    {reset.isSuccess ? <RequestFeedback success="Password reset. Sign in using your new password." /> :
      token ? <FormProvider {...form}>
        <form className="grid gap-4" onSubmit={form.handleSubmit(({ password: value }) => reset.mutate(value))} noValidate>
          <FormField name="password" label="New password" type="password" autoComplete="new-password" />
          <FormField name="confirmation" label="Confirm password" type="password" autoComplete="new-password" />
          <RequestFeedback error={reset.error} />
          <Button type="submit" disabled={reset.isPending}>{reset.isPending ? "Resetting password…" : "Reset password"}</Button>
        </form>
      </FormProvider> : <p role="alert" className="text-destructive">This reset link is missing or invalid.</p>}
    <div className="mt-5 flex flex-wrap gap-4 text-sm">
      <Link to="/login" className="text-link">Back to sign in</Link>
      {!reset.isSuccess && <Link to="/forgot-password" className="text-link">Request a new link</Link>}
    </div>
  </section>;
}
