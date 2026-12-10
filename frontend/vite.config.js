import { fileURLToPath } from "node:url";
import { cwd } from "node:process";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, cwd(), "STARKBID_DEV_");
  return {
    plugins: [react()],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    test: {
      environment: "jsdom",
      include: ["tests/unit/**/*.test.jsx"],
      setupFiles: ["./tests/unit/setup.js"],
    },
    server: {
      strictPort: true,
      proxy: {
        "/api": {
          target: env.STARKBID_DEV_API_TARGET || "http://localhost:5000",
          changeOrigin: true,
        },
        "/socket.io": {
          target: env.STARKBID_DEV_API_TARGET || "http://localhost:5000",
          changeOrigin: true,
          ws: true,
        },
      },
    },
  };
});
