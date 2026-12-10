import { spawn } from "node:child_process";
import { once } from "node:events";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { io } from "socket.io-client";
import { startMarketplace } from "../e2e/fixture.js";

const fixture = await startMarketplace();
try {
  const binary = process.env.STARKBID_K6 || "k6";
  const script = fileURLToPath(new URL("./load.k6.mjs", import.meta.url));
  const child = spawn(binary, ["run", "--no-color", "--quiet", script], {
    windowsHide: true,
    stdio: "inherit",
    env: { ...process.env, STARKBID_FIXTURE_LOT: fixture.lot, STARKBID_FIXTURE_PASSWORD: fixture.password },
  });
  const [exit] = await once(child, "exit");
  if (exit !== 0) process.exitCode = 1;

  const latencies = await Promise.all(Array.from({ length: 8 }, async () => {
    const start = performance.now();
    const socket = io(fixture.origin, { forceNew: true, transports: ["websocket"], timeout: 4000,
      reconnection: false, extraHeaders: { Origin: fixture.origin } });
    try {
      await new Promise((resolve, reject) => {
        socket.once("connect_error", reject);
        socket.once("connect", () => socket.timeout(4000).emit("auction:subscribe", fixture.lot, (error, reply) =>
          error || !reply?.ok ? reject(new Error("Fixture subscription failed.")) : resolve()));
      });
      return performance.now() - start;
    } finally { socket.disconnect(); }
  }));
  latencies.sort((a, b) => a - b);
  console.log(JSON.stringify({ socketSubscriptions: latencies.length,
    socketP50Ms: Number(latencies[3].toFixed(1)), socketMaxMs: Number(latencies.at(-1).toFixed(1)) }));

  const browser = await chromium.launch({ channel: process.env.CI ? undefined : "chrome" });
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
      try {
        await page.goto(fixture.origin);
        await page.getByRole("heading", { name: "Discover. Bid. Win." }).waitFor();
        await page.evaluate(() => document.fonts.ready);
        const results = await page.evaluate(() => {
          const nav = performance.getEntriesByType("navigation")[0];
          return { responseStartMs: Math.round(nav.responseStart), domInteractiveMs: Math.round(nav.domInteractive),
            observedMs: Math.round(performance.now()), jsResources: performance.getEntriesByType("resource")
              .filter(({ name }) => /\.(jsx?|mjs)(\?|$)/.test(name)).length };
        });
        console.log(JSON.stringify({ browser: "Chrome, local Vite fixture", viewport: width, ...results }));
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
} finally { await fixture.stop(); }
