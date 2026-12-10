import { fileURLToPath } from "node:url";
import process from "node:process";
import { expect, test } from "@playwright/test";
import { bidderEmail, startMarketplace } from "./fixture.js";

let marketplace;
test.beforeAll(async () => { marketplace = await startMarketplace(); });
test.afterAll(async () => { await marketplace?.stop(); });
const pageIssues = new WeakMap();

test.beforeEach(({ page }) => {
  const errors = [];
  pageIssues.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /Warning:/.test(message.text())) errors.push(message.text());
  });
});
test.afterEach(({ page }) => { expect(pageIssues.get(page)).toEqual([]); });

async function capture(page, name) {
  await page.evaluate(async () => {
    await Promise.all([...document.images].map(async (image) => {
      image.loading = "eager";
      try { await image.decode(); } catch { /* Broken assets retain their UI fallback. */ }
    }));
  });
  const path = fileURLToPath(new URL(`../../../docs/screenshots/phase-4/${name}.jpg`, import.meta.url));
  await page.screenshot({ path, type: "jpeg", quality: 81, fullPage: true, animations: "disabled" });
}

async function visit(page, path, heading) {
  await page.goto(marketplace.origin + path);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

test("public routes have no viewport overflow and produce desktop and mobile captures", async ({ page }) => {
  test.setTimeout(120000);
  const routes = [
    ["/", "Discover. Bid. Win.", "home"],
    ["/auctions", "Explore auctions", "explore"],
    [`/auction/item/${marketplace.lot}`, "Heritage chronograph", "auction-detail"],
    ["/leaderboard", "Top Bidders Leaderboard", "leaderboard"],
    ["/about", "Built for transparent live auctions", "about"],
    ["/how-it-works-info", "How StarkBid works", "how-it-works"],
    ["/contact", "Contact StarkBid", "contact"],
    ["/404", "Page not found", "404"], ["/403", "Access denied", "403"], ["/500", "Something went wrong", "500"],
    ["/session-expired", "Please sign in again", "session-expired"],
  ];
  for (const width of [360, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    for (const [route, heading, name] of routes) {
      if (width !== 390 && width !== 1440 && !["home", "explore", "auction-detail", "leaderboard"].includes(name)) continue;
      await visit(page, route, heading);
      if (name === "home") await expect(page.getByRole("heading", { name: "Heritage chronograph" }).first()).toBeVisible();
      if (name === "explore") await expect(page.getByRole("button", { name: "Next" })).toBeEnabled();
      if (name === "auction-detail") await expect(page.getByText("Live updates connected")).toBeVisible();
      if (name === "leaderboard") await expect(page.getByText("Fixture bidder")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `${name} at ${width}px`).toBe(false);
      if (process.env.STARKBID_UPDATE_SCREENSHOTS === "1" && (width === 390 || width === 1440)) {
        await capture(page, `${name}-${width === 390 ? "mobile" : "desktop"}`);
      }
    }
  }
  if (process.env.STARKBID_UPDATE_SCREENSHOTS === "1") {
    await visit(page, "/", "Discover. Bid. Win.");
    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(page.getByRole("heading", { name: "Heritage chronograph" }).first()).toBeVisible();
    await capture(page, "home-desktop-dark");
  }
});

test("keyboard navigation, mobile filter sheet, pagination and theme persistence", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await visit(page, "/", "Discover. Bid. Win.");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
  const menu = page.getByRole("button", { name: "Open navigation" });
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await visit(page, "/auctions", "Explore auctions");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2/);
  await page.getByRole("button", { name: "Filters" }).click();
  const filters = page.getByRole("dialog", { name: "Filter auctions" });
  await filters.getByLabel("Category").selectOption("Jewelry & Watches");
  await filters.getByLabel("Auction status").selectOption("active");
  await filters.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/status=active/);
  await expect(filters).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Heritage chronograph" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Collector’s mechanical watch" })).toHaveCount(0);
});

test("guest browsing, upcoming and sold status, authenticated bid and socket reconnect", async ({ browser, page }) => {
  const path = `/auction/item/${marketplace.lot}`;
  await visit(page, `/auction/item/${marketplace.upcoming}`, "Collector’s fixture lot 14");
  await expect(page.getByText("Bidding opens when the auction starts.")).toBeVisible();
  await visit(page, `/auction/item/${marketplace.sold}`, "Sold fixture chronograph");
  await expect(page.getByText("Bidding has ended.")).toBeVisible();
  await visit(page, path, "Heritage chronograph");
  await expect(page.getByRole("link", { name: "Sign in to bid" })).toBeVisible();
  await expect(page.getByText("No bids yet", { exact: true })).toBeVisible();
  await expect(page.getByText("Live updates connected")).toBeVisible();
  await page.getByRole("button", { name: "Zoom image" }).click();
  await expect(page.getByRole("dialog", { name: "Heritage chronograph" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Zoom image" })).toBeFocused();
  const context = await browser.newContext();
  try {
    const bidder = await context.newPage();
    await visit(bidder, path, "Heritage chronograph");
    await bidder.getByRole("link", { name: "Sign in to bid" }).click();
    await bidder.getByLabel("Email").fill(bidderEmail);
    await bidder.getByLabel("Password", { exact: true }).fill(marketplace.password);
    await bidder.getByRole("button", { name: "Login" }).click();
    await expect(bidder).toHaveURL(marketplace.origin + path);
    await bidder.getByLabel("Your bid (₹)").fill("1250.23");
    await bidder.getByRole("button", { name: "Review bid" }).click();
    await expect(page.getByText("₹1,250.23")).toHaveCount(0);
    await bidder.getByRole("button", { name: "Confirm bid" }).click();
    await expect(bidder.getByText("Bid accepted.")).toBeVisible();
    await expect(page.getByText("₹1,250.23", { exact: true })).toBeVisible({ timeout: 12000 });
    await expect(bidder.getByRole("table", { name: "Bids, newest first" })).toContainText("₹1,250.23");

    const socket = page.waitForEvent("websocket");
    marketplace.reconnect();
    await expect(page.getByText("Connecting to live updates. Checking over HTTP.")).toBeVisible();
    await socket;
    await expect(page.getByText("Live updates connected")).toBeVisible();
    await expect(page.getByText("₹1,250.23", { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});
