import { Suspense, useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { BarChart3, FileCheck2, Gavel, LayoutDashboard, LogOut, PanelLeftClose, PanelLeftOpen, UserRound } from "lucide-react";
import PropTypes from "prop-types";
import { Brand, Navigation, ThemeToggle } from "./Navigation";
import { roleLinks } from "./links";
import { LoadingPage } from "@/components/common/States";
import { Button } from "@/components/ui/controls";
import { apiErrorMessage } from "@/lib/api";
import { useSession, useSessionAction } from "@/features/auth/session";

const footerGroups = [
  ["Marketplace", [["/auctions", "Explore auctions"], ["/leaderboard", "Leaderboard"], ["/how-it-works-info", "How it works"]]],
  ["Company", [["/about", "About StarkBid"], ["/contact", "Contact"]]],
  ["Accounts", [["/login", "Sign in"], ["/sign-up", "Create an account"], ["/create-auction", "Start selling"]]],
];

function Footer() {
  return <footer className="mt-auto border-t bg-card">
    <div className="shell grid grid-cols-2 gap-7 py-10 md:grid-cols-4">
      <div className="col-span-2 space-y-3 md:col-span-1"><Brand /><p className="muted-copy">A marketplace for collectors, enthusiasts and auctioneers.</p></div>
      {footerGroups.map(([group, links]) => <div key={group} className="space-y-2">
        <h2 className="text-sm font-bold">{group}</h2>
        {links.map(([url, label]) => <Link to={url} className="block w-fit muted-copy hover:text-primary hover:underline" key={url}>{label}</Link>)}
      </div>)}
    </div>
    <div className="border-t"><p className="shell py-4 muted-copy">© {new Date().getFullYear()} StarkBid</p></div>
  </footer>;
}

export function PublicLayout() {
  return <div className="flex min-h-dvh flex-col">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <Navigation />
    <main id="main-content" className="min-w-0 flex-1" tabIndex={-1}><Suspense fallback={<LoadingPage />}><Outlet /></Suspense></main>
    <Footer />
  </div>;
}

const adminIcons = { "/dashboard": LayoutDashboard, "/dashboard/auctions": Gavel,
  "/dashboard/proofs": FileCheck2, "/dashboard/analytics": BarChart3, "/me": UserRound };

export function AuthLayout() {
  return <div className="min-h-dvh">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="border-b bg-card"><div className="shell flex h-16 items-center justify-between"><Brand /><ThemeToggle /></div></header>
    <div className="shell grid items-start gap-8 py-8 lg:grid-cols-2 lg:py-12">
      <img className="hidden max-h-[40rem] w-full rounded-xl object-cover lg:block" src="/editorial/hero-watch.webp"
        alt="A mechanical wristwatch photographed for the StarkBid collection" />
      <main id="main-content" className="min-w-0" tabIndex={-1}><Suspense fallback={<LoadingPage />}><Outlet /></Suspense></main>
    </div>
  </div>;
}

export function AccountLayout({ admin: explicitAdmin }) {
  const { data: user } = useSession();
  const admin = explicitAdmin ?? (user?.role === "Super Admin");
  const [collapsed, setCollapsed] = useState(false);
  const logout = useSessionAction("logout");
  return <div className="min-h-dvh">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <Navigation />
    <div className={`shell grid items-start gap-5 py-6 ${collapsed ? "lg:grid-cols-[4rem_minmax(0,1fr)]" : "lg:grid-cols-[13rem_minmax(0,1fr)]"}`}>
      <aside className="editorial-card space-y-3 p-3 lg:sticky lg:top-24">
        <div className="flex items-center justify-between gap-1">
          {!collapsed && <h2 className="text-sm font-bold">{admin ? "Administration" : "Account"}</h2>}
          {admin && <Button variant="ghost" className="px-2" aria-expanded={!collapsed} aria-controls="account-nav"
            aria-label={collapsed ? "Expand administration navigation" : "Collapse administration navigation"}
            onClick={() => setCollapsed((value) => !value)}>
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </Button>}
        </div>
        <nav id="account-nav" aria-label={admin ? "Administration" : "Account"} className="flex flex-wrap gap-1 lg:grid">
          {roleLinks(user).map(([url, label]) => {
            const Icon = admin && adminIcons[url];
            return <NavLink to={url} key={url} end aria-label={label} title={collapsed ? label : undefined} className={({ isActive }) =>
              `flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-secondary ${isActive ? "bg-secondary font-semibold text-primary" : "text-muted-foreground"}`}>
              {Icon && <Icon size={17} aria-hidden="true" />}<span className={collapsed ? "sr-only" : undefined}>{label}</span>
            </NavLink>;
          })}
          <Button variant="ghost" className="justify-start px-2" aria-label="Sign out" disabled={logout.isPending}
            onClick={() => logout.mutate(null)}>
            <LogOut size={17} aria-hidden="true" /><span className={collapsed ? "sr-only" : undefined}>Sign out</span>
          </Button>
        </nav>
        {logout.error && <p role="alert" className="break-words text-sm text-destructive">{apiErrorMessage(logout.error)}</p>}
      </aside>
      <main id="main-content" className="min-w-0" tabIndex={-1}><Suspense fallback={<LoadingPage />}><Outlet /></Suspense></main>
    </div>
  </div>;
}
AccountLayout.propTypes = { admin: PropTypes.bool };
