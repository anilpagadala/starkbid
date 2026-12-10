import { Link, Navigate, useLocation } from "react-router-dom";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/controls";
import { FormField, ImageField, RequestFeedback } from "@/components/common/FormFields";
import { PhoneField } from "@/features/auth/PhoneField";
import { AuthHeading, RegistrationPayout } from "@/features/auth/AuthParts";
import { registrationSchema } from "@/features/auth/schemas";
import { returnPath, roleHome, useSession, useSessionAction } from "@/features/auth/session";

const roles = [["Bidder", "Bidder"], ["Auctioneer", "Auctioneer"]];

export default function SignUp() {
  const { data: user, isPending } = useSession();
  const registration = useSessionAction("register");
  const { state } = useLocation();
  const form = useForm({ resolver: zodResolver(registrationSchema), defaultValues: { role: "Bidder", phone: "" } });
  if (user) return <Navigate to={returnPath(state, roleHome(user))} replace />;
  function submit({ profileImage, ...values }) {
    const body = new FormData();
    for (const [key, value] of Object.entries(values)) {
      if (key !== "confirmation") body.append(key, value);
    }
    if (profileImage?.length) body.append("profileImage", profileImage[0]);
    registration.mutate(body);
  }
  return <section className="editorial-card p-5 sm:p-8">
    <AuthHeading title="Create your account" description="Choose how you’ll use the marketplace." />
    <FormProvider {...form}>
      <form className="grid gap-4" onSubmit={form.handleSubmit(submit)} noValidate>
        <FormField name="role" label="Account role" options={roles} />
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <FormField name="userName" label="Full name" autoComplete="name" />
          <FormField name="email" label="Email" type="email" autoComplete="email" />
          <PhoneField defaultCountry="IN" />
          <FormField name="address" label="Address" autoComplete="street-address" />
          <FormField name="password" label="Password" type="password" autoComplete="new-password" />
          <FormField name="confirmation" label="Confirm password" type="password" autoComplete="new-password" />
        </div>
        <ImageField name="profileImage" label="Profile image (optional)" />
        <RegistrationPayout />
        <RequestFeedback error={registration.error} />
        <Button type="submit" disabled={isPending || registration.isPending}>{registration.isPending ? "Creating account…" : "Create account"}</Button>
      </form>
    </FormProvider>
    <p className="mt-5 muted-copy">Already registered? <Link className="text-link" to="/login" state={state}>Sign in</Link></p>
  </section>;
}
