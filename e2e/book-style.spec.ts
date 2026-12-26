import { test, expect, type Page } from "@playwright/test";
import { importCharacter, uploadJson, waitForSavedCharacter } from "./helpers";
import { person, magician, trained, randomDice } from "../tests/helpers";
import { finishCreation, setCreationStage } from "../src/engine/character";
import { rollTraits } from "../src/engine/core";
import type { Character } from "../src/model/character";

type Stage = Parameters<typeof setCreationStage>[1];

const THEME_KEY = "psiu:fame-fortune:theme";
const CHARACTERS_KEY = "psiu:fame-fortune:characters:v1";
const WIDTHS = [1280, 1440, 1920] as const;

function campaign(name = "Кенхельм"): Character {
  const c = person();
  c.identity.name = name;
  finishCreation(c);
  return c;
}

function magical(): Character {
  const c = magician();
  finishCreation(c);
  return c;
}

function creation(
  stage: Stage,
  opts: { name?: string; manual?: boolean } = {},
): Character {
  const c = person();
  c.mode = "creation";
  c.generation.manual = opts.manual ?? true;
  if (opts.name !== undefined) c.identity.name = opts.name;
  if (stage === "equipment") {
    c.generation.capitalRoll = [6, 6];
    c.money.gold = 10;
  }
  setCreationStage(c, stage);
  return c;
}

function rolledCreation(): Character {
  const c = person();
  c.mode = "creation";
  c.generation.manual = false;
  setCreationStage(c, "traits");
  rollTraits(c, randomDice(2, 6, 4, 6, 4, 3, 1, 5, 6, 6, 6, 4, 6, 6));
  return c;
}

async function openWelcome(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./");
  await expect(page.locator(".welcome")).toBeVisible();
}

async function freshWelcome(page: Page, theme?: ThemeName) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  if (theme)
    await page.evaluate(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_KEY, theme] as const,
    );
  await page.reload();
  await page.mouse.move(0, 0);
  await expect(page.locator(".welcome")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme ?? "dark");
}

async function openCharacter(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c, "book-style.json");
  await waitForSavedCharacter(page, c.id);
  await expect(page.locator(".character-bar")).toBeVisible();
}

async function clickTab(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Разделы листа" })
    .getByRole("button", { name, exact: true })
    .click();
  await page.waitForTimeout(100);
}

const color = (s: string) => {
  const hex = s.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`Цвет не разобран: ${s}`);
  const [r, g, b, a = 1] = m[1].split(",").map((x) => parseFloat(x));
  return { r, g, b, a };
};
const luminance = (s: string) => {
  const c = color(s);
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

type ThemeName = "dark" | "light";

async function tokensOf(page: Page) {
  return page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const v = (name: string) => cs.getPropertyValue(name).trim();
    return {
      paper: v("--paper"),
      desk: v("--desk"),
      paper2: v("--paper-2"),
      paper3: v("--paper-3"),
      ink: v("--ink"),
      ink2: v("--ink-2"),
      ink3: v("--ink-3"),
      rule: v("--rule"),
      ruleLight: v("--rule-light"),
      ruleStrong: v("--rule-strong"),
      controlBorder: v("--control-border"),
      danger: v("--danger"),
      warning: v("--warning"),
      success: v("--success"),
      info: v("--info"),
      dangerBg: v("--danger-bg"),
      warningBg: v("--warning-bg"),
      successBg: v("--success-bg"),
      infoBg: v("--info-bg"),
      focus: v("--focus"),
    };
  });
}
const same = (a: string, b: string) => {
  const x = color(a);
  const y = color(b);
  return (
    Math.abs(x.r - y.r) <= 2 &&
    Math.abs(x.g - y.g) <= 2 &&
    Math.abs(x.b - y.b) <= 2 &&
    Math.abs(x.a - y.a) <= 0.02
  );
};
async function setStoredTheme(page: Page, theme: ThemeName) {
  await page.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    [THEME_KEY, theme] as const,
  );
  await page.reload();
  await page.mouse.move(0, 0);
  await expect(page.locator(".app-shell")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}
async function toggleThemeButton(page: Page) {
  const name = await page.evaluate(() =>
    document.documentElement.dataset.theme === "dark"
      ? "Светлая тема"
      : "Тёмная тема",
  );
  await page.getByRole("button", { name, exact: true }).click();
  await page.waitForTimeout(80);
}
async function ensureTheme(page: Page, theme: ThemeName) {
  const current = await page.evaluate(() => document.documentElement.dataset.theme);
  if (current !== theme) await toggleThemeButton(page);
}

test("книжный шрифт Noto Serif применён ко всей типографике @ac-book-fonts", async ({
  page,
}) => {
  await openWelcome(page);
  const welcome = await page.evaluate(async () => {
    await document.fonts.ready;
    const fam = (sel: string) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).fontFamily : "";
    };
    const sample = (tag: string) => {
      const el = document.createElement(tag);
      el.textContent = "Проба";
      document.querySelector(".app-shell")!.append(el);
      const f = getComputedStyle(el).fontFamily;
      el.remove();
      return f;
    };
    return {
      body: fam("body"),
      paragraph: fam(".welcome-intro"),
      h1: fam("h1"),
      h2: sample("h2"),
      h3: sample("h3"),
      h4: sample("h4"),
      button: fam(".welcome-actions button"),
      rune: fam(".brand-mark"),
      families: [...document.fonts].map((f) => f.family.replace(/^["']|["']$/g, "")),
      serifReady: document.fonts.check('16px "Noto Serif"'),
    };
  });
  for (const f of [
    welcome.body,
    welcome.paragraph,
    welcome.h1,
    welcome.h2,
    welcome.h3,
    welcome.h4,
    welcome.button,
  ])
    expect(f).toContain("Noto Serif");
  expect(welcome.rune).toContain("Noto Sans Runic");
  expect(welcome.serifReady).toBe(true);
  for (const old of ["Aladin", "Averia Serif Libre", "Gentium Book Plus"])
    expect(welcome.families).not.toContain(old);
  expect(welcome.families).toContain("Noto Serif");

  await openCharacter(page, creation("traits"));
  const controls = await page.evaluate(() => ({
    input: getComputedStyle(document.querySelector("input")!).fontFamily,
    cell: getComputedStyle(document.querySelector("table td, table th")!)
      .fontFamily,
  }));
  expect(controls.input).toContain("Noto Serif");
  expect(controls.cell).toContain("Noto Serif");
});

test("книжная типографическая шкала @ac-type-scale", async ({ page }) => {
  await openWelcome(page);
  const title = await page.evaluate(() => {
    const q = (sel: string) => {
      const el = document.querySelector(sel)!;
      const s = getComputedStyle(el);
      return {
        size: parseFloat(s.fontSize),
        weight: parseInt(s.fontWeight, 10),
        spacing: s.letterSpacing === "normal" ? 0 : parseFloat(s.letterSpacing),
        style: s.fontStyle,
        transform: s.textTransform,
      };
    };
    return {
      h1: q(".welcome-title h1"),
      subtitle: q(".welcome-subtitle"),
      tagline: q(".welcome-tagline"),
    };
  });
  expect(title.h1.size).toBe(48);
  expect(title.h1.weight).toBeGreaterThanOrEqual(700);
  expect(title.h1.spacing).toBeGreaterThanOrEqual(48 * 0.02);
  expect(title.subtitle.size).toBe(28);
  expect(title.subtitle.spacing).toBeGreaterThanOrEqual(28 * 0.02);
  expect(title.tagline.size).toBe(15);
  expect(title.tagline.style).toBe("italic");
  expect(title.tagline.transform).toBe("uppercase");
  expect(title.tagline.spacing).toBeGreaterThan(0);

  await openCharacter(page, campaign());
  const sheet = await page.evaluate(() => {
    const q = (sel: string) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const s = getComputedStyle(el);
      return {
        size: parseFloat(s.fontSize),
        weight: parseInt(s.fontWeight, 10),
        line: parseFloat(s.lineHeight),
      };
    };
    return {
      body: q("body")!,
      h1: q(".character-bar h1")!,
      h2: q(".section-heading h2")!,
      h3: q(".section h3")!,
      meta: q(".character-meta")!,
      label: q(".field > span")!,
    };
  });
  expect(sheet.body.size).toBe(16);
  expect(sheet.body.line / sheet.body.size).toBeGreaterThanOrEqual(1.55);
  expect(sheet.body.line / sheet.body.size).toBeLessThanOrEqual(1.6);
  expect(sheet.h1.size).toBe(32);
  expect(sheet.h1.weight).toBeGreaterThanOrEqual(700);
  expect(sheet.h2.size).toBe(22);
  expect(sheet.h2.weight).toBeGreaterThanOrEqual(700);
  expect(sheet.h3.size).toBe(18);
  expect(sheet.h3.weight).toBeGreaterThanOrEqual(700);
  expect(sheet.meta.size).toBeGreaterThanOrEqual(13);
  expect(sheet.meta.size).toBeLessThanOrEqual(14);
  expect(sheet.label.size).toBeGreaterThanOrEqual(13);
  expect(sheet.label.size).toBeLessThanOrEqual(14);

  await openCharacter(page, rolledCreation());
  await expect(page.locator(".traits-results")).toBeVisible();
  const traitTable = await page.evaluate(() => {
    const size = (sel: string) =>
      parseFloat(getComputedStyle(document.querySelector(sel)!).fontSize);
    return {
      name: size(".traits-results tbody th"),
      rating: size(".traits-results tbody td:not(.numeric)"),
      numeric: size(".traits-results .numeric"),
      numericWeight: parseInt(
        getComputedStyle(document.querySelector(".traits-results .numeric")!)
          .fontWeight,
        10,
      ),
      roll: size(".traits-results .trait-roll"),
      head: size(".traits-results thead th"),
    };
  });
  expect(traitTable.rating).toBe(16);
  expect(traitTable.numericWeight).toBeGreaterThanOrEqual(700);
  expect(traitTable.name).toBeGreaterThanOrEqual(15);
  expect(traitTable.name).toBeLessThanOrEqual(16);
  expect(traitTable.numeric).toBeGreaterThanOrEqual(22);
  expect(traitTable.numeric).toBeLessThanOrEqual(24);
  expect(traitTable.roll).toBeGreaterThanOrEqual(14);
  expect(traitTable.roll).toBeLessThanOrEqual(15);
  expect(traitTable.head).toBeGreaterThanOrEqual(13);
  expect(traitTable.head).toBeLessThanOrEqual(14);
  const traitNames = await page.evaluate(() => {
    const lines = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    };
    return [...document.querySelectorAll(".traits-results tbody th")].map((el) => ({
      text: el.textContent ?? "",
      lines: lines(el),
    }));
  });
  for (const item of traitNames)
    expect(item.lines, `перенос внутри слова: «${item.text}»`).toBe(1);

  await openCharacter(page, campaign());
  await page.getByText("Черты и общие сведения", { exact: true }).click();
  await page.waitForTimeout(150);
  const cell = await page.evaluate(() =>
    parseFloat(
      getComputedStyle(document.querySelector("table.trait-table td")!).fontSize,
    ),
  );
  expect(cell).toBeGreaterThanOrEqual(13);
  expect(cell).toBeLessThanOrEqual(14);
});

