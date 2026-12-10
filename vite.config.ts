import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/fame-fortune_charsheet/",
  plugins: [react()],
  test: {
    include: ["tests/**/*.test.ts"],
    coverage: { include: ["src/engine/**", "src/storage/**"] },
  },
});
