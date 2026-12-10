import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import Auctions from "@/pages/Auctions";
import { AuctionCountdown } from "@/features/market/AuctionCard";
import { BidForm } from "@/features/market/BidForm";
import { displayMoney, statusPresentation } from "@/features/market/presentation";
import { makeStore } from "@/store/store";
import { makeQueryClient } from "@/lib/queryClient";
import api from "@/lib/api";

const id = "697b129ab117eb2ed78a7011";
const lot = { _id: id, title: "Fixture chronograph", category: "Jewelry & Watches", status: "active",
  startsAt: "2026-12-07T10:00:00Z", endsAt: "2099-12-07T10:00:00Z", startingBidMinor: 1000, currency: "INR" };
const payload = (data) => Promise.resolve({ data });
const failure = (status, message) => Object.assign(new Error(message), { response: { status, data: { message } } });

function renderWithProviders(element, route, client = makeQueryClient()) {
  window.history.replaceState(null, "", route);
  const store = makeStore();
  client.setDefaultOptions({ queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } });
  return render(<Provider store={store}><QueryClientProvider client={client}>
    {element || <App />}
  </QueryClientProvider></Provider>);
}

describe("public marketplace", () => {
  beforeEach(() => localStorage.clear());

  it("renders the homepage with real response data and persists the theme", async () => {
    vi.spyOn(api, "get").mockImplementation((path) => path === "/user/me" ? Promise.reject(failure(401, "Sign in")) :
      payload(path.includes("leaderboard") ? { leaderboard: [] } : { items: [lot], page: { hasNext: false } }));
    const user = userEvent.setup();
    const view = renderWithProviders(null, "/");
    expect(await screen.findByRole("heading", { name: "Discover. Bid. Win." })).toBeVisible();
    expect((await screen.findAllByRole("heading", { name: lot.title })).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(localStorage.getItem("starkbid-theme")).toBe("dark");
    view.unmount();
    renderWithProviders(null, "/about");
    expect(await screen.findByRole("heading", { name: "Built for transparent live auctions" })).toBeVisible();
    expect(document.documentElement).toHaveClass("dark");
  });

  it("exposes seller navigation and returns focus after closing the mobile dialog", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ data: { user: { _id: id, role: "Auctioneer", userName: "Fixture seller" } } });
    renderWithProviders(null, "/about");
    const user = userEvent.setup();
    const trigger = await screen.findByRole("button", { name: "Open navigation" });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Navigation" });
    expect(within(dialog).getByRole("link", { name: "My Auctions" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("redirects guests from account routes and distinguishes forbidden and expired", async () => {
    const get = vi.spyOn(api, "get").mockRejectedValue(failure(401, "Sign in"));
    const view = renderWithProviders(null, "/me");
    expect(await screen.findByRole("heading", { name: "Sign in to StarkBid" })).toBeVisible();
    view.unmount();
    get.mockResolvedValue({ data: { user: { _id: id, role: "Bidder" } } });
    const forbidden = renderWithProviders(null, "/dashboard");
    expect(await screen.findByRole("heading", { name: "Access denied" })).toBeVisible();
    forbidden.unmount();
    renderWithProviders(null, "/session-expired");
    expect(await screen.findByRole("heading", { name: "Please sign in again" })).toBeVisible();
  });

  it("shows recovery states on non-success routes", async () => {
    vi.spyOn(api, "get").mockRejectedValue(failure(401, "Sign in"));
    const view = renderWithProviders(null, "/missing");
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeVisible();
    view.unmount();
    renderWithProviders(null, "/500");
    expect(await screen.findByRole("heading", { name: "Something went wrong" })).toBeVisible();
  });

  it("sends search, category, status, prices, sort and page to discovery", async () => {
    const get = vi.spyOn(api, "get").mockImplementation((_, { params }) => payload({
      items: params.page === 1 ? [lot] : [],
      page: { number: params.page, hasNext: params.page === 1 },
    }));
    const user = userEvent.setup();
    renderWithProviders(<MemoryRouter><Auctions /></MemoryRouter>, "/auctions");
    expect(await screen.findByRole("heading", { name: lot.title })).toBeVisible();
    await user.type(screen.getByRole("textbox", { name: "Search auctions" }), "watch");
    await user.click(screen.getByRole("button", { name: "Submit search" }));
    const sidebar = within(screen.getByRole("complementary", { name: "Auction filters" }));
    await user.selectOptions(sidebar.getByLabelText("Category"), "Jewelry & Watches");
    await user.selectOptions(sidebar.getByLabelText("Auction status"), "active");
    await user.type(sidebar.getByLabelText("Min"), "20.01");
    await user.type(sidebar.getByLabelText("Max"), "1000");
    await user.click(sidebar.getByRole("button", { name: "Apply filters" }));
    await user.selectOptions(screen.getByLabelText("Sort by"), "price-desc");
    await user.click(await screen.findByRole("button", { name: "Next" }));
    expect(await screen.findByRole("heading", { name: "No auctions match your search" })).toBeVisible();
    expect(get).toHaveBeenLastCalledWith("/auctionitem/discovery", expect.objectContaining({ params: expect.objectContaining({
      page: 2, q: "watch", category: "Jewelry & Watches", status: "active", minPrice: "20.01", maxPrice: "1000", sort: "price-desc",
    }) }));
  });

  it("shows a loading skeleton, API error, retry and empty results", async () => {
    let reject;
    const get = vi.spyOn(api, "get").mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }))
      .mockResolvedValue({ data: { items: [], page: { hasNext: false } } });
    const user = userEvent.setup();
    renderWithProviders(<MemoryRouter><Auctions /></MemoryRouter>, "/auctions");
    expect(screen.getByRole("status", { name: "Loading auctions" })).toBeVisible();
    await act(async () => reject(failure(503, "Unavailable")));
    expect(await screen.findByRole("heading", { name: "Could not load auctions" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "No auctions match your search" })).toBeVisible();
    expect(get).toHaveBeenCalledTimes(2);
  });
});

