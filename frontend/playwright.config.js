import process from "node:process";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.js",
  workers: 1,
  timeout: 45000,
  fullyParallel: false,
  use: { channel: process.env.CI ? undefined : "chrome", headless: true, reducedMotion: "reduce", screenshot: "only-on-failure" },
});
