import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // The zip-bomb test compresses ~130 MB and can exceed 5 s on a cold or busy machine.
    testTimeout: 30_000,
    coverage: { reporter: ["text", "lcov"] },
  },
});