test("тёмная тема по умолчанию без сохранённого выбора @ac-dark-default", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./");
  await expect(page.locator(".welcome")).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), THEME_KEY)).toBeNull();
  const t = await tokensOf(page);
  const welcome = await page.evaluate(() => {
    const sheet = getComputedStyle(document.querySelector(".app-shell")!);
    const body = getComputedStyle(document.body);
    return {
      sheetBg: sheet.backgroundColor,
      deskBg: body.backgroundColor,
      h1: getComputedStyle(document.querySelector(".welcome h1")!).color,
      intro: getComputedStyle(document.querySelector(".welcome-intro")!).color,
      body: body.color,
      dataTheme: document.documentElement.dataset.theme,
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      meta: document.querySelector('meta[name="theme-color"]')!.getAttribute("content"),
      toggle: document.querySelector(".theme-toggle")?.textContent ?? "",
    };
  });
  expect(welcome.dataTheme).toBe("dark");
  expect(welcome.colorScheme).toBe("dark");
  expect(same(welcome.sheetBg, t.paper)).toBe(true);
  expect(same(welcome.deskBg, t.desk)).toBe(true);
  expect(same(welcome.h1, t.ink)).toBe(true);
  expect(same(welcome.intro, t.ink)).toBe(true);
  expect(same(welcome.body, t.ink)).toBe(true);
  expect(welcome.meta).toBe("#0d0d0c");
  expect(welcome.toggle).toBe("Светлая тема");
  expect(await page.evaluate((k) => localStorage.getItem(k), THEME_KEY)).toBeNull();

  // Неизвестное значение ключа — тоже тёмная тема; ключ не удаляется.
  await page.evaluate((k) => localStorage.setItem(k, "sepia"), THEME_KEY);
  await page.reload();
  await expect(page.locator(".welcome")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
  expect(await page.evaluate((k) => localStorage.getItem(k), THEME_KEY)).toBe("sepia");
  await page.evaluate((k) => localStorage.removeItem(k), THEME_KEY);

  const c = campaign();
  await openCharacter(page, c);
  const sheet = await page.evaluate(() => {
    const meta = getComputedStyle(document.querySelector(".character-meta")!);
    return {
      bg: getComputedStyle(document.querySelector(".app-shell")!).backgroundColor,
      paragraph: getComputedStyle(document.querySelector(".state-line")!).color,
      strong: getComputedStyle(document.querySelector(".summary-strip strong")!).color,
      trait: getComputedStyle(document.querySelector(".trait-value")!).color,
      meta: meta.color,
      label: getComputedStyle(document.querySelector(".field > span")!).color,
      metaBg: getComputedStyle(document.querySelector(".app-shell")!).backgroundColor,
      toggle: document.querySelector(".theme-toggle")?.textContent ?? "",
      dataTheme: document.documentElement.dataset.theme,
    };
  });
  expect(sheet.dataTheme).toBe("dark");
  expect(same(sheet.bg, t.paper)).toBe(true);
  expect(same(sheet.paragraph, t.ink)).toBe(true);
  expect(same(sheet.strong, t.ink)).toBe(true);
  expect(same(sheet.trait, t.ink)).toBe(true);
  expect(contrast(sheet.meta, sheet.metaBg)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(sheet.label, sheet.metaBg)).toBeGreaterThanOrEqual(4.5);
  expect(sheet.toggle).toBe("Светлая тема");
  const keys = await page.evaluate(
    ([themeKey, charactersKey]) => ({
      theme: localStorage.getItem(themeKey),
      characters: localStorage.getItem(charactersKey),
    }),
    [THEME_KEY, CHARACTERS_KEY] as const,
  );
  expect(keys.theme).toBeNull();
  expect(JSON.parse(keys.characters!).character.id).toBe(c.id);
});

test("светлая тема по сохранённому выбору @ac-light-theme", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./");
  await page.evaluate((k) => localStorage.setItem(k, "light"), THEME_KEY);
  await page.reload();
  await expect(page.locator(".welcome")).toBeVisible();
  const t = await tokensOf(page);
  const welcome = await page.evaluate(() => {
    const sheet = getComputedStyle(document.querySelector(".app-shell")!);
    const body = getComputedStyle(document.body);
    return {
      sheetBg: sheet.backgroundColor,
      deskBg: body.backgroundColor,
      h1: getComputedStyle(document.querySelector(".welcome h1")!).color,
      intro: getComputedStyle(document.querySelector(".welcome-intro")!).color,
      body: body.color,
      dataTheme: document.documentElement.dataset.theme,
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      meta: document.querySelector('meta[name="theme-color"]')!.getAttribute("content"),
      toggle: document.querySelector(".theme-toggle")?.textContent ?? "",
    };
  });
  expect(welcome.dataTheme).toBe("light");
  expect(welcome.colorScheme).toBe("light");
  expect(welcome.sheetBg).toBe("rgb(255, 255, 255)");
  expect(same(welcome.deskBg, t.desk)).toBe(true);
  expect(luminance(welcome.deskBg)).toBeGreaterThanOrEqual(0.75);
  expect(welcome.h1).toBe("rgb(0, 0, 0)");
  expect(welcome.intro).toBe("rgb(0, 0, 0)");
  expect(welcome.body).toBe("rgb(0, 0, 0)");
  expect(welcome.meta).toBe("#eeede8");
  expect(welcome.toggle).toBe("Тёмная тема");
  const lightExact: Record<string, string> = {
    paper: "#ffffff",
    desk: "#eeede8",
    paper2: "#f4f2ee",
    paper3: "#ebe8e2",
    ink: "#000000",
    ink2: "#4d4a44",
    ink3: "#6b6862",
    rule: "#c9c6bf",
    ruleLight: "#e6e3dd",
    ruleStrong: "#1a1a1a",
    controlBorder: "#7f7c76",
    danger: "#8a1f11",
    warning: "#7a5200",
    success: "#2f5a2f",
    info: "#2c4f66",
    dangerBg: "#fbf2f0",
    warningBg: "#fbf7ec",
    successBg: "#f0f5f0",
    infoBg: "#f0f4f7",
    focus: "#000000",
  };
  for (const [key, value] of Object.entries(lightExact))
    expect(t[key as keyof typeof t], `светлый токен ${key}`).toBe(value);
  const lightGeometry = await page.evaluate(() => ({
    sheetW: document.querySelector(".app-shell")!.getBoundingClientRect().width,
    mainW: document.querySelector("main")!.getBoundingClientRect().width,
  }));
  expect(lightGeometry.sheetW).toBeGreaterThanOrEqual(981);
  expect(lightGeometry.sheetW).toBeLessThanOrEqual(985);
  expect(Math.abs(lightGeometry.mainW - 829.5)).toBeLessThanOrEqual(3);
  expect(await page.evaluate((k) => localStorage.getItem(k), THEME_KEY)).toBe("light");

  const c = campaign();
  await openCharacter(page, c);
  const sheet = await page.evaluate(() => {
    const meta = getComputedStyle(document.querySelector(".character-meta")!);
    return {
      paragraph: getComputedStyle(document.querySelector(".state-line")!).color,
      strong: getComputedStyle(document.querySelector(".summary-strip strong")!).color,
      trait: getComputedStyle(document.querySelector(".trait-value")!).color,
      meta: meta.color,
      label: getComputedStyle(document.querySelector(".field > span")!).color,
      metaBg: getComputedStyle(document.querySelector(".app-shell")!).backgroundColor,
    };
  });
  expect(sheet.paragraph).toBe("rgb(0, 0, 0)");
  expect(sheet.strong).toBe("rgb(0, 0, 0)");
  expect(sheet.trait).toBe("rgb(0, 0, 0)");
  expect(contrast(sheet.meta, sheet.metaBg)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(sheet.label, sheet.metaBg)).toBeGreaterThanOrEqual(4.5);

  await page.reload();
  await expect(page.locator(".character-bar h1")).toBeVisible();
  const keys = await page.evaluate(
    ([themeKey, charactersKey]) => ({
      theme: localStorage.getItem(themeKey),
      characters: localStorage.getItem(charactersKey),
    }),
    [THEME_KEY, CHARACTERS_KEY] as const,
  );
  expect(keys.theme).toBe("light");
  expect(JSON.parse(keys.characters!).character.id).toBe(c.id);
  await expect(
    page.getByRole("heading", { name: c.identity.name, exact: true }),
  ).toBeVisible();
});

