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
const cssText = () => read("src/ui/style.css");
const parseBlock = (selector: string) => {
  const css = cssText();
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`Нет блока ${selector}`);
  const end = css.indexOf("\n}", start);
  const block = css.slice(start, end);
  const tokens: Record<string, string> = {};
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g))
    tokens[m[1]] = m[2].trim();
  return tokens;
};
const darkTokens = () => parseBlock(":root {");
const lightTokens = () => parseBlock(':root[data-theme="light"] {');
const CONTRAST_PAIRS: [string, string[]][] = [
  ["danger", ["paper", "desk", "paper-2", "paper-3"]],
  ["warning", ["paper", "desk", "paper-2", "paper-3"]],
  ["success", ["paper", "desk", "paper-2", "paper-3"]],
  ["info", ["paper", "desk", "paper-2", "paper-3"]],
  ["ink", ["paper", "desk", "paper-2", "paper-3"]],
  ["ink-2", ["paper", "desk", "paper-2", "paper-3"]],
  ["ink-3", ["paper", "desk", "paper-2", "paper-3"]],
];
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
  it("цветовая политика двух тем: контраст, ахроматичность и отсутствие Gruvbox @ac-status-contrast", () => {
    const dark = darkTokens();
    const light = lightTokens();
    const html = read("index.html");
    for (const [theme, tokens] of [
      ["dark", dark],
      ["light", light],
    ] as const) {
      expect(tokens.paper, `${theme}: --paper`).toBe(
        theme === "dark" ? "#171614" : "#ffffff",
      );
      expect(tokens.ink, `${theme}: --ink`).toBe(
        theme === "dark" ? "#e9e5da" : "#000000",
      );
      for (const [fg, bgs] of CONTRAST_PAIRS) {
        for (const bg of bgs) {
          expect(
            contrast(tokens[fg], tokens[bg]),
            `${theme}: контраст --${fg} к --${bg}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const neutral of [
        "paper",
        "desk",
        "paper-2",
        "paper-3",
        "ink",
        "ink-2",
        "ink-3",
        "rule",
        "rule-light",
        "rule-strong",
        "control-border",
      ]) {
        const c = hexToRgb(tokens[neutral]);
        expect(
          Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b),
          `${theme}: ахроматичность --${neutral}`,
        ).toBeLessThanOrEqual(16);
      }
    }
    const css = cssText();
    const favicon = read("public/favicon.svg");
    for (const hex of FORBIDDEN_GRUVBOX) {
      expect(css.toLowerCase(), `Gruvbox ${hex} в style.css`).not.toContain(hex);
      expect(html.toLowerCase(), `Gruvbox ${hex} в index.html`).not.toContain(hex);
      expect(favicon.toLowerCase(), `Gruvbox ${hex} в favicon.svg`).not.toContain(hex);
    }
    expect(favicon).toContain("#171614");
    expect(favicon).toContain("#e9e5da");
    expect(css).toContain(':root[data-theme="light"]');
    expect(css).not.toMatch(/data-theme="dark"/);
    expect(html).not.toMatch(/data-theme/);
    expect(html).toContain('content="#0d0d0c"');
    expect(css).toContain("color-scheme: dark");
    expect(css).toContain("color-scheme: light");
  });

  it("тёмная палитра «ночная бумага»: точные токены и контраст @ac-dark-palette", () => {
    const dark = darkTokens();
    const exact: Record<string, string> = {
      paper: "#171614",
      desk: "#0d0d0c",
      "paper-2": "#211f1c",
      "paper-3": "#2a2824",
      ink: "#e9e5da",
      "ink-2": "#b3aea3",
      "ink-3": "#969086",
      rule: "#3a3732",
      "rule-light": "#2c2a26",
      "rule-strong": "#d7d2c7",
      "control-border": "#777268",
      danger: "#f29a8a",
      warning: "#e8bf6a",
      success: "#a8cc92",
      info: "#9cc4dc",
      focus: "#e9e5da",
      "danger-bg": "#2e1b18",
      "warning-bg": "#2b2417",
      "success-bg": "#1c2a1c",
      "info-bg": "#17242b",
    };
    for (const [name, value] of Object.entries(exact)) {
      expect(dark[name], `--${name}`).toBe(value);
    }
    for (const [fg, bgs] of CONTRAST_PAIRS) {
      for (const bg of bgs) {
        expect(
          contrast(dark[fg], dark[bg]),
          `контраст --${fg} к --${bg}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(luminance(dark.paper)).toBeLessThanOrEqual(0.05);
    expect(luminance(dark.ink)).toBeGreaterThanOrEqual(0.7);
  });

  it("светлая палитра: точные токены, контраст и ахроматичность @ac-light-theme", () => {
    const light = lightTokens();
    const exact: Record<string, string> = {
      paper: "#ffffff",
      desk: "#eeede8",
      "paper-2": "#f4f2ee",
      "paper-3": "#ebe8e2",
      ink: "#000000",
      "ink-2": "#4d4a44",
      "ink-3": "#6b6862",
      rule: "#c9c6bf",
      "rule-light": "#e6e3dd",
      "rule-strong": "#1a1a1a",
      "control-border": "#7f7c76",
      danger: "#8a1f11",
      warning: "#7a5200",
      success: "#2f5a2f",
      info: "#2c4f66",
      "danger-bg": "#fbf2f0",
      "warning-bg": "#fbf7ec",
      "success-bg": "#f0f5f0",
      "info-bg": "#f0f4f7",
      focus: "#000000",
    };
    for (const [name, value] of Object.entries(exact))
      expect(light[name], `--${name}`).toBe(value);
    for (const [fg, bgs] of CONTRAST_PAIRS)
      for (const bg of bgs)
        expect(contrast(light[fg], light[bg]), `${fg} на ${bg}`).toBeGreaterThanOrEqual(4.5);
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
    const css = cssText();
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
