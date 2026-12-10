import { Component, lazy, useEffect } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { ToastContainer } from "react-toastify";
import PropTypes from "prop-types";
import "react-toastify/dist/ReactToastify.css";
import { AccountLayout, AuthLayout, PublicLayout } from "@/layout/Foundations";
import { LoadingPage, State, StatusPage } from "@/components/common/States";
import { setSignedOut } from "@/store/ui";
import { useSession, useSessionRuntime } from "@/features/auth/session";

const Home = lazy(() => import("./pages/Home"));
const Auctions = lazy(() => import("./pages/Auctions"));
const AuctionItem = lazy(() => import("./pages/AuctionItem"));
const Leaderboard = lazy(() => import("./pages/Leaderboard"));
const About = lazy(() => import("./pages/About"));
const HowItWorks = lazy(() => import("./pages/HowItWorks"));
const Contact = lazy(() => import("./pages/Contact"));
const Login = lazy(() => import("./pages/Login"));
const SignUp = lazy(() => import("./pages/SignUp"));
const UserProfile = lazy(() => import("./pages/UserProfile"));
const CreateAuction = lazy(() => import("./pages/CreateAuction"));
const ViewMyAuctions = lazy(() => import("./pages/ViewMyAuctions"));
const SubmitCommission = lazy(() => import("./pages/SubmitCommission"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const VerifyEmail = lazy(() => import("./pages/VerifyEmail"));
const BuyerDashboard = lazy(() => import("./pages/BuyerDashboard"));
const MyBids = lazy(() => import("./pages/MyBids"));
const SellerDashboard = lazy(() => import("./pages/SellerDashboard"));
const AdminAuctions = lazy(() => import("./pages/Dashboard/AdminAuctions"));
const AdminProofs = lazy(() => import("./pages/Dashboard/AdminProofs"));
const Dashboard = lazy(() => import("./pages/Dashboard/Dashboard"));

class RouteBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <main><StatusPage kind="error" retry={() => window.location.reload()} /></main> : this.props.children;
  }
}
RouteBoundary.propTypes = { children: PropTypes.node };

function RequireSession({ roles }) {
  const { data: user, isPending, isError, refetch } = useSession();
  const expired = useSelector((state) => state.ui.sessionExpired);
  const { pathname, search } = useLocation();
  if (isPending) return <LoadingPage />;
  if (isError && !user) return <main className="shell section-space"><State kind="error" title="Could not check your session" retry={refetch} /></main>;
  if (!user) return <Navigate to={expired ? "/session-expired" : "/login"} state={{ returnTo: pathname + search }} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/403" replace />;
  return <Outlet />;
}
RequireSession.propTypes = { roles: PropTypes.arrayOf(PropTypes.string) };

function AppRoutes() {
  useSessionRuntime();
  const theme = useSelector((state) => state.ui.theme);
  const signedOut = useSelector((state) => state.ui.signedOut);
  const dispatch = useDispatch();
  const location = useLocation();
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
    try { localStorage.setItem("starkbid-theme", theme); } catch { /* Theme still applies for this visit. */ }
  }, [theme]);
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  useEffect(() => {
    if (signedOut && location.pathname === "/") dispatch(setSignedOut(false));
  }, [dispatch, location.pathname, signedOut]);
  if (signedOut && location.pathname !== "/") return <Navigate to="/" replace />;
  return <>
    <RouteBoundary key={location.pathname}><Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Home />} />
        <Route path="/auctions" element={<Auctions />} />
        <Route path="/auction/item/:id" element={<AuctionItem />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/about" element={<About />} />
        <Route path="/how-it-works-info" element={<HowItWorks />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/403" element={<StatusPage kind="forbidden" />} />
        <Route path="/500" element={<StatusPage kind="error" />} />
        <Route path="/session-expired" element={<StatusPage kind="expired" />} />
        <Route path="*" element={<StatusPage kind="missing" />} />
      </Route>
      <Route element={<AuthLayout />}>
        <Route path="/login" element={<Login />} />
        <Route path="/sign-up" element={<SignUp />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/account/reset" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
      </Route>
      <Route element={<RequireSession />}>
        <Route element={<AccountLayout />}><Route path="/me" element={<UserProfile />} /></Route>
      </Route>
      <Route element={<RequireSession roles={["Bidder"]} />}>
        <Route element={<AccountLayout />}>
          <Route path="/buyer" element={<BuyerDashboard />} />
          <Route path="/my-bids" element={<MyBids />} />
        </Route>
      </Route>
      <Route element={<RequireSession roles={["Auctioneer"]} />}>
        <Route element={<AccountLayout />}>
          <Route path="/seller" element={<SellerDashboard />} />
          <Route path="/create-auction" element={<CreateAuction />} />
          <Route path="/view-my-auctions" element={<ViewMyAuctions />} />
          <Route path="/submit-commission" element={<SubmitCommission />} />
        </Route>
      </Route>
      <Route element={<RequireSession roles={["Auctioneer", "Super Admin"]} />}>
        <Route element={<AccountLayout />}><Route path="/auction/details/:id" element={<AuctionItem management />} /></Route>
      </Route>
      <Route element={<RequireSession roles={["Super Admin"]} />}>
        <Route element={<AccountLayout admin />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/dashboard/analytics" element={<Dashboard analytics />} />
          <Route path="/dashboard/auctions" element={<AdminAuctions />} />
          <Route path="/dashboard/proofs" element={<AdminProofs />} />
        </Route>
      </Route>
    </Routes></RouteBoundary>
    <ToastContainer position="top-right" theme={theme} />
  </>;
}

export default function App() {
  return <MotionConfig reducedMotion="user"><LazyMotion features={domAnimation}><BrowserRouter><AppRoutes /></BrowserRouter></LazyMotion></MotionConfig>;
}