test("переключатель темы в шапке: светлая, тёмная, сохранение и клавиатура @ac-theme-toggle", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./");
  await expect(page.locator(".welcome")).toBeVisible();
  // Старое значение «dark» читается и даёт тёмную тему.
  await page.evaluate((k) => localStorage.setItem(k, "dark"), THEME_KEY);
  await page.reload();
  await expect(page.locator(".welcome")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
  const darkTokens = await tokensOf(page);
  expect(darkTokens.paper).toBe("#171614");
  const toggleBox = await page.evaluate(() => {
    const b = document.querySelector(".theme-toggle")!.getBoundingClientRect();
    const m = document.querySelector(".masthead")!.getBoundingClientRect();
    return { gap: m.right - b.right, w: b.width, h: b.height };
  });
  expect(toggleBox.gap).toBeLessThanOrEqual(4);
  expect(toggleBox.w).toBeGreaterThan(0);
  expect(toggleBox.h).toBeGreaterThan(0);

  // Фокус с клавиатуры на переключателе виден.
  await page.locator(".brand").focus();
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => document.activeElement?.classList.contains("theme-toggle")),
  ).toBe(true);
  const outline = await page.evaluate(() => {
    const s = getComputedStyle(document.activeElement!);
    return {
      style: s.outlineStyle,
      width: parseFloat(s.outlineWidth),
      color: s.outlineColor,
    };
  });
  expect(outline.style).toBe("solid");
  expect(outline.width).toBeGreaterThanOrEqual(2);
  expect(same(outline.color, darkTokens.focus)).toBe(true);

  // Enter → светлая тема.
  await page.keyboard.press("Enter");
  await page.waitForTimeout(120);
  const lightState = await page.evaluate(() => ({
    dataTheme: document.documentElement.dataset.theme,
    colorScheme: getComputedStyle(document.documentElement).colorScheme,
    bg: getComputedStyle(document.querySelector(".app-shell")!).backgroundColor,
    meta: document.querySelector('meta[name="theme-color"]')!.getAttribute("content"),
    toggle: document.querySelector(".theme-toggle")?.textContent ?? "",
    stored: localStorage.getItem("psiu:fame-fortune:theme"),
  }));
  expect(lightState.dataTheme).toBe("light");
  expect(lightState.colorScheme).toBe("light");
  expect(lightState.bg).toBe("rgb(255, 255, 255)");
  expect(lightState.meta).toBe("#eeede8");
  expect(lightState.toggle).toBe("Тёмная тема");
  expect(lightState.stored).toBe("light");

  await page.reload();
  await expect(page.locator(".welcome")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
  expect(await page.evaluate(() => document.querySelector(".theme-toggle")?.textContent)).toBe("Тёмная тема");

  await toggleThemeButton(page);
  const backDark = await page.evaluate(() => ({
    dataTheme: document.documentElement.dataset.theme,
    bg: getComputedStyle(document.querySelector(".app-shell")!).backgroundColor,
    meta: document.querySelector('meta[name="theme-color"]')!.getAttribute("content"),
    toggle: document.querySelector(".theme-toggle")?.textContent ?? "",
    stored: localStorage.getItem("psiu:fame-fortune:theme"),
  }));
  expect(backDark.dataTheme).toBe("dark");
  expect(backDark.bg).toBe("rgb(23, 22, 20)");
  expect(backDark.meta).toBe("#0d0d0c");
  expect(backDark.toggle).toBe("Светлая тема");
  expect(backDark.stored).toBe("dark");

  // На листе персонажа: переключатель виден, ключ листа не меняется.
  const c = campaign();
  await openCharacter(page, c);
  const before = await page.evaluate((k) => localStorage.getItem(k), CHARACTERS_KEY);
  await toggleThemeButton(page);
  const sheetLight = await page.evaluate(() => ({
    dataTheme: document.documentElement.dataset.theme,
    toggle: document.querySelector(".theme-toggle")?.textContent ?? "",
    strong: getComputedStyle(document.querySelector(".summary-strip strong")!).color,
    meta: document.querySelector('meta[name="theme-color"]')!.getAttribute("content"),
    stored: localStorage.getItem("psiu:fame-fortune:theme"),
  }));
  expect(sheetLight.dataTheme).toBe("light");
  expect(sheetLight.toggle).toBe("Тёмная тема");
  expect(sheetLight.strong).toBe("rgb(0, 0, 0)");
  expect(sheetLight.meta).toBe("#eeede8");
  expect(sheetLight.stored).toBe("light");
  const after = await page.evaluate((k) => localStorage.getItem(k), CHARACTERS_KEY);
  expect(after).toBe(before);
  expect(JSON.parse(after!).character.id).toBe(c.id);

  await page.reload();
  await expect(page.locator(".character-bar h1")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
  await toggleThemeButton(page);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
  expect(
    await page.evaluate(
      () => getComputedStyle(document.querySelector(".app-shell")!).backgroundColor,
    ),
  ).toBe("rgb(23, 22, 20)");
});

test("тёмная палитра «ночная бумага»: токены, контраст и вычисленные цвета @ac-dark-palette", async ({
  page,
}) => {
  await openCharacter(page, campaign());
  const t = await tokensOf(page);
  expect(t.paper).toBe("#171614");
  expect(t.desk).toBe("#0d0d0c");
  expect(t.paper2).toBe("#211f1c");
  expect(t.paper3).toBe("#2a2824");
  expect(t.ink).toBe("#e9e5da");
  expect(t.ink2).toBe("#b3aea3");
  expect(t.ink3).toBe("#969086");
  expect(t.rule).toBe("#3a3732");
  expect(t.ruleLight).toBe("#2c2a26");
  expect(t.ruleStrong).toBe("#d7d2c7");
  expect(t.controlBorder).toBe("#777268");
  expect(t.danger).toBe("#f29a8a");
  expect(t.warning).toBe("#e8bf6a");
  expect(t.success).toBe("#a8cc92");
  expect(t.info).toBe("#9cc4dc");
  expect(t.dangerBg).toBe("#2e1b18");
  expect(t.warningBg).toBe("#2b2417");
  expect(t.successBg).toBe("#1c2a1c");
  expect(t.infoBg).toBe("#17242b");
  expect(t.focus).toBe("#e9e5da");
  for (const fg of [t.ink, t.ink2, t.ink3, t.danger, t.warning, t.success, t.info])
    for (const bg of [t.paper, t.desk, t.paper2, t.paper3])
      expect(contrast(fg, bg), `${fg} на ${bg}`).toBeGreaterThanOrEqual(4.5);
  for (const neutral of [t.paper, t.desk, t.paper2, t.paper3, t.ink, t.ink2, t.ink3, t.rule, t.ruleLight, t.ruleStrong, t.controlBorder]) {
    const c = color(neutral);
    expect(Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b), `ахроматичность ${neutral}`).toBeLessThanOrEqual(16);
  }
  const sheet = await page.evaluate(() => ({
    dataTheme: document.documentElement.dataset.theme,
    colorScheme: getComputedStyle(document.documentElement).colorScheme,
    bg: getComputedStyle(document.querySelector(".app-shell")!).backgroundColor,
    color: getComputedStyle(document.querySelector(".app-shell")!).color,
    meta: document.querySelector('meta[name="theme-color"]')!.getAttribute("content"),
  }));
  expect(sheet.dataTheme).toBe("dark");
  expect(sheet.colorScheme).toBe("dark");
  expect(same(sheet.bg, t.paper)).toBe(true);
  expect(same(sheet.color, t.ink)).toBe(true);
  expect(sheet.meta).toBe("#0d0d0c");

  await openCharacter(page, creation("traits"));
  const controls = await page.evaluate(() => {
    const primary = document.querySelector(".step-actions .primary")!;
    const inp = document.querySelector("input")!;
    inp.focus();
    const ps = getComputedStyle(primary);
    const is = getComputedStyle(inp);
    return {
      primaryBg: ps.backgroundColor,
      primaryColor: ps.color,
      inputBg: is.backgroundColor,
      inputColor: is.color,
      inputBorder: is.borderTopColor,
      outlineStyle: is.outlineStyle,
      outlineWidth: parseFloat(is.outlineWidth),
      outlineColor: is.outlineColor,
    };
  });
  expect(same(controls.primaryBg, t.ink)).toBe(true);
  expect(same(controls.primaryColor, t.paper)).toBe(true);
  expect(same(controls.inputBg, t.paper)).toBe(true);
  expect(same(controls.inputColor, t.ink)).toBe(true);
  expect(same(controls.inputBorder, t.controlBorder)).toBe(true);
  expect(controls.outlineStyle).toBe("solid");
  expect(controls.outlineWidth).toBeGreaterThanOrEqual(2);
  expect(same(controls.outlineColor, t.focus)).toBe(true);
});

