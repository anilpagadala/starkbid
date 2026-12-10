import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import api from "@/lib/api";
import { Button } from "@/components/ui/controls";
import { FormField, RequestFeedback } from "@/components/common/FormFields";
import { AuthHeading } from "@/features/auth/AuthParts";
import { emailSchema } from "@/features/auth/schemas";

const schema = z.object({ email: emailSchema });

export default function ForgotPassword() {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { email: "" } });
  const request = useMutation({ mutationFn: (body) => api.post("/user/password/forgot", body) });
  return <section className="editorial-card p-5 sm:p-8">
    <AuthHeading title="Reset your password" description="Enter the email address you use for StarkBid." />
    {request.isSuccess ? <RequestFeedback success="If the account can be recovered, a reset link will be sent to the registered email address." /> :
      <FormProvider {...form}>
        <form className="grid gap-4" onSubmit={form.handleSubmit((values) => request.mutate(values))} noValidate>
          <FormField name="email" label="Email" type="email" autoComplete="email" />
          <RequestFeedback error={request.error} />
          <Button type="submit" disabled={request.isPending}>{request.isPending ? "Requesting link…" : "Send reset link"}</Button>
        </form>
      </FormProvider>}
    <Link to="/login" className="text-link mt-5 inline-block text-sm">Back to sign in</Link>
  </section>;
}
