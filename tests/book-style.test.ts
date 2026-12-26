import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const hexToRgb = (hex: string) => {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) throw new Error(`Не hex-цвет: ${hex}`);
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
};
const luminance = (hex: string) => {
  const c = hexToRgb(hex);
  const f = (v: number) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
};
const contrast = (a: string, b: string) => {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
const rootTokens = () => {
  const css = read("src/ui/style.css");
  const start = css.indexOf(":root {");
  const end = css.indexOf("\n}", start);
  const block = css.slice(start, end);
  const tokens: Record<string, string> = {};
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g))
    tokens[m[1]] = m[2].trim();
  return { css, tokens };
};
const FORBIDDEN_GRUVBOX = [
  "#282828",
  "#1d2021",
  "#3c3836",
  "#504945",
  "#665c54",
  "#928374",
  "#bdae93",
  "#ebdbb2",
  "#fabd2f",
  "#fb4934",
  "#b8bb26",
  "#83a598",
  "#ff7b65",
  "#fbf1c7",
  "#f9f5d7",
  "#d5c4a1",
  "#7c6f64",
  "#af3a03",
  "#536000",
  "#9d0006",
  "#076678",
  "#935400",
];

describe("книжная тема sheet-book-style", () => {
  it("цветовая политика: токены, контраст и отсутствие Gruvbox @ac-status-contrast", () => {
    const { css, tokens } = rootTokens();
    expect(tokens.paper).toBe("#ffffff");
    expect(tokens.ink).toBe("#000000");
    for (const sem of ["danger", "warning", "success", "info"]) {
      expect(tokens[sem], `токен --${sem}`).toMatch(/^#[0-9a-f]{6}$/i);
      for (const bg of ["paper", "desk", "paper-2", "paper-3"]) {
        expect(
          contrast(tokens[sem], tokens[bg]),
          `контраст --${sem} к --${bg}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const gray of ["ink-2", "ink-3"]) {
      for (const bg of ["paper", "desk", "paper-2", "paper-3"]) {
        expect(
          contrast(tokens[gray], tokens[bg]),
          `контраст --${gray} к --${bg}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    const html = read("index.html");
    for (const hex of FORBIDDEN_GRUVBOX) {
      expect(css.toLowerCase(), `Gruvbox ${hex} в style.css`).not.toContain(hex);
      expect(html.toLowerCase(), `Gruvbox ${hex} в index.html`).not.toContain(hex);
    }
    expect(css).not.toMatch(/data-theme/);
    expect(html).not.toMatch(/data-theme/);
    expect(html).toContain('content="#ffffff"');
  });

  it("шрифты: Noto Serif подключён, прежние шрифты убраны @ac-book-fonts", () => {
    const main = read("src/main.tsx");
    expect(main).toContain("@fontsource/noto-serif/");
    expect(main).toContain("@fontsource/noto-sans-runic/");
    for (const old of [
      "@fontsource/aladin",
      "@fontsource/averia-serif-libre",
      "@fontsource/gentium-book-plus",
    ]) {
      expect(main).not.toContain(old);
      expect(read("package.json")).not.toContain(old);
    }
    const { css } = rootTokens();
    expect(css).toContain('"Noto Serif"');
    expect(css).toContain('"Noto Sans Runic"');
    for (const old of ["Aladin", "Averia Serif Libre", "Gentium Book Plus"])
      expect(css).not.toContain(old);
  });

  it("только десктоп: mobile-проект и мобильные проверки убраны @ac-desktop-only", () => {
    const pw = read("playwright.config.ts");
    expect(pw).toContain('name: "desktop"');
    expect(pw).not.toMatch(/name:\s*"mobile"/);
    expect(pw).not.toContain("Pixel 7");
    const pkg = JSON.parse(read("package.json")) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts["test:e2e"]).toContain("e2e/smoke.spec.ts");
    expect(pkg.scripts["test:e2e"]).toContain("e2e/book-style.spec.ts");
    const smoke = read("e2e/smoke.spec.ts");
    expect(smoke).not.toMatch(/width:\s*320/);
    expect(smoke).not.toMatch(/width:\s*390/);
    expect(smoke).not.toContain("mobile-education-budget");
    expect(smoke).not.toContain("mobile-selection-disclosure");
    expect(smoke).toContain("@ac-gear-actions-sticky");
    expect(smoke).toContain("1440");
    expect(smoke).toContain(".step-actions");
    const oldAc = read("tests/sheet-ux-fixes-ac.test.ts");
    expect(oldAc).toContain("@ac-education-mobile");
    expect(oldAc).not.toMatch(/it\.skip\(/);
    expect(existsSync(resolve(root, "e2e/book-style.spec.ts"))).toBe(true);
  });
});
