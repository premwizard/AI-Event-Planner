import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  { rules: { "max-lines": ["error", 300], "no-console": "error" } },
  { files: ["scripts/**"], rules: { "no-console": "off" } },
  // The API types are generated, so their length and style are not ours to fix.
  globalIgnores([".next/**", "next-env.d.ts", "src/lib/api-types.ts"]),
]);
