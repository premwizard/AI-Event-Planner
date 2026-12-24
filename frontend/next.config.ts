import type { NextConfig } from "next";
import { headerRules } from "./src/lib/security-headers";
import { isSecretKey } from "./src/lib/settings";

// Checked before building: once built, the key is already inside the files sent to browsers.
if (isSecretKey(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "")) {
  throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is a secret key. Use the public one");
}

const config: NextConfig = {
  poweredByHeader: false,
  // Next.js would otherwise add its own instruction files to this folder.
  agentRules: false,
  experimental: { agentUpgrade: false },
  headers: async () => headerRules(process.env, process.env.NODE_ENV === "development"),
};

export default config;
