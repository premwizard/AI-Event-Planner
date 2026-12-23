import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/helpers/setup.ts"],
    // Addresses under .test never resolve, so a missed fake cannot reach a real server.
    env: {
      NEXT_PUBLIC_API_URL: "https://api.test",
      NEXT_PUBLIC_SUPABASE_URL: "https://auth.test",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-test-key",
    },
    // Two workers keep the run usable on a machine with little memory.
    maxWorkers: 2,
    restoreMocks: true,
  },
});
