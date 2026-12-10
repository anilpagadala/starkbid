import { AlertCircle, Ban, CircleHelp, Clock, PackageSearch, RotateCw } from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import { Link, useLocation } from "react-router-dom";
import PropTypes from "prop-types";
import { Button, Skeleton } from "@/components/ui/controls";
import { buttonClass } from "@/components/ui/buttonStyles";
import { cn } from "@/lib/utils";

export function Reveal({ children, className }) {
  const reduce = useReducedMotion();
  return <m.div className={className} initial={reduce ? false : { opacity: 0, y: 8 }}
    whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .1 }} transition={{ duration: reduce ? 0 : .24 }}>
    {children}
  </m.div>;
}
Reveal.propTypes = { children: PropTypes.node, className: PropTypes.string };

export function CardSkeletons({ count = 3, className }) {
  return <div className={cn("grid gap-5 sm:grid-cols-2 xl:grid-cols-3", className)} role="status" aria-label="Loading auctions">
    {Array.from({ length: count }, (_, index) => <div key={index} className="editorial-card overflow-hidden">
      <Skeleton className="aspect-[4/3] rounded-none" />
      <div className="space-y-3 p-4"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /></div>
    </div>)}
  </div>;
}
CardSkeletons.propTypes = { count: PropTypes.number, className: PropTypes.string };

const stateIcons = { empty: PackageSearch, error: AlertCircle, forbidden: Ban, missing: CircleHelp, expired: Clock };
export function State({ kind = "empty", title, text, retry, children, compact = false }) {
  const Icon = stateIcons[kind] || stateIcons.empty;
  return <section className={cn("editorial-card grid justify-items-center gap-3 p-5 text-center", compact ? "py-8" : "py-14 sm:py-20")}
    role={kind === "error" ? "alert" : undefined}>
    <div className="grid size-12 place-items-center rounded-xl bg-secondary text-primary"><Icon size={24} aria-hidden="true" /></div>
    {compact ? <h3 className="section-title">{title}</h3> : <h1 className="section-title">{title}</h1>}
    {text && <p className="max-w-md muted-copy">{text}</p>}
    {retry && <Button variant="outline" onClick={retry}><RotateCw size={15} /> Try again</Button>}
    {children}
  </section>;
}
State.propTypes = {
  kind: PropTypes.string, title: PropTypes.string.isRequired, text: PropTypes.string, retry: PropTypes.func,
  children: PropTypes.node, compact: PropTypes.bool,
};

export function StatusPage({ kind, retry }) {
  const { state } = useLocation();
  const variants = {
    missing: ["Page not found", "The page may have moved or the link may be incomplete."],
    forbidden: ["Access denied", "Your account does not have permission to open this page."],
    expired: ["Please sign in again", "Your StarkBid session has expired."],
    error: ["Something went wrong", "Please try again in a moment."],
  };
  const [title, text] = variants[kind];
  return <div className="shell section-space"><State kind={kind} title={title} text={text} retry={retry}>
    <Link className={buttonClass()} to={kind === "expired" ? "/login" : "/"} state={kind === "expired" ? state : undefined}>{kind === "expired" ? "Sign in" : "Back to home"}</Link>
  </State></div>;
}
StatusPage.propTypes = { kind: PropTypes.oneOf(["missing", "forbidden", "expired", "error"]).isRequired, retry: PropTypes.func };

export function LoadingPage() {
  return <div className="shell section-space" role="status"><span className="sr-only">Loading page</span><CardSkeletons /></div>;
}
