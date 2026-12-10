import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import api from "@/lib/api";

const emailJs = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@emailjs/browser", () => ({ default: emailJs }));
vi.mock("@/features/auth/PhoneField", () => ({ PhoneField: () => null }));

it("sends Contact to the local outbox only when explicitly selected in development", async () => {
  vi.stubEnv("DEV", true);
  vi.stubEnv("VITE_LOCAL_CONTACT", "true");
  vi.stubEnv("VITE_EMAILJS_SERVICE_ID", "fixture");
  vi.stubEnv("VITE_EMAILJS_TEMPLATE_ID", "fixture");
  vi.stubEnv("VITE_EMAILJS_PUBLIC_KEY", "fixture");
  try {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: { success: true } });
    const { default: Contact } = await import("@/pages/Contact");
    const user = userEvent.setup();
    render(<MemoryRouter><Contact /></MemoryRouter>);
    await user.type(screen.getByLabelText("Full name"), "Local Tester");
    await user.type(screen.getByLabelText("Email"), "tester@example.test");
    await user.selectOptions(screen.getByLabelText("Subject"), "General inquiry");
    await user.type(screen.getByLabelText("Message"), "Local testing only.");
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Message saved to the local outbox.");
    expect(post).toHaveBeenCalledWith("/dev/contact", expect.objectContaining({ message: "Local testing only." }));
    expect(emailJs.send).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});
