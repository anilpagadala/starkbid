import { Avatar } from "@/components/common/Avatar";
import { useState } from "react";
import { Gavel, Menu, Moon, Search, Sun, X } from "lucide-react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "react-toastify";
import PropTypes from "prop-types";
import { Button, Input } from "@/components/ui/controls";
import { buttonClass } from "@/components/ui/buttonStyles";
import { Sheet } from "@/components/ui/dialog";
import { useSession, useSessionAction } from "@/features/auth/session";
import { toggleTheme } from "@/store/ui";
import { apiErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

import { publicLinks, roleLinks } from "./links";

export function Brand() {
  return <Link to="/" className="inline-flex w-fit shrink-0 items-center gap-2 text-lg font-extrabold tracking-tight" aria-label="StarkBid home">
    <Gavel className="size-6 text-primary" aria-hidden="true" /> <span>StarkBid</span>
  </Link>;
}

export function ThemeToggle() {
  const theme = useSelector((state) => state.ui.theme);
  const dispatch = useDispatch();
  const Icon = theme === "dark" ? Sun : Moon;
  return <Button variant="ghost" className="px-2.5" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
    onClick={() => dispatch(toggleTheme())}><Icon size={19} /></Button>;
}

function MarketSearch({ close, id = "nav-search" }) {
  const [term, setTerm] = useState("");
  const navigate = useNavigate();
  return <form className="relative flex min-w-0 items-center" role="search" onSubmit={(event) => {
    event.preventDefault();
    const q = term.trim();
    navigate(q ? `/auctions?${new URLSearchParams({ q })}` : "/auctions");
    close?.();
  }}>
    <label className="sr-only" htmlFor={id}>Search auctions</label>
    <Input id={id} maxLength={80} value={term} onChange={(event) => setTerm(event.target.value)}
      placeholder="Search auctions…" className="pr-9" />
    <Button type="submit" variant="ghost" aria-label="Submit auction search" className="absolute right-0 min-h-9 px-2"><Search size={17} /></Button>
  </form>;
}
MarketSearch.propTypes = { close: PropTypes.func, id: PropTypes.string };

function MenuLinks({ links, close }) {
  return links.map(([url, label]) => <NavLink to={url} end={url === "/"} onClick={close} key={url}
    className={({ isActive }) => cn("rounded-md px-2.5 py-2 text-sm font-semibold transition-colors hover:bg-secondary",
      isActive ? "text-primary" : "text-muted-foreground")}>{label}</NavLink>);
}
MenuLinks.propTypes = { links: PropTypes.arrayOf(PropTypes.arrayOf(PropTypes.string)).isRequired, close: PropTypes.func };

export function Navigation() {
  const { data: user, isPending } = useSession();
  const [drawer, setDrawer] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const location = useLocation();
  const close = () => setDrawer(false);
  const logout = useSessionAction("logout");

  function signOut() {
    logout.mutate(null, {
      onSuccess() { setUserMenu(false); close(); },
      onError(error) { toast.error(apiErrorMessage(error)); },
    });
  }

  return <header className="sticky top-0 z-30 border-b bg-card">
    <div className="shell flex h-16 items-center justify-between gap-2 lg:gap-4">
      <Brand />
      <nav aria-label="Primary" className="hidden items-center gap-0.5 lg:flex"><MenuLinks links={publicLinks} /></nav>
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <div className="hidden w-32 min-w-0 lg:block xl:w-44"><MarketSearch /></div>
        <ThemeToggle />
        {!isPending && user && <>
          {user.role === "Auctioneer" && <Link to="/create-auction" className={buttonClass("primary", "hidden 2xl:inline-flex")}>Create Auction</Link>}
          <Sheet title="Your StarkBid account" open={userMenu} onOpenChange={setUserMenu}
            trigger={<Button variant="outline" aria-label="Open account menu" className="hidden px-2.5 sm:inline-flex"><Avatar name={user.userName} src={user.profileImage?.url} className="size-6 text-xs" /></Button>}>
            <p className="mb-3 truncate font-semibold">{user.userName}</p>
            <nav aria-label="Account" className="grid gap-1"><MenuLinks links={roleLinks(user)} close={() => setUserMenu(false)} /></nav>
            <Button variant="outline" className="mt-4" disabled={logout.isPending} onClick={signOut}>Sign out</Button>
          </Sheet>
        </>}
        {!isPending && !user && <div className="hidden gap-1 sm:flex">
          <Link className={buttonClass("ghost")} to="/login" state={{ returnTo: location.pathname + location.search }}>Log in</Link>
          <Link className={buttonClass()} to="/sign-up">Get started</Link>
        </div>}
        <Sheet open={drawer} onOpenChange={setDrawer} title="Navigation"
          trigger={<Button variant="ghost" className="px-2.5 lg:hidden" aria-label="Open navigation">{drawer ? <X size={22} /> : <Menu size={22} />}</Button>}>
          <MarketSearch id="mobile-search" close={close} />
          <nav aria-label="Mobile primary" className="mt-4 grid gap-1"><MenuLinks links={publicLinks} close={close} /></nav>
          {user ? <div className="mt-4 grid gap-1 border-t pt-4">
            <MenuLinks links={roleLinks(user)} close={close} />
            <Button variant="outline" className="mt-3" disabled={logout.isPending} onClick={signOut}>Sign out</Button>
          </div> : <div className="mt-4 grid gap-2 border-t pt-4">
            <Link to="/login" className={buttonClass("outline")} state={{ returnTo: location.pathname + location.search }} onClick={close}>Log in</Link>
            <Link to="/sign-up" className={buttonClass()} onClick={close}>Get started</Link>
          </div>}
        </Sheet>
      </div>
    </div>
  </header>;
}