describe("bid form and timing", () => {
  it("preserves integer paise formatting and distinguishes terminal outcomes", () => {
    expect(displayMoney({ minor: Number.MAX_SAFE_INTEGER, currency: "INR" })).toBe("₹9,00,71,99,25,47,409.91");
    expect(statusPresentation({ status: "ended" })[0]).toBe("Ended");
    expect(statusPresentation({ status: "settled", outcome: "sold" })[0]).toBe("Sold");
    expect(statusPresentation({ status: "settled", outcome: "unsold" })[0]).toBe("Unsold");
    expect(statusPresentation({ status: "cancelled" })[0]).toBe("Cancelled");
  });

  it("uses the server offset and stops ticking after zero", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-07T10:00:00Z"));
    render(<AuctionCountdown target="2026-12-07T10:00:03Z" label="Ends in" offset={1000} />);
    expect(screen.getByLabelText("Ends in 00h 00m 02s")).toBeVisible();
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByLabelText("Ends in now")).toBeVisible();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("validates the minimum, requires confirmation, and renders API rejections and acceptance", async () => {
    const post = vi.spyOn(api, "post").mockRejectedValueOnce(failure(409, "Bid was too low.")).mockResolvedValueOnce({ data: { success: true } });
    const user = userEvent.setup();
    renderWithProviders(<BidForm id={id} actorId={id} minimum={1001} />, "/auction/item/" + id);
    const amount = screen.getByRole("textbox", { name: "Your bid (₹)" });
    await user.type(amount, "10");
    await user.click(screen.getByRole("button", { name: "Review bid" }));
    expect(await screen.findByText("The minimum bid is ₹10.01.")).toBeVisible();
    await user.clear(amount);
    await user.type(amount, "10.01");
    await user.click(screen.getByRole("button", { name: "Review bid" }));
    expect(post).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "Confirm bid" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Bid was too low.");
    expect(screen.queryByText("Bid accepted.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Review bid" }));
    await user.click(await screen.findByRole("button", { name: "Confirm bid" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Bid accepted.");
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0][2].headers["Idempotency-Key"]).not.toBe(post.mock.calls[1][2].headers["Idempotency-Key"]);
  });
});
