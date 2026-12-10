import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { expect, test } from "@playwright/test";
import { adminEmail, bidderEmail, commissionEmail, sellerEmail, startMarketplace } from "./fixture.js";

let fixture;
const image = { name: "synthetic.webp", mimeType: "image/webp",
  buffer: await readFile(new URL("../../public/editorial/hero-watch.webp", import.meta.url)) };

test.beforeAll(async () => { fixture = await startMarketplace(); });
test.afterAll(async () => { await fixture?.stop(); });

async function login(page, email, title) {
  await page.goto(fixture.origin + "/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
}

async function capture(page, name) {
  if (process.env.STARKBID_UPDATE_PHASE5_SCREENSHOTS !== "1") return;
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map(async (image) => {
      image.loading = "eager";
      try { await image.decode(); } catch { /* Existing fallback remains visible. */ }
    }));
  });
  for (const [width, height, device] of [[1440, 900, "desktop"], [390, 844, "mobile"]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => {
      if (document.documentElement.scrollWidth <= window.innerWidth) return [];
      return [...document.querySelectorAll("main *")].filter((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.width && bounds.right > window.innerWidth;
      }).slice(0, 8).map((element) => `${element.tagName}:${element.getBoundingClientRect().width}`);
    }), { message: `${name} viewport overflow at ${width}px` }).toEqual([]);
    const path = fileURLToPath(new URL(`../../../docs/screenshots/phase-5/${name}-${device}.jpg`, import.meta.url));
    await page.screenshot({ path, fullPage: true, type: "jpeg", quality: 80, animations: "disabled" });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

