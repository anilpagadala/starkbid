import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

window.matchMedia = (query) => ({
  matches: query.includes("reduced-motion"), media: query,
  addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
});
window.scrollTo = vi.fn();
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.IntersectionObserver = Observer;
window.ResizeObserver = Observer;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
