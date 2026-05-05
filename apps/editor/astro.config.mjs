import { defineConfig } from "astro/config";

// Static SPA shell. PKCE login + token storage live in /login-shell.js.
// Runtime config (cognito domain, client id, region) is fetched from
// /config.json — written into the bucket by SST after build (see
// packages/infra/sst.config.ts), so the bundle stays free of build-time
// substitutions.
export default defineConfig({
  output: "static",
  build: {
    assets: "_assets",
  },
});