test("лист 260 мм и колонка 220 мм на всех экранах @ac-a4-sheet", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const screens: {
    name: string;
    character: Character | null;
    after?: () => Promise<void>;
  }[] = [
    { name: "welcome", character: null },
    { name: "traits", character: creation("traits") },
    { name: "origin", character: creation("origin") },
    { name: "education", character: creation("education") },
    { name: "equipment", character: creation("equipment") },
    { name: "review", character: creation("review") },
    { name: "sheet", character: campaign() },
    {
      name: "inventory",
      character: campaign(),
      after: () => clickTab(page, "Имущество"),
    },
    {
      name: "magic",
      character: magical(),
      after: () => clickTab(page, "Магия"),
    },
  ];
  const measure = () =>
    page.evaluate(() => {
      const sheet = document.querySelector(".app-shell")!;
      const main = document.querySelector("main")!;
      const sr = sheet.getBoundingClientRect();
      const mr = main.getBoundingClientRect();
      const s = getComputedStyle(sheet);
      return {
        sheetW: sr.width,
        sheetCx: sr.x + sr.width / 2,
        sheetH: sr.height,
        mainW: mr.width,
        bg: s.backgroundColor,
        border: parseFloat(s.borderTopWidth),
        shadow: s.boxShadow,
        scrollW: document.documentElement.scrollWidth,
        innerW: innerWidth,
      };
    });
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("./");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.locator(".welcome")).toBeVisible();
    for (const screen of screens) {
      if (screen.character) {
        await page.goto("./");
        await importCharacter(page, screen.character, "book-style.json");
        await waitForSavedCharacter(page, screen.character.id);
        await expect(page.locator(".character-bar")).toBeVisible();
        if (screen.after) await screen.after();
      }
      const m = await measure();
      expect(m.sheetW, `${screen.name}@${width}: ширина листа`).toBeGreaterThanOrEqual(981);
      expect(m.sheetW, `${screen.name}@${width}: ширина листа`).toBeLessThanOrEqual(985);
      expect(
        Math.abs(m.sheetCx - width / 2),
        `${screen.name}@${width}: центрирование листа`,
      ).toBeLessThanOrEqual(1.5);
      expect(m.bg, `${screen.name}@${width}: фон листа`).toBe(
        "rgb(23, 22, 20)",
      );
      expect(m.border, `${screen.name}@${width}: рамка`).toBeLessThanOrEqual(1);
      expect(m.border).toBeGreaterThan(0);
      expect(m.shadow, `${screen.name}@${width}: тень`).not.toBe("none");
      expect(Math.abs(m.mainW - 829.5), `${screen.name}@${width}: колонка`).toBeLessThanOrEqual(3);
      expect(m.scrollW, `${screen.name}@${width}: горизонтальная прокрутка`).toBeLessThanOrEqual(m.innerW);
      if (screen.name === "sheet") {
        expect(m.sheetH, `длинный лист @${width}`).toBeGreaterThan(297 * 96 / 25.4);
      }
    }
  }
});

test("титульный экран повторяет титульную страницу книги @ac-title-page", async ({
  page,
}) => {
  await openWelcome(page);
  const info = await page.evaluate(() => {
    const box = (sel: string) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2 };
    };
    const main = document.querySelector("main")!.getBoundingClientRect();
    const h1 = document.querySelector(".welcome-title h1")!;
    const h1s = getComputedStyle(h1);
    const sub = document.querySelector(".welcome-subtitle")!;
    const subs = getComputedStyle(sub);
    const tag = document.querySelector(".welcome-tagline")!;
    const tags = getComputedStyle(tag);
    const ornament = document.querySelector(".welcome-title .ornament")!;
    const diamond = ornament.querySelector("span")!;
    return {
      mainCx: main.x + main.width / 2,
      main: { x: main.x, w: main.width },
      ornament: box(".welcome-title .ornament"),
      h1: box(".welcome-title h1"),
      subtitle: box(".welcome-subtitle"),
      rule: box(".welcome-title .ornament-rule"),
      tagline: box(".welcome-tagline"),
      intro: box(".welcome-intro"),
      actions: box(".welcome-actions"),
      openJson: box(".welcome-title > .text-button"),
      notes: box(".welcome-notes"),
      texts: {
        h1: h1.textContent,
        subtitle: sub.textContent,
        tagline: tag.textContent,
        intro: document.querySelector(".welcome-intro")!.textContent,
        notes: [...document.querySelectorAll(".welcome-notes p")].map((p) => ({
          b: p.querySelector("b")?.textContent,
          span: p.querySelector("span")?.textContent,
        })),
        buttons: [...document.querySelectorAll(".welcome-actions button")].map(
          (b) => b.textContent,
        ),
        openJson: document.querySelector(".welcome-title > .text-button")
          ?.textContent,
      },
      styles: {
        h1Size: parseFloat(h1s.fontSize),
        h1Weight: parseInt(h1s.fontWeight, 10),
        h1Spacing: parseFloat(h1s.letterSpacing),
        subSize: parseFloat(subs.fontSize),
        subSpacing: parseFloat(subs.letterSpacing),
        tagSize: parseFloat(tags.fontSize),
        tagStyle: tags.fontStyle,
        tagTransform: tags.textTransform,
        tagSpacing: parseFloat(tags.letterSpacing),
        introAlign: getComputedStyle(document.querySelector(".welcome-intro")!).textAlign,
        introHyphens: getComputedStyle(document.querySelector(".welcome-intro")!).hyphens,
      },
      ornamentBefore: getComputedStyle(ornament, "::before").borderTopWidth,
      ornamentAfter: getComputedStyle(ornament, "::after").borderTopWidth,
      diamond: { w: diamond.getBoundingClientRect().width, transform: getComputedStyle(diamond).transform },
      bodyText: document.body.textContent ?? "",
    };
  });
  expect(info.texts.h1).toBe("Поиски Славы и Удачи");
  expect(info.texts.subtitle).toBe("Лист искателя приключений");
  expect(info.texts.tagline).toBe("Слава ещё впереди.");
  expect(info.texts.intro).toBe(
    "Создайте человека с прошлым, знаниями и снаряжением — и отправьте его навстречу неизвестному.",
  );
  expect(info.texts.buttons).toEqual(["Создать персонажа", "Пустой лист"]);
  expect(info.texts.openJson).toBe("Открыть персонажа из JSON");
  expect(info.texts.notes).toEqual([
    { b: "Пять шагов", span: "Черты, происхождение с наследством, образование, снаряжение и имя." },
    { b: "На время кампании", span: "Ранения, обучение, имущество, магия, спутники и обещанные деяния." },
    { b: "Всегда под рукой", span: "Один лист в этом браузере и перенос отдельным файлом JSON." },
  ]);
  expect(info.bodyText).not.toContain("Начало приключения");
  expect(info.styles.h1Size).toBe(48);
  expect(info.styles.h1Weight).toBeGreaterThanOrEqual(700);
  expect(info.styles.h1Spacing).toBeGreaterThanOrEqual(48 * 0.02);
  expect(info.styles.subSize).toBe(28);
  expect(info.styles.subSpacing).toBeGreaterThanOrEqual(28 * 0.02);
  expect(info.styles.tagSize).toBe(15);
  expect(info.styles.tagStyle).toBe("italic");
  expect(info.styles.tagTransform).toBe("uppercase");
  expect(info.styles.tagSpacing).toBeGreaterThan(0);
  expect(info.styles.introAlign).not.toBe("justify");
  expect(info.styles.introHyphens).not.toBe("auto");
  expect(Math.abs(info.ornament!.w - 166.3)).toBeLessThanOrEqual(2);
  expect(Math.abs(info.rule!.w - 128.5)).toBeLessThanOrEqual(2);
  expect(info.ornamentBefore).toBe("1px");
  expect(info.ornamentAfter).toBe("1px");
  expect(info.diamond.transform).not.toBe("none");
  const order = [
    info.ornament!,
    info.h1!,
    info.subtitle!,
    info.rule!,
    info.tagline!,
    info.intro!,
    info.actions!,
    info.notes!,
  ];
  for (let i = 1; i < order.length; i++)
    expect(order[i].y, `порядок элементов ${i}`).toBeGreaterThan(order[i - 1].y);
  for (const [name, b] of Object.entries({
    ornament: info.ornament!,
    h1: info.h1!,
    subtitle: info.subtitle!,
    rule: info.rule!,
    tagline: info.tagline!,
    intro: info.intro!,
    actions: info.actions!,
  }))
    expect(Math.abs(b.cx - info.mainCx), `центрирование ${name}`).toBeLessThanOrEqual(2);
});

