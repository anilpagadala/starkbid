import { Link, Navigate, useLocation } from "react-router-dom";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/controls";
import { FormField, RequestFeedback } from "@/components/common/FormFields";
import { AuthHeading } from "@/features/auth/AuthParts";
import { loginSchema } from "@/features/auth/schemas";
import { useSession, useSessionAction, returnPath, roleHome } from "@/features/auth/session";

export default function Login() {
  const session = useSession();
  const login = useSessionAction("login");
  const { state } = useLocation();
  const form = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });
  if (session.data) return <Navigate to={returnPath(state, roleHome(session.data))} replace />;
  return <section className="editorial-card p-5 sm:p-8">
    <AuthHeading title="Sign in to StarkBid" description="Access your bids, auctions, and account." />
    <FormProvider {...form}>
      <form className="grid gap-4" onSubmit={form.handleSubmit((values) => login.mutate(values))} noValidate>
        <FormField name="email" label="Email" type="email" autoComplete="email" />
        <FormField name="password" label="Password" type="password" autoComplete="current-password" />
        <Link to="/forgot-password" className="text-link justify-self-end text-sm">Forgot password?</Link>
        <RequestFeedback error={login.error} />
        <Button type="submit" disabled={session.isPending || login.isPending}>{login.isPending ? "Signing in…" : "Login"}</Button>
      </form>
    </FormProvider>
    <p className="mt-5 muted-copy">New to StarkBid? <Link className="text-link" to="/sign-up" state={state}>Create an account</Link></p>
  </section>;
}
