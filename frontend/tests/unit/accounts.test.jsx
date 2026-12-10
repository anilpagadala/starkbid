import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import App from "@/App";
import { Avatar } from "@/components/common/Avatar";
import api from "@/lib/api";
import { makeQueryClient } from "@/lib/queryClient";
import { makeStore } from "@/store/store";

const provider = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@emailjs/browser", () => ({ default: provider }));

const viewer = { _id: "6b16f96f609151f7bcf1334d", userName: "Fixture User", role: "Bidder", email: "bidder@example.test" };
const rejected = (status, message) => Object.assign(new Error(message), { response: { status, data: { message } } });

function mount(url) {
  window.history.replaceState({}, "", url);
  const client = makeQueryClient();
  client.setDefaultOptions({ queries: { retry: false, gcTime: Infinity } });
  render(<Provider store={makeStore()}><QueryClientProvider client={client}><App /></QueryClientProvider></Provider>);
}

beforeEach(() => {
  localStorage.clear();
  provider.send.mockReset();
});

it("validates login, supports revealing the password, and redirects to the bidder dashboard", async () => {
  const get = vi.spyOn(api, "get").mockImplementation((path) => path === "/user/me" ?
    Promise.reject(rejected(401, "Sign in")) : Promise.resolve({ data: { overview: { committedBids: 3, counts: {}, recent: [] } } }));
  const login = vi.spyOn(api, "post").mockResolvedValue({ data: { user: viewer } });
  const user = userEvent.setup();
  mount("/login");
  const button = await screen.findByRole("button", { name: "Login" }, { timeout: 5000 });
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
  expect(await screen.findByText("Enter a valid email address.")).toBeVisible();
  expect(login).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText("Email"), viewer.email);
  const password = screen.getByLabelText("Password", { exact: true });
  await user.type(password, "fixture-password");
  await user.click(screen.getByRole("button", { name: "Show password" }));
  expect(password).toHaveAttribute("type", "text");
  await user.click(button);
  expect(await screen.findByRole("heading", { name: "Bidder overview" })).toBeVisible();
  await waitFor(() => expect(get).toHaveBeenCalledWith("/bid/overview", expect.any(Object)));
});

it("only shows seller payout fields for Auctioneers and validates registration before uploading", async () => {
  vi.spyOn(api, "get").mockRejectedValue(rejected(401, "Sign in"));
  const send = vi.spyOn(api, "post");
  const user = userEvent.setup();
  mount("/sign-up");
  const roles = await screen.findByRole("combobox", { name: "Account role" }, { timeout: 5000 });
  expect(within(roles).queryByRole("option", { name: "Super Admin" })).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Bank account number")).not.toBeInTheDocument();
  await user.selectOptions(roles, "Auctioneer");
  expect(screen.getByLabelText("Bank account number")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Create account" }));
  expect(await screen.findByText("Enter a name with at least 3 characters.")).toBeVisible();
  expect(screen.getByLabelText("Profile image (optional)")).toBeVisible();
  expect(screen.queryByText("Select one PNG, JPEG, or WebP image.")).not.toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
});

it("shows initials for a missing or broken avatar and accepts a replacement URL", () => {
  const { container, rerender } = render(<Avatar name="Fixture User" />);
  expect(screen.getByText("FU")).toBeVisible();
  rerender(<Avatar name="Fixture User" src="/broken.jpg" />);
  fireEvent.error(container.querySelector("img"));
  expect(screen.getByText("FU")).toBeVisible();
  rerender(<Avatar name="Fixture User" src="/replacement.jpg" />);
  expect(container.querySelector("img")).toHaveAttribute("src", "/replacement.jpg");
});

it("posts a reset token from the URL fragment and displays a rejected link", async () => {
  vi.spyOn(api, "get").mockRejectedValue(rejected(401, "Sign in"));
  const reset = vi.spyOn(api, "post").mockRejectedValue(rejected(422, "The recovery link is invalid or expired."));
  const token = "a".repeat(64);
  const user = userEvent.setup();
  mount(`/reset-password#token=${token}`);
  const password = await screen.findByLabelText("New password", { exact: true });
  expect(window.location.hash).toBe("");
  await user.type(password, "a-new-password");
  await user.type(screen.getByLabelText("Confirm password", { exact: true }), "a-new-password");
  await user.click(screen.getByRole("button", { name: "Reset password", exact: true }));
  expect(await screen.findByRole("alert")).toHaveTextContent("The recovery link is invalid or expired.");
  expect(reset).toHaveBeenCalledWith("/user/password/reset", { token, password: "a-new-password" });
});

it("preserves the contact form on a mocked EmailJS delivery failure", async () => {
  vi.stubEnv("VITE_EMAILJS_SERVICE_ID", "fixture-service");
  vi.stubEnv("VITE_EMAILJS_TEMPLATE_ID", "fixture-template");
  vi.stubEnv("VITE_EMAILJS_PUBLIC_KEY", "fixture-public");
  const { default: Contact } = await import("@/pages/Contact");
  provider.send.mockRejectedValue(new Error("Fixture delivery failure"));
  const user = userEvent.setup();
  try {
    render(<MemoryRouter><Contact /></MemoryRouter>);
    await user.type(screen.getByLabelText("Full name"), "Fixture sender");
    await user.type(screen.getByLabelText("Email"), "sender@example.test");
    await user.type(screen.getByLabelText("Phone (optional)", { exact: true }), "+971501234567");
    await user.selectOptions(screen.getByLabelText("Subject"), "General inquiry");
    const message = screen.getByLabelText("Message");
    await user.type(message, "This synthetic message stays in the form.");
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not send your message.");
    expect(message).toHaveValue("This synthetic message stays in the form.");
    expect(provider.send).toHaveBeenCalledTimes(1);
    expect(provider.send.mock.calls[0][2]).toMatchObject({ phone: "+971501234567" });
  } finally { vi.unstubAllEnvs(); }
});