function localDate(offset) {
  const value = new Date(Date.now() + offset);
  return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

test("registration, recovery through a mocked mailbox, bidder routes, private profile and logout", async ({ page }) => {
  test.setTimeout(90000);
  await page.goto(fixture.origin + "/login");
  await expect(page.getByRole("heading", { name: "Sign in to StarkBid" })).toBeVisible();
  await capture(page, "login");
  await page.goto(fixture.origin + "/sign-up");
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.getByLabel("Account role").selectOption("Auctioneer");
  await expect(page.getByRole("group", { name: "Auctioneer payment details" })).toBeVisible();
  await capture(page, "registration");
  await page.getByLabel("Account role").selectOption("Bidder");
  const email = `browser-bidder-${randomUUID()}@example.test`;
  await page.getByLabel("Full name").fill("Browser Fixture");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Phone", { exact: true }).fill("9876543210");
  await page.getByLabel("Address").fill("Synthetic fixture address");
  await page.getByLabel("Password", { exact: true }).fill(fixture.password);
  await page.getByLabel("Confirm password", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bidder overview" })).toBeVisible();
  await expect(page.getByRole("main").getByText("BF", { exact: true })).toBeVisible();
  await expect(page.getByText("No accepted bids yet")).toBeVisible();
  await capture(page, "bidder-overview");
  await page.goto(fixture.origin + "/my-bids");
  await expect(page.getByRole("heading", { name: "My bids", exact: true })).toBeVisible();
  await expect(page.getByText("No bids match this view")).toBeVisible();
  await capture(page, "my-bids");
  await page.goto(fixture.origin + "/dashboard");
  await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
  await page.goto(fixture.origin + "/me");
  await page.getByLabel("Full name").fill("Updated Browser Bidder");
  await page.getByRole("button", { name: "Save personal information" }).click();
  await expect(page.getByRole("heading", { name: "Updated Browser Bidder" })).toBeVisible();
  await page.getByLabel("New profile image").setInputFiles(image);
  await page.getByRole("button", { name: "Update profile image" }).click();
  await expect(page.getByText("Profile image updated.")).toBeVisible();
  await capture(page, "profile");
  await page.getByRole("button", { name: "Remove profile image" }).click();
  await expect(page.getByText("Profile image removed.")).toBeVisible();
  await expect(page.getByRole("main").getByText("UB", { exact: true })).toBeVisible();
  const emailForm = page.locator("section").filter({ has: page.getByRole("heading", { name: "Change email", exact: true }) });
  const verifiedEmail = `changed-${email}`;
  await emailForm.getByLabel("New email").fill(verifiedEmail);
  await emailForm.getByLabel("Current password", { exact: true }).fill(fixture.password);
  await emailForm.getByRole("button", { name: "Send verification link" }).click();
  await expect.poll(() => fixture.mail.some((message) => message.to === verifiedEmail)).toBe(true);
  const verification = fixture.mail.find((message) => message.to === verifiedEmail);
  const [verificationLink] = verification.text.match(/http:\/\/[^\s]+/g);
  await page.goto(verificationLink);
  await expect(page.getByRole("heading", { name: "Verify your new email" })).toBeVisible();
  await capture(page, "verify-email");
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(page.getByText("Email verified and updated.")).toBeVisible();
  await page.getByRole("link", { name: "Account settings", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(fixture.origin + "/");
  await page.goto(fixture.origin + "/me");
  await expect(page).toHaveURL(fixture.origin + "/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await capture(page, "forgot-password");
  await page.getByLabel("Email", { exact: true }).fill(verifiedEmail);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(/If the account can be recovered/)).toBeVisible();
  await expect.poll(() => fixture.mail.find((message) => message.to === verifiedEmail && message.subject.includes("Reset"))).toBeTruthy();
  const [url] = fixture.mail.find((message) => message.to === verifiedEmail && message.subject.includes("Reset")).text.match(/http:\/\/[^\s]+/g);
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Set new password" })).toBeVisible();
  await expect(page).not.toHaveURL(/token/);
  await capture(page, "reset-password");
  const newPassword = randomUUID();
  await page.getByLabel("New password", { exact: true }).fill(newPassword);
  await page.getByLabel("Confirm password", { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: "Reset password", exact: true }).click();
  await expect(page.getByText("Password reset. Sign in using your new password.")).toBeVisible();
});

test("seller can schedule, cancel and republish a run without losing its history", async ({ page }) => {
  test.setTimeout(75000);
  await login(page, sellerEmail, "Auctioneer overview");
  await expect(page.getByText("No auctions yet")).toBeVisible();
  await capture(page, "seller-overview");
  await page.goto(fixture.origin + "/create-auction");
  await expect(page.getByRole("heading", { name: "Create auction", exact: true })).toBeVisible();
  await capture(page, "create-auction");
  await page.getByLabel("Title", { exact: true }).fill("Browser auction run");
  await page.getByLabel("Description", { exact: true }).fill("Synthetic fixture auction.");
  await page.getByLabel("Category").selectOption("Collectibles");
  await page.getByLabel("Condition").selectOption("Used");
  await page.getByLabel("Auction image").setInputFiles(image);
  await page.getByLabel("Starting price (INR)").fill("21.35");
  await page.getByLabel("Start time", { exact: true }).fill(localDate(3600000));
  await page.getByLabel("End time", { exact: true }).fill(localDate(7200000));
  await page.getByRole("button", { name: "Publish auction" }).click();
  const row = page.getByRole("row", { name: /Browser auction run/ });
  await expect(row).toBeVisible();
  await capture(page, "my-auctions");
  await row.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByLabel("Cancellation reason (optional)").fill("Fixture schedule changed");
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(row.getByText("Cancelled")).toBeVisible();
  await row.getByRole("button", { name: "Republish", exact: true }).click();
  await page.getByLabel("New start time").fill(localDate(10800000));
  await page.getByLabel("New end time").fill(localDate(14400000));
  await page.getByRole("button", { name: "Publish new run" }).click();
  await expect(row).toHaveCount(2);
  await page.getByRole("row", { name: /Browser auction run.*Upcoming/ }).getByRole("link", { name: "Inspect" }).click();
  await expect(page.getByRole("link", { name: "Previous run" })).toBeVisible();
  await page.getByRole("link", { name: "Previous run" }).click();
  await expect(page.getByText("Cancellation reason: Fixture schedule changed")).toBeVisible();
  await capture(page, "auction-run-history");
});

test("commission proof travels from seller to admin preview, approval, and partial settlement", async ({ browser, page }) => {
  test.setTimeout(90000);
  await login(page, commissionEmail, "Auctioneer overview");
  await page.goto(fixture.origin + "/submit-commission");
  await expect(page.getByRole("heading", { name: "Commission management" })).toBeVisible();
  await page.getByLabel("Payment amount (INR)").fill("70");
  await page.getByLabel("Payment proof image").setInputFiles(image);
  await page.getByRole("button", { name: "Submit payment proof" }).click();
  await expect(page.getByRole("alert")).toHaveText("The amount exceeds your unpaid commission balance.");
  await page.getByLabel("Payment amount (INR)").fill("20.01");
  await page.getByRole("button", { name: "Submit payment proof" }).click();
  await expect(page.getByRole("table", { name: "Payment proof history" })).toContainText("Pending");

  const context = await browser.newContext();
  try {
    const admin = await context.newPage();
    await login(admin, adminEmail, "Super Admin overview");
    await expect(admin.getByRole("heading", { name: "Commission trends" })).toBeVisible();
    await admin.getByLabel("Date range").selectOption("custom");
    await admin.getByRole("button", { name: "Apply dates" }).click();
    await capture(admin, "admin-overview");
    await admin.goto(fixture.origin + "/dashboard/auctions");
    await expect(admin.getByRole("heading", { name: "Auction management", exact: true })).toBeVisible();
    await capture(admin, "admin-auctions");
    await admin.getByRole("textbox", { name: "Search lots" }).fill("Collector’s fixture lot 14");
    await admin.getByRole("button", { name: "Search", exact: true }).click();
    const scheduled = admin.getByRole("row", { name: /Collector’s fixture lot 14.*Upcoming/ });
    await scheduled.getByRole("button", { name: "Cancel", exact: true }).click();
    await admin.getByRole("button", { name: "Confirm cancellation" }).click();
    await expect(admin.getByRole("alert")).toHaveText("Record a reason for cancellation.");
    await admin.getByLabel("Cancellation reason").fill("Fixture administrator cancellation");
    await admin.getByRole("button", { name: "Confirm cancellation" }).click();
    await expect(scheduled).toHaveCount(0);

    await admin.goto(fixture.origin + "/dashboard/proofs");
    await expect(admin.getByRole("heading", { name: "Commission proof review" })).toBeVisible();
    await capture(admin, "admin-proofs");
    await admin.getByRole("row", { name: /Commission Seller.*Pending/ }).getByRole("button", { name: "Inspect" }).click();
    await expect(admin.getByRole("img", { name: "Submitted payment proof" })).toBeVisible();
    await capture(admin, "proof-inspection");
    await admin.getByRole("button", { name: "Approve proof" }).click();
    await admin.getByRole("button", { name: "Confirm approval" }).click();
    await expect(admin.getByRole("row", { name: /Commission Seller.*Settled/ })).toBeVisible({ timeout: 20000 });
    await admin.getByRole("row", { name: /Commission Seller.*Settled/ }).getByRole("button", { name: "Inspect" }).click();
    await expect(admin.getByText("This record is read-only.")).toBeVisible();

    await page.reload();
    await expect(page.getByRole("table", { name: "Immutable settlements" })).toContainText("₹20.01");
    await expect(page.getByText("₹39.99", { exact: true })).toBeVisible();
    await capture(page, "commission");
  } finally { await context.close(); }
});

test("bidder My Bids reflects a committed auction event and dark navigation remains accessible", async ({ page }) => {
  await login(page, bidderEmail, "Bidder overview");
  const result = await page.request.post(fixture.origin + "/api/v1/bid/place/" + fixture.lot, {
    headers: { Origin: fixture.origin, "X-StarkBid-CSRF": "1", "Idempotency-Key": randomUUID() }, data: { amount: "1250.01" },
  });
  expect(result.status()).toBe(201);
  await page.goto(fixture.origin + "/my-bids");
  await expect(page.getByRole("row", { name: /Heritage chronograph.*Leading/ })).toBeVisible();
  await page.getByLabel("Status filter").selectOption("outbid");
  await expect(page.getByText("No bids match this view")).toBeVisible();
  await page.setViewportSize({ width: 360, height: 844 });
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  const nav = page.getByRole("button", { name: "Open navigation" });
  await nav.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(nav).toBeFocused();
});

test("registration switches country by search and recognizes a pasted international number", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto(fixture.origin + "/sign-up");
  const phone = page.getByLabel("Phone", { exact: true });
  await expect(page.getByRole("button", { name: "Phone country: India +91" })).toBeVisible();
  await page.getByRole("button", { name: "Phone country: India +91" }).click();
  const countries = page.getByRole("dialog", { name: "Select a phone country" });
  await countries.getByRole("textbox").fill("United Kingdom");
  const uk = countries.getByRole("button", { name: "United Kingdom +44" });
  await expect.poll(() => uk.locator("img").evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  if (process.env.STARKBID_PHASE6_SHOTS === "1") {
    await page.screenshot({ path: fileURLToPath(new URL("../../../docs/screenshots/phase-6/phone-country-mobile.jpg", import.meta.url)),
      type: "jpeg", quality: 82, animations: "disabled" });
  }
  await uk.click();
  await expect(page.getByRole("button", { name: "Phone country: United Kingdom +44" })).toBeFocused();
  await phone.fill("+971 50 123 4567");
  await expect(page.getByRole("button", { name: "Phone country: United Arab Emirates +971" })).toBeVisible();
  await expect(phone).toHaveValue("501234567");
  await page.getByRole("button", { name: "Phone country: United Arab Emirates +971" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Phone country: United Arab Emirates +971" })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (process.env.STARKBID_PHASE6_SHOTS === "1") {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: fileURLToPath(new URL("../../../docs/screenshots/phase-6/phone-registration-desktop.jpg", import.meta.url)),
      type: "jpeg", quality: 82, animations: "disabled" });
  }
});