test("заголовок экрана с орнаментом и линейкой, заголовки секций @ac-screen-heading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCharacter(page, campaign());
  const heading = () =>
    page.evaluate(() => {
      const main = document.querySelector("main")!.getBoundingClientRect();
      const bar = (sel: string) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2 };
      };
      const h1 = document.querySelector(".character-bar h1")!;
      const ornament = document.querySelector(".chapter-opening .ornament")!;
      const stateHeading = [...document.querySelectorAll(".section-heading")].find(
        (el) => el.querySelector("h2")?.textContent === "Состояние",
      )!;
      return {
        mainCx: main.x + main.width / 2,
        h1: {
          text: h1.textContent,
          align: getComputedStyle(h1).textAlign,
          ...bar(".character-bar h1"),
        },
        meta: document.querySelector(".character-meta")!.textContent,
        ornament: bar(".chapter-opening .ornament"),
        rule: bar(".chapter-opening .ornament-rule"),
        ornamentParts: {
          before: getComputedStyle(ornament, "::before").borderTopWidth,
          after: getComputedStyle(ornament, "::after").borderTopWidth,
          diamond: ornament.querySelector("span")!.getBoundingClientRect().width,
        },
        state: {
          align: getComputedStyle(stateHeading.querySelector("h2")!).textAlign,
          weight: parseInt(getComputedStyle(stateHeading.querySelector("h2")!).fontWeight, 10),
          border: stateHeading.getBoundingClientRect().width > 0
            ? getComputedStyle(stateHeading).borderBottomWidth
            : null,
          borderColor: getComputedStyle(stateHeading).borderBottomColor,
          hasOrnament: !!stateHeading.querySelector(".ornament") || !!stateHeading.querySelector(".ornament-rule"),
        },
      };
    });
  const sheet = await heading();
  expect(sheet.h1.text).toBe("Кенхельм");
  expect(sheet.h1.align).toBe("center");
  expect(Math.abs(sheet.h1.cx! - sheet.mainCx)).toBeLessThanOrEqual(2);
  expect(sheet.ornament!.y + sheet.ornament!.h).toBeLessThanOrEqual(sheet.h1.y! + 1);
  expect(sheet.rule!.y).toBeGreaterThanOrEqual(sheet.h1.y! + sheet.h1.h! - 1);
  expect(Math.abs(sheet.ornament!.w - 143.6)).toBeLessThanOrEqual(2);
  expect(Math.abs(sheet.rule!.w - 332.6)).toBeLessThanOrEqual(2);
  expect(Math.abs(sheet.ornament!.cx - sheet.mainCx)).toBeLessThanOrEqual(2);
  expect(Math.abs(sheet.rule!.cx - sheet.mainCx)).toBeLessThanOrEqual(2);
  expect(sheet.ornamentParts.before).toBe("1px");
  expect(sheet.ornamentParts.after).toBe("1px");
  expect(sheet.ornamentParts.diamond).toBeGreaterThan(0);
  expect(sheet.meta).toContain("23 года");
  expect(sheet.meta).toContain("происхождение");
  expect(sheet.state.align).toBe("left");
  expect(sheet.state.weight).toBeGreaterThanOrEqual(700);
  expect(parseFloat(sheet.state.border!)).toBeLessThanOrEqual(1);
  expect(parseFloat(sheet.state.border!)).toBeGreaterThan(0);
  expect(sheet.state.hasOrnament).toBe(false);

  await openCharacter(page, creation("traits", { name: "" }));
  const anon = await page.evaluate(() => ({
    h1: document.querySelector(".character-bar h1")!.textContent,
    meta: document.querySelector(".character-meta")!.textContent,
    ornament: !!document.querySelector(".chapter-opening .ornament"),
    rule: !!document.querySelector(".chapter-opening .ornament-rule"),
    align: getComputedStyle(document.querySelector(".character-bar h1")!).textAlign,
  }));
  expect(anon.h1).toBe("Черты");
  expect(anon.meta).toContain("Создание персонажа · Черты");
  expect(anon.meta).toContain("ручной режим по решению Рефери");
  expect(anon.ornament).toBe(true);
  expect(anon.rule).toBe(true);
  expect(anon.align).toBe("center");

  await openCharacter(page, creation("traits", { name: "Кенхельм" }));
  await expect(
    page.locator(".character-bar h1"),
  ).toHaveText("Кенхельм");
});

test("книжные элементы управления в обеих темах @ac-book-controls", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const theme of ["dark", "light"] as const) {
    await freshWelcome(page, theme);
    const t = await tokensOf(page);
    const welcome = await page.evaluate(() => {
      const st = (sel: string) => {
        const s = getComputedStyle(document.querySelector(sel)!);
        return {
          radius: s.borderRadius,
          bg: s.backgroundColor,
          color: s.color,
          border: s.borderTopWidth,
          borderColor: s.borderTopColor,
          font: s.fontFamily,
          decoration: s.textDecorationLine,
        };
      };
      return {
        primary: st(".welcome-actions .primary"),
        ordinary: st(".welcome-actions button:not(.primary)"),
        text: st(".welcome-title > .text-button"),
      };
    });
    expect(welcome.primary.radius).toBe("0px");
    expect(welcome.primary.font).toContain("Noto Serif");
    expect(same(welcome.primary.bg, t.ink), `${theme}: главная кнопка, фон`).toBe(true);
    expect(same(welcome.primary.color, t.paper), `${theme}: главная кнопка, текст`).toBe(true);
    expect(welcome.ordinary.radius).toBe("0px");
    expect(same(welcome.ordinary.bg, t.paper), `${theme}: обычная кнопка, фон`).toBe(true);
    expect(welcome.ordinary.border).toBe("1px");
    expect(same(welcome.ordinary.borderColor, t.controlBorder)).toBe(true);
    expect(same(welcome.ordinary.color, t.ink)).toBe(true);
    expect(welcome.ordinary.font).toContain("Noto Serif");
    expect(welcome.text.decoration).toContain("underline");
    expect(welcome.text.bg).toBe("rgba(0, 0, 0, 0)");
    expect(welcome.text.font).toContain("Noto Serif");
    expect(contrast(welcome.ordinary.color, welcome.ordinary.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(welcome.primary.color, welcome.primary.bg)).toBeGreaterThanOrEqual(4.5);

    await openCharacter(page, creation("traits"));
    const input = page.locator("input").first();
    await input.focus();
    const traits = await page.evaluate(() => {
      const s = (el: Element) => getComputedStyle(el);
      const inp = document.querySelector("input")!;
      const disabled = document.querySelector(".step-actions button:first-child")!;
      return {
        input: {
          radius: s(inp).borderRadius,
          bg: s(inp).backgroundColor,
          border: s(inp).borderTopWidth,
          borderColor: s(inp).borderTopColor,
          color: s(inp).color,
          font: s(inp).fontFamily,
          outline: s(inp).outlineStyle,
          outlineWidth: s(inp).outlineWidth,
          outlineColor: s(inp).outlineColor,
        },
        disabled: {
          opacity: parseFloat(s(disabled).opacity),
          disabled: (disabled as HTMLButtonElement).disabled,
        },
      };
    });
    expect(traits.input.radius).toBe("0px");
    expect(same(traits.input.bg, t.paper)).toBe(true);
    expect(traits.input.border).toBe("1px");
    expect(same(traits.input.borderColor, t.controlBorder)).toBe(true);
    expect(same(traits.input.color, t.ink)).toBe(true);
    expect(traits.input.font).toContain("Noto Serif");
    expect(traits.input.outline).toBe("solid");
    expect(parseFloat(traits.input.outlineWidth)).toBeGreaterThanOrEqual(2);
    expect(same(traits.input.outlineColor, t.focus)).toBe(true);
    expect(traits.disabled.disabled).toBe(true);
    expect(traits.disabled.opacity).toBeLessThanOrEqual(0.6);

    await openCharacter(page, creation("origin"));
    const select = await page.evaluate(() => {
      const s = getComputedStyle(document.querySelector("select")!);
      return {
        radius: s.borderRadius,
        bg: s.backgroundColor,
        border: s.borderTopWidth,
        color: s.color,
        font: s.fontFamily,
      };
    });
    expect(select.radius).toBe("0px");
    expect(same(select.bg, t.paper)).toBe(true);
    expect(select.border).toBe("1px");
    expect(same(select.color, t.ink)).toBe(true);
    expect(select.font).toContain("Noto Serif");

    await openCharacter(page, campaign());
    const textarea = await page.evaluate(() => {
      const s = getComputedStyle(document.querySelector("textarea")!);
      return {
        radius: s.borderRadius,
        bg: s.backgroundColor,
        border: s.borderTopWidth,
        color: s.color,
        font: s.fontFamily,
      };
    });
    expect(textarea.radius).toBe("0px");
    expect(same(textarea.bg, t.paper)).toBe(true);
    expect(textarea.border).toBe("1px");
    expect(same(textarea.color, t.ink)).toBe(true);
    expect(textarea.font).toContain("Noto Serif");
  }
});

