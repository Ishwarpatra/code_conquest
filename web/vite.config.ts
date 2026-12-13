import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  server: {
    // The backend's default CORS allowlist is exactly http://localhost:5173.
    // strictPort stops Vite from silently moving to 5174, which CORS would reject.
    host: "localhost",
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: "localhost",
    port: 4173,
    strictPort: true,
  },
  build: {
    sourcemap: true,
  },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
    setupFiles: ["test/setup.ts"],
    restoreMocks: true,
    // The flow tests drive whole user journeys against the real handler; 5 s is too tight on slow machines.
    testTimeout: 30_000,
  },
});
