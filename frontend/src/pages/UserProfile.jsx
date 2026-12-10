import { Link } from "react-router-dom";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import PropTypes from "prop-types";
import { Avatar } from "@/components/common/Avatar";
import { Button } from "@/components/ui/controls";
import { FormField, ImageField, RequestFeedback } from "@/components/common/FormFields";
import { AccountHeading } from "@/features/account/DashboardParts";
import { dateTime } from "@/features/account/presentation";
import { PhoneField } from "@/features/auth/PhoneField";
import { PayoutFields } from "@/features/auth/AuthParts";
import { useAccountAction, useSession } from "@/features/auth/session";
import { confirmIssue, currentPassword, emailSchema, matchesPassword, password, payoutFields, phoneSchema, profileFields, singleImage } from "@/features/auth/schemas";

const profile = (previous) => z.object({ ...profileFields, phone: z.literal(previous).or(phoneSchema) });
const avatar = z.object({ profileImage: singleImage });
const updateEmail = z.object({ email: emailSchema, currentPassword });
const updatePayout = z.object({ ...payoutFields, currentPassword });
const passwordChange = z.object({ password, confirmation: z.string(), currentPassword }).refine(matchesPassword, confirmIssue);
const sessionChange = z.object({ currentPassword });

function AccountForm({ title, schema, initial, action, submitLabel, children }) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: initial });
  return <section className="editorial-card min-w-0 space-y-4 p-4 sm:p-6">
    <h2 className="section-title">{title}</h2>
    <FormProvider {...form}><form className="grid gap-3" noValidate onSubmit={form.handleSubmit((values) => {
      const input = Object.fromEntries(Object.entries(values).filter(([name]) => name !== "confirmation" && (name !== "phone" || values[name] !== initial[name])));
      action.mutate(input, { onSuccess: () => {
        form.reset({ ...values, ...("currentPassword" in values && { currentPassword: "" }),
          ...("confirmation" in values && { confirmation: "", password: "" }) });
      } });
    })}>
      {children}
      <RequestFeedback error={action.error} success={action.data?.message ?? (action.isSuccess ? "Changes saved." : undefined)} />
      <Button type="submit" className="justify-self-start" disabled={action.isPending}>{action.isPending ? "Saving…" : submitLabel}</Button>
    </form></FormProvider>
  </section>;
}
AccountForm.propTypes = { title: PropTypes.string.isRequired, schema: PropTypes.object.isRequired, initial: PropTypes.object.isRequired,
  action: PropTypes.object.isRequired, submitLabel: PropTypes.string.isRequired, children: PropTypes.node };

const reauth = <FormField name="currentPassword" label="Current password" type="password" autoComplete="current-password" />;

export default function UserProfile() {
  const { data: user } = useSession();
  const profileAction = useAccountAction("patch", "/user/me");
  const avatarAction = useAccountAction("patch", "/user/me/image");
  const removeAvatar = useAccountAction("delete", "/user/me/image");
  const imageForm = useForm({ resolver: zodResolver(avatar) });
  const emailAction = useAccountAction("post", "/user/email/change");
  const payoutAction = useAccountAction("patch", "/user/me/payout", true);
  const passwordAction = useAccountAction("post", "/user/password/change", "end");
  const sessionAction = useAccountAction("post", "/user/sessions/revoke-others", true);
  if (!user) return null;
  const payout = user.paymentMethods;
  return <div className="space-y-5">
    <AccountHeading title="Profile & account settings" description="Manage your personal information and account security." />
    <section className="editorial-card flex min-w-0 flex-wrap items-center gap-4 p-4 sm:p-6">
      <Avatar name={user.userName} src={user.profileImage?.url} className="size-16 text-xl" />
      <div className="min-w-0"><h2 className="break-words text-xl font-bold">{user.userName}</h2>
        <p className="break-all muted-copy">{user.email}</p><p className="muted-copy">{user.role}</p></div>
    </section>
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-2">
      <section className="editorial-card space-y-4 p-4 sm:p-6">
        <h2 className="section-title">Profile image</h2>
        <FormProvider {...imageForm}><form className="grid gap-3" noValidate onSubmit={imageForm.handleSubmit(({ profileImage }) => {
          const body = new FormData();
          body.append("profileImage", profileImage[0]);
          avatarAction.mutate(body, { onSuccess: () => imageForm.reset() });
        })}>
          <ImageField name="profileImage" label="New profile image" />
          <RequestFeedback error={avatarAction.error} success={avatarAction.data?.message} />
          <Button type="submit" className="justify-self-start" disabled={avatarAction.isPending || removeAvatar.isPending}>Update profile image</Button>
        </form></FormProvider>
        {user.profileImage?.url && <Button variant="outline" disabled={avatarAction.isPending || removeAvatar.isPending}
          onClick={() => { avatarAction.reset(); removeAvatar.mutate(undefined, { onSuccess: () => imageForm.reset() }); }}>
          Remove profile image
        </Button>}
        <RequestFeedback error={removeAvatar.error} success={removeAvatar.data?.message} />
      </section>
      <AccountForm title="Personal information" schema={profile(user.phone ?? "")} action={profileAction} submitLabel="Save personal information"
        initial={{ userName: user.userName ?? "", phone: user.phone ?? "", address: user.address ?? "" }}>
        <FormField name="userName" label="Full name" autoComplete="name" />
        <PhoneField />
        <FormField name="address" label="Address" type="textarea" autoComplete="street-address" />
      </AccountForm>
      <AccountForm title="Change email" schema={updateEmail} action={emailAction} submitLabel="Send verification link"
        initial={{ email: "", currentPassword: "" }}>
        <p className="muted-copy">Your current email stays active until you verify the new address.</p>
        <FormField name="email" label="New email" type="email" autoComplete="email" />
        {reauth}
      </AccountForm>
      {user.role === "Auctioneer" && <AccountForm title="Seller payment information" schema={updatePayout} action={payoutAction} submitLabel="Save payment details"
        initial={{ bankName: payout?.bankTransfer?.bankName ?? "", bankAccountName: payout?.bankTransfer?.bankAccountName ?? "",
          bankAccountNumber: payout?.bankTransfer?.bankAccountNumber ?? "", paypalEmail: payout?.paypal?.paypalEmail ?? "",
          easypaisaAccountNumber: String(payout?.easypaisa?.easypaisaAccountNumber ?? ""), currentPassword: "" }}>
        <PayoutFields />{reauth}
        <p className="muted-copy">Saving payment details signs out your other sessions.</p>
      </AccountForm>}
      <AccountForm title="Change password" schema={passwordChange} action={passwordAction} submitLabel="Change password"
        initial={{ currentPassword: "", password: "", confirmation: "" }}>
        {reauth}
        <FormField name="password" label="New password" type="password" autoComplete="new-password" />
        <FormField name="confirmation" label="Confirm password" type="password" autoComplete="new-password" />
        <p className="muted-copy">Changing your password signs you out on all devices.</p>
      </AccountForm>
      <AccountForm title="Sessions" schema={sessionChange} action={sessionAction} submitLabel="Sign out other sessions" initial={{ currentPassword: "" }}>
        <p className="muted-copy">Current session expires {dateTime(user.sessionExpiresAt)}.</p>
        {reauth}
        <Link className="text-link text-sm" to="/forgot-password">Reset a forgotten password</Link>
      </AccountForm>
    </div>
  </div>;
}