test("навигация и меню действий в книжной типографике @ac-nav-book", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const theme of ["dark", "light"] as const) {
    await freshWelcome(page);
    await openCharacter(page, campaign());
    await setStoredTheme(page, theme);
    const t = await tokensOf(page);
    const tabs = await page.evaluate(() => {
      const s = (el: Element) => getComputedStyle(el);
      const all = [...document.querySelectorAll(".tab-bar button")];
      const active = all.find((b) => b.classList.contains("active"))!;
      const inactive = all.find((b) => !b.classList.contains("active"))!;
      return {
        count: all.length,
        active: {
          weight: parseInt(s(active).fontWeight, 10),
          border: s(active).borderBottomWidth,
          borderColor: s(active).borderBottomColor,
          bg: s(active).backgroundColor,
          radius: s(active).borderRadius,
          font: s(active).fontFamily,
        },
        inactive: {
          weight: parseInt(s(inactive).fontWeight, 10),
          color: s(inactive).color,
          bg: s(inactive).backgroundColor,
        },
      };
    });
    expect(tabs.count).toBeGreaterThanOrEqual(2);
    expect(tabs.active.weight).toBeGreaterThanOrEqual(700);
    expect(tabs.active.border).toBe("2px");
    expect(same(tabs.active.borderColor, t.ink), `${theme}: активная линейка`).toBe(true);
    expect(tabs.active.bg).toBe("rgba(0, 0, 0, 0)");
    expect(tabs.active.radius).toBe("0px");
    expect(tabs.active.font).toContain("Noto Serif");
    expect(tabs.inactive.weight).toBeLessThan(700);
    expect(same(tabs.inactive.color, t.ink3), `${theme}: неактивный пункт`).toBe(true);
    expect(tabs.inactive.bg).toBe("rgba(0, 0, 0, 0)");

    for (let i = 0; i < 16; i++) {
      const inside = await page.evaluate(
        () => !!document.activeElement?.closest(".tab-bar"),
      );
      if (inside) break;
      await page.keyboard.press("Tab");
    }
    const focus = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      const s = el ? getComputedStyle(el) : null;
      return {
        inside: !!el?.closest(".tab-bar"),
        outline: s?.outlineStyle,
        width: s ? parseFloat(s.outlineWidth) : 0,
        color: s?.outlineColor,
      };
    });
    expect(focus.inside).toBe(true);
    expect(focus.outline).toBe("solid");
    expect(focus.width).toBeGreaterThanOrEqual(2);
    expect(same(focus.color!, t.focus)).toBe(true);

    await page.locator(".action-menu > summary").click();
    await page.waitForTimeout(100);
    const menu = await page.evaluate(() => {
      const s = (sel: string) => getComputedStyle(document.querySelector(sel)!);
      const summary = s(".action-menu > summary");
      const panel = s(".action-menu-panel");
      return {
        summary: {
          bg: summary.backgroundColor,
          radius: summary.borderRadius,
          font: summary.fontFamily,
        },
        panel: {
          bg: panel.backgroundColor,
          radius: panel.borderRadius,
          font: panel.fontFamily,
        },
      };
    });
    expect(same(menu.summary.bg, t.paper)).toBe(true);
    expect(menu.summary.radius).toBe("0px");
    expect(menu.summary.font).toContain("Noto Serif");
    expect(same(menu.panel.bg, t.paper)).toBe(true);
    expect(menu.panel.radius).toBe("0px");
    expect(menu.panel.font).toContain("Noto Serif");
    await page.keyboard.press("Tab");
    const menuFocus = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      const s = el ? getComputedStyle(el) : null;
      return {
        inside: !!el?.closest(".action-menu-panel"),
        outline: s?.outlineStyle,
        width: s ? parseFloat(s.outlineWidth) : 0,
        color: s?.outlineColor,
      };
    });
    expect(menuFocus.inside).toBe(true);
    expect(menuFocus.outline).toBe("solid");
    expect(menuFocus.width).toBeGreaterThanOrEqual(2);
    expect(same(menuFocus.color!, t.focus)).toBe(true);

    await openCharacter(page, creation("traits"));
    const steps = await page.evaluate(() => {
      const s = (el: Element) => getComputedStyle(el);
      const all = [...document.querySelectorAll(".step-nav button")];
      const active = all.find((b) => b.classList.contains("active"))!;
      return {
        count: all.length,
        text: all.map((b) => b.getAttribute("aria-label")),
        active: {
          weight: parseInt(s(active).fontWeight, 10),
          border: s(active).borderBottomWidth,
          borderColor: s(active).borderBottomColor,
          bg: s(active).backgroundColor,
          radius: s(active).borderRadius,
          font: s(active).fontFamily,
        },
        inactiveBg: s(all.find((b) => !b.classList.contains("active"))!).backgroundColor,
      };
    });
    expect(steps.count).toBe(5);
    expect(steps.text).toContain("4 Снаряжение");
    expect(steps.active.weight).toBeGreaterThanOrEqual(700);
    expect(steps.active.border).toBe("2px");
    expect(same(steps.active.borderColor, t.ink)).toBe(true);
    expect(steps.active.bg).toBe("rgba(0, 0, 0, 0)");
    expect(steps.active.radius).toBe("0px");
    expect(steps.active.font).toContain("Noto Serif");
    expect(steps.inactiveBg).toBe("rgba(0, 0, 0, 0)");
  }
});

test("полоса показателей в книжном стиле @ac-summary-strip-book", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await openCharacter(page, campaign());
  for (const theme of ["dark", "light"] as const) {
    await setStoredTheme(page, theme);
    const t = await tokensOf(page);
    const info = await page.evaluate(() => {
      const strip = document.querySelector(".summary-strip")!;
      const main = document.querySelector("main")!.getBoundingClientRect();
      const s = getComputedStyle(strip);
      const cells = [...strip.children].map((el) => {
        const cs = getComputedStyle(el);
        return {
          borderRight: cs.borderRightWidth,
          borderColor: cs.borderRightColor,
          bg: cs.backgroundColor,
        };
      });
      const label = strip.querySelector(".stat-label, .term-help > summary")!;
      const strong = strip.querySelector("strong")!;
      return {
        bg: s.backgroundColor,
        borderTop: s.borderTopWidth,
        borderTopColor: s.borderTopColor,
        borderBottom: s.borderBottomWidth,
        borderBottomColor: s.borderBottomColor,
        right: strip.getBoundingClientRect().right,
        mainRight: main.right,
        cells,
        labelSize: parseFloat(getComputedStyle(label).fontSize),
        labelColor: getComputedStyle(label).color,
        strongSize: parseFloat(getComputedStyle(strong).fontSize),
        strongWeight: parseInt(getComputedStyle(strong).fontWeight, 10),
        strongColor: getComputedStyle(strong).color,
      };
    });
    const transparent = (c: string) => c === "rgba(0, 0, 0, 0)";
    expect(transparent(info.bg) || same(info.bg, t.paper), `${theme}: фон полосы`).toBe(true);
    expect(info.borderTop).toBe("1px");
    expect(info.borderBottom).toBe("1px");
    expect(same(info.borderTopColor, t.ruleStrong), `${theme}: верхняя линейка`).toBe(true);
    expect(same(info.borderBottomColor, t.ruleStrong), `${theme}: нижняя линейка`).toBe(true);
    const nonLast = info.cells.slice(0, -1);
    expect(nonLast.length).toBeGreaterThanOrEqual(1);
    for (const cell of nonLast) {
      expect(cell.borderRight).toBe("1px");
      expect(same(cell.borderColor, t.ruleLight), `${theme}: разделитель ячейки`).toBe(true);
    }
    expect(
      info.cells.every((c) => transparent(c.bg) || same(c.bg, t.paper)),
      `${theme}: фон ячеек`,
    ).toBe(true);
    expect(info.labelSize).toBeGreaterThanOrEqual(13);
    expect(info.labelSize).toBeLessThanOrEqual(14);
    expect(contrast(info.labelColor, t.paper)).toBeGreaterThanOrEqual(4.5);
    expect(info.strongSize).toBeGreaterThanOrEqual(24);
    expect(info.strongWeight).toBeGreaterThanOrEqual(700);
    expect(contrast(info.strongColor, t.paper)).toBeGreaterThanOrEqual(4.5);
    expect(info.right).toBeLessThanOrEqual(info.mainRight + 1);
  }
});

test("таблицы в книжном стиле и прокрутка внутри контейнера @ac-tables-book", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openCharacter(page, creation("traits"));
  for (const theme of ["dark", "light"] as const) {
    await setStoredTheme(page, theme);
    await expect(page.locator(".traits-results")).toBeVisible();
    const t = await tokensOf(page);
    const table = await page.evaluate(() => {
      const t = document.querySelector(".traits-results")!;
      const s = getComputedStyle(t);
      const th = t.querySelector("th")!;
      const td = t.querySelector("tbody td")!;
      const lastCell = t.querySelector("tbody tr:last-child td")!;
      return {
        bg: s.backgroundColor,
        top: s.borderTopWidth,
        topColor: s.borderTopColor,
        bottom: s.borderBottomWidth,
        bottomColor: s.borderBottomColor,
        left: s.borderLeftWidth,
        right: s.borderRightWidth,
        thWeight: parseInt(getComputedStyle(th).fontWeight, 10),
        thBg: getComputedStyle(th).backgroundColor,
        rowBorder: getComputedStyle(td).borderBottomWidth,
        rowColor: getComputedStyle(td).borderBottomColor,
        lastBorder: getComputedStyle(lastCell).borderBottomWidth,
        scrollW: document.documentElement.scrollWidth,
        innerW: innerWidth,
      };
    });
    const transparent = (c: string) => c === "rgba(0, 0, 0, 0)";
    expect(transparent(table.bg) || same(table.bg, t.paper)).toBe(true);
    expect(table.top).toBe("1px");
    expect(table.bottom).toBe("1px");
    expect(same(table.topColor, t.ruleStrong), `${theme}: верхняя линейка`).toBe(true);
    expect(same(table.bottomColor, t.ruleStrong), `${theme}: нижняя линейка`).toBe(true);
    expect(table.left).toBe("0px");
    expect(table.right).toBe("0px");
    expect(table.thWeight).toBeGreaterThanOrEqual(700);
    expect(transparent(table.thBg) || same(table.thBg, t.paper)).toBe(true);
    expect(table.rowBorder).toBe("1px");
    expect(same(table.rowColor, t.ruleLight), `${theme}: разделитель строк`).toBe(true);
    expect(table.lastBorder).toBe("0px");
    expect(table.scrollW).toBeLessThanOrEqual(table.innerW);
  }

  await openCharacter(page, campaign());
  await page.getByText("Черты и общие сведения", { exact: true }).click();
  await page.waitForTimeout(150);
  for (const theme of ["dark", "light"] as const) {
    await ensureTheme(page, theme);
    const t = await tokensOf(page);
    const wraps = await page.evaluate(() => {
      const lines = (el: Element) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set(
          [...range.getClientRects()].map((r) => Math.round(r.top)),
        ).size;
      };
      return [
        ...[...document.querySelectorAll(".trait-name")].map((el) => ({
          text: el.textContent ?? "",
          lines: lines(el),
        })),
        ...[...document.querySelectorAll("table.trait-table tbody th")].map(
          (el) => ({ text: el.textContent ?? "", lines: lines(el) }),
        ),
      ];
    });
    for (const item of wraps)
      expect(item.lines, `перенос внутри слова: «${item.text}»`).toBe(1);
    const scroll = await page.evaluate(() => {
      const t = document.querySelector("table.trait-table")!;
      const wrap = t.closest(".table-scroll") as HTMLElement;
      const overflowX = getComputedStyle(wrap).overflowX;
      const td = t.querySelector("td")!;
      const th = t.querySelector("th")!;
      const cellSize = parseFloat(getComputedStyle(td).fontSize);
      const thWeight = parseInt(getComputedStyle(th).fontWeight, 10);
      const rowColor = getComputedStyle(td).borderBottomColor;
      (t as HTMLElement).style.minWidth = "900px";
      const before = { sw: wrap.scrollWidth, cw: wrap.clientWidth };
      wrap.scrollLeft = 40;
      const moved = wrap.scrollLeft;
      const pageScroll = document.documentElement.scrollWidth <= innerWidth;
      (t as HTMLElement).style.minWidth = "";
      return { overflowX, before, moved, pageScroll, cellSize, thWeight, rowColor };
    });
    expect(scroll.overflowX).toBe("auto");
    expect(scroll.cellSize).toBeGreaterThanOrEqual(13);
    expect(scroll.cellSize).toBeLessThanOrEqual(14);
    expect(scroll.thWeight).toBeGreaterThanOrEqual(700);
    expect(same(scroll.rowColor, t.ruleLight), `${theme}: разделитель строк редактора`).toBe(true);
    expect(scroll.before.sw).toBeGreaterThan(scroll.before.cw);
    expect(scroll.moved).toBeGreaterThan(0);
    expect(scroll.pageScroll).toBe(true);
  }
});

