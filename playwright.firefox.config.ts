import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Optional local cross-browser check; the existing Chromium/Pages workflow is unchanged.
export default defineConfig({
  ...base,
  testMatch: [
    "campaign-data.spec.ts",
    "campaign-play.spec.ts",
    "polish.spec.ts",
    "polish-visual.spec.ts",
    "release-fixes.spec.ts",
    "release-visual.spec.ts",
    "expedition.spec.ts",
    "magic-stabilization.spec.ts",
    "stabilization.spec.ts",
    "expedition-visual.spec.ts",
  ],
  projects: [
    {
      name: "firefox",
      use: { browserName: "firefox", viewport: { width: 1280, height: 720 } },
    },
  ],
});
