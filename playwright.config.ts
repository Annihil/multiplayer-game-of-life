import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3179";

export default defineConfig({
  testDir: "./tests",
  testMatch: "browser.ts",
  use: { baseURL, viewport: { width: 1440, height: 900 } },
  workers: 1,
  projects: [
    { name: "chrome", use: { browserName: "chromium", channel: "chromium" } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: {
    command: "bun server.js",
    cwd: "dist",
    env: { PORT: "3179" },
    url: baseURL + "/health",
  },
});