test("выключка прозы и её отсутствие у подписей @ac-prose-justify", async ({
  page,
}) => {
  const c = magical();
  c.records.push({
    id: "rec-book-1",
    kind: "journal",
    name: "Запись",
    description:
      "Длинное описание записи для проверки выключки по ширине: строка должна заполниться целиком, а переносы слов включены для русского языка.",
    status: "",
    obligations: "",
    reward: "",
    result: "",
    at: new Date().toISOString(),
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCharacter(page, c);
  const notesSummary = page.locator("details.notes-history summary");
  await notesSummary.click();
  await page.waitForTimeout(100);
  const notes = await page.evaluate(() => {
    const p = document.querySelector(".record-body p")!;
    const s = getComputedStyle(p);
    return { align: s.textAlign, hyphens: s.hyphens, text: p.textContent ?? "" };
  });
  expect(notes.text).toContain("Длинное описание записи");
  expect(notes.align).toBe("justify");
  expect(notes.hyphens).toBe("auto");

  const sheetText = await page.evaluate(() => {
    const s = (sel: string) => getComputedStyle(document.querySelector(sel)!);
    return {
      label: {
        align: s(".field > span").textAlign,
        hyphens: s(".field > span").hyphens,
      },
      heading: {
        align: s(".section-heading h2").textAlign,
        hyphens: s(".section-heading h2").hyphens,
      },
      button: {
        align: s("button").textAlign,
        hyphens: s("button").hyphens,
      },
    };
  });
  for (const item of [sheetText.label, sheetText.heading, sheetText.button]) {
    expect(item.align).not.toBe("justify");
    expect(item.hyphens).not.toBe("auto");
  }

  await clickTab(page, "Магия");
  await page.locator(".spell").first().locator("summary").first().click();
  await page.waitForTimeout(100);
  await page.locator(".spell").first().locator("details.rule summary").first().click();
  await page.waitForTimeout(100);
  const prose = await page.evaluate(() => {
    const s = getComputedStyle(document.querySelector(".markdown p")!);
    return { align: s.textAlign, hyphens: s.hyphens };
  });
  expect(prose.align).toBe("justify");
  expect(prose.hyphens).toBe("auto");

  await openCharacter(page, creation("traits"));
  const cell = await page.evaluate(() => {
    const s = getComputedStyle(document.querySelector("td, th")!);
    return { align: s.textAlign, hyphens: s.hyphens };
  });
  expect(cell.align).not.toBe("justify");
  expect(cell.hyphens).not.toBe("auto");
});

test("диалоги в книжном стиле @ac-dialog-book", async ({ page }) => {
  test.setTimeout(90_000);
  for (const theme of ["dark", "light"] as const) {
    await freshWelcome(page);
    await openCharacter(page, campaign());
    await setStoredTheme(page, theme);
    const t = await tokensOf(page);
    await page.locator(".action-menu > summary").click();
    await page.waitForTimeout(100);
    await page.getByRole("button", { name: "Очистить лист", exact: true }).click();
    await page.waitForTimeout(150);
    const info = await page.evaluate(() => {
      const d = document.querySelector("dialog")!;
      const s = getComputedStyle(d);
      const heading = document.querySelector(".dialog-heading")!;
      const hs = getComputedStyle(heading);
      const h2 = heading.querySelector("h2")!;
      const primary = document.querySelector("dialog .primary")!;
      const ps = getComputedStyle(primary);
      const r = d.getBoundingClientRect();
      const backdrop = getComputedStyle(d, "::backdrop").backgroundColor;
      const alpha = backdrop.startsWith("rgba")
        ? parseFloat(backdrop.split(",")[3])
        : 1;
      return {
        box: { l: r.left, t: r.top, r: r.right, b: r.bottom },
        bg: s.backgroundColor,
        border: s.borderTopWidth,
        borderColor: s.borderTopColor,
        radius: s.borderRadius,
        shadow: s.boxShadow,
        headingBorder: hs.borderBottomWidth,
        headingBorderColor: hs.borderBottomColor,
        headingFont: getComputedStyle(h2).fontFamily,
        primaryBg: ps.backgroundColor,
        primaryColor: ps.color,
        primaryRadius: ps.borderRadius,
        backdropAlpha: alpha,
      };
    });
    expect(info.box.l, `${theme}: левая граница`).toBeGreaterThanOrEqual(0);
    expect(info.box.t, `${theme}: верхняя граница`).toBeGreaterThanOrEqual(0);
    expect(info.box.r, `${theme}: правая граница`).toBeLessThanOrEqual(1440);
    expect(info.box.b, `${theme}: нижняя граница`).toBeLessThanOrEqual(900);
    expect(same(info.bg, t.paper), `${theme}: фон диалога`).toBe(true);
    expect(info.border).toBe("1px");
    expect(same(info.borderColor, t.ruleStrong), `${theme}: рамка диалога`).toBe(true);
    expect(info.radius).toBe("0px");
    expect(info.shadow).not.toBe("none");
    expect(info.headingBorder).toBe("1px");
    expect(same(info.headingBorderColor, t.ruleStrong), `${theme}: линейка заголовка`).toBe(true);
    expect(info.headingFont).toContain("Noto Serif");
    expect(same(info.primaryBg, t.ink), `${theme}: главная кнопка, фон`).toBe(true);
    expect(same(info.primaryColor, t.paper), `${theme}: главная кнопка, текст`).toBe(true);
    expect(contrast(info.primaryColor, info.primaryBg)).toBeGreaterThanOrEqual(4.5);
    expect(info.primaryRadius).toBe("0px");
    expect(info.backdropAlpha).toBeGreaterThanOrEqual(0.3);
  }
});

test("цветовая политика: токены, вычисленные цвета статусов и ахроматичность @ac-status-contrast", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const w = campaign();
  w.rulesVersion = "3.3.16";
  const scan = () =>
    page.evaluate(() => {
      const parse = (s: string) => {
        const m = s.match(/rgba?\(([^)]+)\)/);
        if (!m) return null;
        const [r, g, b, a = 1] = m[1].split(",").map((x) => parseFloat(x));
        return { r, g, b, a };
      };
      const skip =
        ".warning, .error-banner, .danger, .positive, .danger-button, .term-help, .preparation, .step-nav button small, .course-benefit b, .save-state, .visually-hidden";
      const bad: string[] = [];
      for (const el of document.querySelectorAll(".app-shell *")) {
        if (el.closest(skip)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        const s = getComputedStyle(el);
        if (s.visibility === "hidden" || s.display === "none") continue;
        for (const prop of [
          s.color,
          s.backgroundColor,
          s.borderTopColor,
          s.borderRightColor,
          s.borderBottomColor,
          s.borderLeftColor,
        ]) {
          const c = parse(prop);
          if (!c || c.a === 0) continue;
          const chroma = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
          if (chroma > 16)
            bad.push(`${el.tagName}.${String(el.className)} ${prop} chroma=${chroma}`);
        }
      }
      return { bad: [...new Set(bad)].slice(0, 10), count: bad.length };
    });

  for (const theme of ["dark", "light"] as const) {
    await freshWelcome(page, theme);
    await openCharacter(page, w);
    const tokens = await tokensOf(page);
    expect(tokens.paper.toLowerCase()).toBe(theme === "dark" ? "#171614" : "#ffffff");
    expect(tokens.ink.toLowerCase()).toBe(theme === "dark" ? "#e9e5da" : "#000000");
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
    for (const sem of ["danger", "warning", "success", "info"] as const) {
      for (const bg of ["paper", "desk", "paper2", "paper3"] as const) {
        expect(
          contrast(tokens[sem], tokens[bg]),
          `${theme}: контраст --${sem} к --${bg}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const gray of ["ink2", "ink3"] as const) {
      for (const bg of ["paper", "desk", "paper2", "paper3"] as const) {
        expect(
          contrast(tokens[gray], tokens[bg]),
          `${theme}: контраст --${gray} к --${bg}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    const tokensForAchromatic = [
      tokens.paper,
      tokens.desk,
      tokens.paper2,
      tokens.paper3,
      tokens.ink,
      tokens.ink2,
      tokens.ink3,
      tokens.rule,
      tokens.ruleLight,
      tokens.ruleStrong,
      tokens.controlBorder,
    ];
    for (const neutral of tokensForAchromatic) {
      const c = color(neutral);
      expect(
        Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b),
        `${theme}: ахроматичность ${neutral}`,
      ).toBeLessThanOrEqual(16);
    }

    const warning = await page.evaluate(() => {
      const el = document.querySelector(".warning")!;
      const ws = getComputedStyle(el);
      return {
        border: ws.borderLeftColor,
        bg: ws.backgroundColor,
        visible: el.getBoundingClientRect().height > 0,
      };
    });
    expect(warning.visible, `${theme}: предупреждение видно`).toBe(true);
    expect(same(warning.border, tokens.warning), `${theme}: рамка предупреждения`).toBe(true);
    expect(contrast(warning.border, warning.bg), `${theme}: контраст предупреждения`).toBeGreaterThanOrEqual(4.5);

    await uploadJson(page, "{broken", "broken.json");
    await expect(page.getByRole("alert")).toContainText("повреждённый JSON");
    const errorBanner = await page.evaluate(() => {
      const el = document.querySelector(".error-banner")!;
      const s = getComputedStyle(el);
      return { border: s.borderLeftColor, bg: s.backgroundColor };
    });
    expect(same(errorBanner.border, tokens.danger), `${theme}: рамка ошибки`).toBe(true);
    expect(contrast(errorBanner.border, errorBanner.bg), `${theme}: контраст ошибки`).toBeGreaterThanOrEqual(4.5);

    const scanSheet = await scan();
    expect(scanSheet.count, `${theme}: цветные элементы листа\n${scanSheet.bad.join("\n")}`).toBe(0);

    await freshWelcome(page, theme);
    const e = creation("education");
    trained(e, "swim");
    await importCharacter(page, e, "book-style.json");
    await expect(page.locator(".character-bar")).toBeVisible();
    await page.getByLabel("Только доступное обучение").uncheck();
    await page.getByLabel("Поиск обучения").fill("Плава");
    await page.waitForTimeout(150);
    const positive = await page.evaluate(() => {
      const el = document.querySelector(".positive")!;
      const s = getComputedStyle(el);
      let bgEl: Element | null = el;
      let bg = "rgba(0, 0, 0, 0)";
      while (bgEl) {
        const b = getComputedStyle(bgEl).backgroundColor;
        if (b !== "rgba(0, 0, 0, 0)") {
          bg = b;
          break;
        }
        bgEl = bgEl.parentElement;
      }
      return { color: s.color, bg, text: el.textContent };
    });
    expect(positive.text).toContain("Уже выбрано");
    expect(same(positive.color, tokens.success), `${theme}: цвет успеха`).toBe(true);
    expect(contrast(positive.color, positive.bg), `${theme}: контраст успеха`).toBeGreaterThanOrEqual(4.5);
    const scanEducation = await scan();
    expect(scanEducation.count, `${theme}: цветные элементы образования\n${scanEducation.bad.join("\n")}`).toBe(0);
  }
});

test("все экраны выдержаны в книжной теме @ac-screens-book", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const screens: {
    name: string;
    character: Character | null;
    after?: () => Promise<void>;
  }[] = [
    { name: "welcome", character: null },
    { name: "traits", character: creation("traits") },
    { name: "origin", character: creation("origin") },
    { name: "education", character: creation("education") },
    { name: "equipment", character: creation("equipment") },
    { name: "review", character: creation("review") },
    { name: "sheet", character: campaign() },
    {
      name: "inventory",
      character: campaign(),
      after: () => clickTab(page, "Имущество"),
    },
    {
      name: "magic",
      character: magical(),
      after: () => clickTab(page, "Магия"),
    },
  ];
  for (const theme of ["dark", "light"] as const) {
    for (const width of [1280, 1440] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("./");
      await page.evaluate(
        ([key, value]) => {
          localStorage.clear();
          localStorage.setItem(key, value);
        },
        [THEME_KEY, theme] as const,
      );
      await page.reload();
      await expect(page.locator(".welcome")).toBeVisible();
      const t = await tokensOf(page);
      for (const screen of screens) {
        if (screen.character) {
          await page.goto("./");
          await importCharacter(page, screen.character, "book-style.json");
          await waitForSavedCharacter(page, screen.character.id);
          await expect(page.locator(".character-bar")).toBeVisible();
          if (screen.after) await screen.after();
        }
        const result = await page.evaluate(() => {
          const sheet = document.querySelector(".app-shell")!;
          const s = getComputedStyle(sheet);
          const body = getComputedStyle(document.body);
          const heading = document.querySelector("h1")!;
          const parse = (c: string) => {
            const m = c.match(/rgba?\(([^)]+)\)/);
            if (!m) return null;
            const [r, g, b, a = 1] = m[1].split(",").map((x) => parseFloat(x));
            return { r, g, b, a };
          };
          const lum = (c: { r: number; g: number; b: number }) => {
            const f = (v: number) => {
              const x = v / 255;
              return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
          };
          const fills: { where: string; L: number }[] = [];
          for (const el of document.querySelectorAll(".app-shell *")) {
            if (el.closest("button, input, select, textarea, summary, a, dialog"))
              continue;
            const r = el.getBoundingClientRect();
            if (r.width * r.height <= 2000 || r.width < 2 || r.height < 2) continue;
            const cs = getComputedStyle(el);
            if (cs.visibility === "hidden" || cs.display === "none") continue;
            const bg = parse(cs.backgroundColor);
            if (bg && bg.a > 0.05)
              fills.push({
                where: `${el.tagName}.${String(el.className).slice(0, 30)}`,
                L: lum(bg),
              });
          }
          const skip =
            ".warning, .error-banner, .danger, .positive, .danger-button, .term-help, .preparation, .step-nav button small, .course-benefit b, .save-state, .visually-hidden";
          const colored: string[] = [];
          for (const el of document.querySelectorAll(".app-shell *")) {
            if (el.closest(skip)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 2 || r.height < 2) continue;
            const cs = getComputedStyle(el);
            if (cs.visibility === "hidden" || cs.display === "none") continue;
            for (const prop of [
              cs.color,
              cs.backgroundColor,
              cs.borderTopColor,
              cs.borderRightColor,
              cs.borderBottomColor,
              cs.borderLeftColor,
            ]) {
              const c = parse(prop);
              if (!c || c.a === 0) continue;
              const chroma = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
              if (chroma > 16)
                colored.push(`${el.tagName}.${String(el.className).slice(0, 30)} chroma=${chroma}`);
            }
          }
          const toggle = document.querySelector(".theme-toggle");
          return {
            sheetBg: s.backgroundColor,
            bodyBg: body.backgroundColor,
            headingColor: getComputedStyle(heading).color,
            font: getComputedStyle(document.querySelector("main p, main h2, .welcome h1")!).fontFamily,
            scrollW: document.documentElement.scrollWidth,
            innerW: innerWidth,
            dataTheme: document.documentElement.dataset.theme,
            colorScheme: getComputedStyle(document.documentElement).colorScheme,
            toggle: toggle ? getComputedStyle(toggle).display !== "none" : false,
            fills,
            colored: [...new Set(colored)].slice(0, 8),
            coloredCount: colored.length,
          };
        });
        const where = `${screen.name}@${width}/${theme}`;
        expect(result.dataTheme, `${where}: тема`).toBe(theme);
        expect(result.colorScheme, `${where}: color-scheme`).toBe(theme);
        expect(same(result.sheetBg, t.paper), `${where}: фон листа`).toBe(true);
        expect(same(result.bodyBg, t.desk), `${where}: фон стола`).toBe(true);
        expect(result.font, `${where}: шрифт`).toContain("Noto Serif");
        expect(same(result.headingColor, t.ink), `${where}: цвет заголовка`).toBe(true);
        expect(result.scrollW, `${where}: прокрутка`).toBeLessThanOrEqual(result.innerW);
        const offending = result.fills.filter((f) =>
          theme === "dark" ? f.L > 0.25 : f.L < 0.75,
        );
        expect(
          offending,
          `${where}: заливки не той светлоты\n${offending.map((f) => `${f.where} L=${f.L.toFixed(2)}`).join("\n")}`,
        ).toEqual([]);
        expect(result.coloredCount, `${where}: цветные элементы\n${result.colored.join("\n")}`).toBe(0);
        expect(result.toggle, `${where}: переключатель темы виден`).toBe(true);
      }
    }
  }
});
