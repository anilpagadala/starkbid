import { Link } from "react-router-dom";
import { Button } from "@/components/ui/controls";
import { RequestFeedback } from "@/components/common/FormFields";
import { AuthHeading } from "@/features/auth/AuthParts";
import { useEmailToken } from "@/features/auth/useEmailToken";
import { useAccountAction, useSession } from "@/features/auth/session";

export default function VerifyEmail() {
  const token = useEmailToken();
  const { data: user, isPending } = useSession();
  const verify = useAccountAction("post", "/user/email/verify", true);
  return <section className="editorial-card p-5 sm:p-8">
    <AuthHeading title="Verify your new email" description="Confirm the address while signed in to the account that requested the change." />
    {verify.isSuccess ? <><RequestFeedback success={verify.data.message} /><Link to="/me" className="text-link mt-4 inline-block">Account settings</Link></> :
      !token ? <p role="alert" className="text-destructive">This verification link is missing or invalid.</p> :
        isPending ? <p role="status">Checking your session…</p> :
          user ? <div className="grid gap-4">
            <RequestFeedback error={verify.error} />
            <Button onClick={() => verify.mutate({ token })} disabled={verify.isPending}>Verify email</Button>
          </div> : <p className="muted-copy"><Link className="text-link" to="/login">Sign in</Link> with your current email, then reopen the verification link.</p>}
  </section>;
}
