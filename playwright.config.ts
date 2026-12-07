import { defineConfig } from "@playwright/test";

export default defineConfig({
  workers: 1,
  testDir: "./tests/e2e",
  use: { baseURL: "http://127.0.0.1:5173" },
  webServer: [
    { command: "npm run dev:api", url: "http://127.0.0.1:3001/api/v1/health" },
    {
      command: "npm run dev",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: process.env.PB_E2E_REUSE_WEB === "true",
    },
  ],
});
