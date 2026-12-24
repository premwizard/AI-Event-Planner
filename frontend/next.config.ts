import type { NextConfig } from "next";
import { headerRules } from "./src/lib/security-headers";

const config: NextConfig = {
  poweredByHeader: false,
  // Its badge covers part of the page in the demo. Errors still show.
  devIndicators: false,
  // Next.js would otherwise add its own instruction files to this folder.
  agentRules: false,
  experimental: { agentUpgrade: false },
  headers: async () => headerRules(process.env, process.env.NODE_ENV === "development"),
};

export default config;
