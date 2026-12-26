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
      numeric: size(".traits-results .numeric"),
      roll: size(".traits-results .trait-roll"),
      head: size(".traits-results thead th"),
    };
  });
  expect(traitTable.name).toBeGreaterThanOrEqual(15);
  expect(traitTable.name).toBeLessThanOrEqual(16);
  expect(traitTable.numeric).toBeGreaterThanOrEqual(22);
  expect(traitTable.numeric).toBeLessThanOrEqual(24);
  expect(traitTable.roll).toBeGreaterThanOrEqual(14);
  expect(traitTable.roll).toBeLessThanOrEqual(15);
  expect(traitTable.head).toBeGreaterThanOrEqual(13);
  expect(traitTable.head).toBeLessThanOrEqual(14);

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

test("только белая тема, старые ключи localStorage сохраняются @ac-white-only", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("./");
  await page.evaluate((key) => localStorage.setItem(key, "dark"), THEME_KEY);
  await page.reload();
  await expect(page.locator(".welcome")).toBeVisible();
  const welcome = await page.evaluate(() => {
    const sheet = getComputedStyle(document.querySelector(".app-shell")!);
    const body = getComputedStyle(document.body);
    return {
      sheetBg: sheet.backgroundColor,
      deskBg: body.backgroundColor,
      h1Color: getComputedStyle(document.querySelector(".welcome h1")!).color,
      introColor: getComputedStyle(document.querySelector(".welcome-intro")!)
        .color,
      bodyColor: body.color,
      dataTheme: document.documentElement.getAttribute("data-theme"),
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      themeControls: document.querySelectorAll(".masthead button, .masthead input")
        .length,
    };
  });
  expect(welcome.sheetBg).toBe("rgb(255, 255, 255)");
  expect(luminance(welcome.deskBg)).toBeGreaterThanOrEqual(0.75);
  expect(welcome.h1Color).toBe("rgb(0, 0, 0)");
  expect(welcome.introColor).toBe("rgb(0, 0, 0)");
  expect(welcome.bodyColor).toBe("rgb(0, 0, 0)");
  expect(welcome.dataTheme).toBeNull();
  expect(welcome.colorScheme).toBe("light");
  expect(welcome.themeControls).toBe(0);

  const c = campaign();
  await openCharacter(page, c);
  const sheet = await page.evaluate(() => {
    const meta = getComputedStyle(document.querySelector(".character-meta")!);
    return {
      paragraph: getComputedStyle(document.querySelector(".state-line")!).color,
      strong: getComputedStyle(document.querySelector(".summary-strip strong")!)
        .color,
      trait: getComputedStyle(document.querySelector(".trait-value")!).color,
      meta: meta.color,
      metaBg: getComputedStyle(document.querySelector(".app-shell")!)
        .backgroundColor,
    };
  });
  expect(sheet.paragraph).toBe("rgb(0, 0, 0)");
  expect(sheet.strong).toBe("rgb(0, 0, 0)");
  expect(sheet.trait).toBe("rgb(0, 0, 0)");
  expect(contrast(sheet.meta, sheet.metaBg)).toBeGreaterThanOrEqual(4.5);

  await page.reload();
  await expect(page.locator(".character-bar h1")).toBeVisible();
  const keys = await page.evaluate(
    ([themeKey, charactersKey]) => ({
      theme: localStorage.getItem(themeKey),
      characters: localStorage.getItem(charactersKey),
    }),
    [THEME_KEY, CHARACTERS_KEY] as const,
  );
  expect(keys.theme).toBe("dark");
  expect(keys.characters).toBeTruthy();
  expect(JSON.parse(keys.characters!).character.id).toBe(c.id);
  await expect(
    page.getByRole("heading", { name: c.identity.name, exact: true }),
  ).toBeVisible();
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
      expect(m.bg, `${screen.name}@${width}: фон листа`).toBe("rgb(255, 255, 255)");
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

test("книжные элементы управления @ac-book-controls", async ({ page }) => {
  await openWelcome(page);
  const welcome = await page.evaluate(() => {
    const st = (sel: string) => {
      const s = getComputedStyle(document.querySelector(sel)!);
      return {
        radius: s.borderRadius,
        bg: s.backgroundColor,
        color: s.color,
        border: s.borderTopWidth,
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
  expect(luminance(welcome.primary.bg)).toBeLessThanOrEqual(0.05);
  expect(welcome.primary.color).toBe("rgb(255, 255, 255)");
  expect(welcome.ordinary.radius).toBe("0px");
  expect(welcome.ordinary.bg).toBe("rgb(255, 255, 255)");
  expect(welcome.ordinary.border).toBe("1px");
  expect(welcome.ordinary.color).toBe("rgb(0, 0, 0)");
  expect(welcome.ordinary.font).toContain("Noto Serif");
  expect(welcome.text.decoration).toContain("underline");
  expect(welcome.text.bg).toBe("rgba(0, 0, 0, 0)");
  expect(welcome.text.font).toContain("Noto Serif");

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
  expect(traits.input.bg).toBe("rgb(255, 255, 255)");
  expect(traits.input.border).toBe("1px");
  expect(traits.input.color).toBe("rgb(0, 0, 0)");
  expect(traits.input.font).toContain("Noto Serif");
  expect(traits.input.outline).toBe("solid");
  expect(parseFloat(traits.input.outlineWidth)).toBeGreaterThanOrEqual(2);
  expect(luminance(traits.input.outlineColor)).toBeLessThanOrEqual(0.1);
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
  expect(select.bg).toBe("rgb(255, 255, 255)");
  expect(select.border).toBe("1px");
  expect(select.color).toBe("rgb(0, 0, 0)");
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
  expect(textarea.bg).toBe("rgb(255, 255, 255)");
  expect(textarea.border).toBe("1px");
  expect(textarea.color).toBe("rgb(0, 0, 0)");
  expect(textarea.font).toContain("Noto Serif");
});

test("навигация и меню действий в книжной типографике @ac-nav-book", async ({
  page,
}) => {
  await openCharacter(page, campaign());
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
  expect(luminance(tabs.active.borderColor)).toBeLessThanOrEqual(0.1);
  expect(tabs.active.bg).toBe("rgba(0, 0, 0, 0)");
  expect(tabs.active.radius).toBe("0px");
  expect(tabs.active.font).toContain("Noto Serif");
  expect(tabs.inactive.weight).toBeLessThan(700);
  expect(luminance(tabs.inactive.color)).toBeGreaterThan(0.1);
  expect(tabs.inactive.bg).toBe("rgba(0, 0, 0, 0)");

  for (let i = 0; i < 14; i++) {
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
  expect(luminance(focus.color!)).toBeLessThanOrEqual(0.1);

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
  expect(menu.summary.bg).toBe("rgb(255, 255, 255)");
  expect(menu.summary.radius).toBe("0px");
  expect(menu.summary.font).toContain("Noto Serif");
  expect(menu.panel.bg).toBe("rgb(255, 255, 255)");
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
    };
  });
  expect(menuFocus.inside).toBe(true);
  expect(menuFocus.outline).toBe("solid");
  expect(menuFocus.width).toBeGreaterThanOrEqual(2);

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
  expect(luminance(steps.active.borderColor)).toBeLessThanOrEqual(0.1);
  expect(steps.active.bg).toBe("rgba(0, 0, 0, 0)");
  expect(steps.active.radius).toBe("0px");
  expect(steps.active.font).toContain("Noto Serif");
  expect(steps.inactiveBg).toBe("rgba(0, 0, 0, 0)");
});

test("полоса показателей в книжном стиле @ac-summary-strip-book", async ({
  page,
}) => {
  await openCharacter(page, campaign());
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
      strongSize: parseFloat(getComputedStyle(strong).fontSize),
      strongWeight: parseInt(getComputedStyle(strong).fontWeight, 10),
    };
  });
  expect(["rgb(255, 255, 255)", "rgba(0, 0, 0, 0)"]).toContain(info.bg);
  expect(info.borderTop).toBe("1px");
  expect(info.borderBottom).toBe("1px");
  expect(luminance(info.borderTopColor)).toBeLessThanOrEqual(0.2);
  expect(luminance(info.borderBottomColor)).toBeLessThanOrEqual(0.2);
  const nonLast = info.cells.slice(0, -1);
  expect(nonLast.length).toBeGreaterThanOrEqual(1);
  for (const cell of nonLast) {
    expect(cell.borderRight).toBe("1px");
    expect(luminance(cell.borderColor)).toBeGreaterThanOrEqual(0.75);
  }
  expect(info.cells.every((c) => ["rgb(255, 255, 255)", "rgba(0, 0, 0, 0)"].includes(c.bg))).toBe(true);
  expect(info.labelSize).toBeGreaterThanOrEqual(13);
  expect(info.labelSize).toBeLessThanOrEqual(14);
  expect(info.strongSize).toBeGreaterThanOrEqual(24);
  expect(info.strongWeight).toBeGreaterThanOrEqual(700);
  expect(info.right).toBeLessThanOrEqual(info.mainRight + 1);
});

test("таблицы в книжном стиле и прокрутка внутри контейнера @ac-tables-book", async ({
  page,
}) => {
  await openCharacter(page, creation("traits"));
  await expect(page.locator(".traits-results")).toBeVisible();
  const table = await page.evaluate(() => {
    const t = document.querySelector(".traits-results")!;
    const s = getComputedStyle(t);
    const th = t.querySelector("th")!;
    const td = t.querySelector("td")!;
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
      tdSize: parseFloat(getComputedStyle(td).fontSize),
      rowBorder: getComputedStyle(td).borderBottomWidth,
      rowColor: getComputedStyle(td).borderBottomColor,
      lastBorder: getComputedStyle(lastCell).borderBottomWidth,
      scrollW: document.documentElement.scrollWidth,
      innerW: innerWidth,
    };
  });
  expect(["rgb(255, 255, 255)", "rgba(0, 0, 0, 0)"]).toContain(table.bg);
  expect(table.top).toBe("1px");
  expect(table.bottom).toBe("1px");
  expect(luminance(table.topColor)).toBeLessThanOrEqual(0.2);
  expect(luminance(table.bottomColor)).toBeLessThanOrEqual(0.2);
  expect(table.left).toBe("0px");
  expect(table.right).toBe("0px");
  expect(table.thWeight).toBeGreaterThanOrEqual(700);
  expect(["rgb(255, 255, 255)", "rgba(0, 0, 0, 0)"]).toContain(table.thBg);
  expect(table.rowBorder).toBe("1px");
  expect(luminance(table.rowColor)).toBeGreaterThanOrEqual(0.75);
  expect(table.lastBorder).toBe("0px");
  expect(table.scrollW).toBeLessThanOrEqual(table.innerW);

  await openCharacter(page, campaign());
  await page.getByText("Черты и общие сведения", { exact: true }).click();
  await page.waitForTimeout(150);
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
    const cellSize = parseFloat(
      getComputedStyle(t.querySelector("td")!).fontSize,
    );
    const thWeight = parseInt(
      getComputedStyle(t.querySelector("th")!).fontWeight,
      10,
    );
    (t as HTMLElement).style.minWidth = "900px";
    const before = { sw: wrap.scrollWidth, cw: wrap.clientWidth };
    wrap.scrollLeft = 40;
    const moved = wrap.scrollLeft;
    const pageScroll = document.documentElement.scrollWidth <= innerWidth;
    (t as HTMLElement).style.minWidth = "";
    return { overflowX, before, moved, pageScroll, cellSize, thWeight };
  });
  expect(scroll.overflowX).toBe("auto");
  expect(scroll.cellSize).toBeGreaterThanOrEqual(13);
  expect(scroll.cellSize).toBeLessThanOrEqual(14);
  expect(scroll.thWeight).toBeGreaterThanOrEqual(700);
  expect(scroll.before.sw).toBeGreaterThan(scroll.before.cw);
  expect(scroll.moved).toBeGreaterThan(0);
  expect(scroll.pageScroll).toBe(true);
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
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCharacter(page, campaign());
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
  expect(info.box.l).toBeGreaterThanOrEqual(0);
  expect(info.box.t).toBeGreaterThanOrEqual(0);
  expect(info.box.r).toBeLessThanOrEqual(1440);
  expect(info.box.b).toBeLessThanOrEqual(900);
  expect(info.bg).toBe("rgb(255, 255, 255)");
  expect(info.border).toBe("1px");
  expect(luminance(info.borderColor)).toBeLessThanOrEqual(0.2);
  expect(info.radius).toBe("0px");
  expect(info.shadow).not.toBe("none");
  expect(info.headingBorder).toBe("1px");
  expect(luminance(info.headingBorderColor)).toBeLessThanOrEqual(0.2);
  expect(info.headingFont).toContain("Noto Serif");
  expect(luminance(info.primaryBg)).toBeLessThanOrEqual(0.05);
  expect(info.primaryColor).toBe("rgb(255, 255, 255)");
  expect(info.primaryRadius).toBe("0px");
  expect(info.backdropAlpha).toBeGreaterThanOrEqual(0.3);
});

test("цветовая политика: токены, вычисленные цвета статусов и ахроматичность @ac-status-contrast", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const w = campaign();
  w.rulesVersion = "3.3.16";
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCharacter(page, w);
  const tokens = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const get = (name: string) => root.getPropertyValue(name).trim();
    const el = document.querySelector(".warning")!;
    const ws = getComputedStyle(el);
    return {
      danger: get("--danger"),
      warning: get("--warning"),
      success: get("--success"),
      info: get("--info"),
      paper: get("--paper"),
      desk: get("--desk"),
      paper2: get("--paper-2"),
      paper3: get("--paper-3"),
      ink: get("--ink"),
      warningBorder: ws.borderLeftColor,
      warningBg: ws.backgroundColor,
      warningVisible: el.getBoundingClientRect().height > 0,
    };
  });
  expect(tokens.paper.toLowerCase()).toBe("#ffffff");
  expect(tokens.ink.toLowerCase()).toBe("#000000");
  for (const sem of ["danger", "warning", "success", "info"] as const) {
    for (const bg of ["paper", "desk", "paper2", "paper3"] as const) {
      expect(
        contrast(tokens[sem], tokens[bg]),
        `контраст --${sem} к --${bg}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  }
  expect(tokens.warningVisible).toBe(true);
  expect(tokens.warningBorder).toBe(
    `rgb(${color(tokens.warning).r}, ${color(tokens.warning).g}, ${color(tokens.warning).b})`,
  );
  expect(contrast(tokens.warningBorder, tokens.warningBg)).toBeGreaterThanOrEqual(4.5);

  await uploadJson(page, "{broken", "broken.json");
  await expect(page.getByRole("alert")).toContainText("повреждённый JSON");
  const errorBanner = await page.evaluate(() => {
    const el = document.querySelector(".error-banner")!;
    const s = getComputedStyle(el);
    return { border: s.borderLeftColor, bg: s.backgroundColor };
  });
  expect(contrast(errorBanner.border, errorBanner.bg)).toBeGreaterThanOrEqual(4.5);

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
      return {
        bad: [...new Set(bad)].slice(0, 10),
        count: bad.length,
      };
    });
  const scanSheet = await scan();
  expect(scanSheet.count, scanSheet.bad.join("\n")).toBe(0);

  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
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
  expect(contrast(positive.color, positive.bg)).toBeGreaterThanOrEqual(4.5);
  const scanEducation = await scan();
  expect(scanEducation.count, scanEducation.bad.join("\n")).toBe(0);
});

test("все экраны выдержаны в книжной теме @ac-screens-book", async ({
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
  for (const width of [1280, 1440] as const) {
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
        const dark: string[] = [];
        for (const el of document.querySelectorAll(".app-shell *")) {
          if (el.closest("button, input, select, textarea, summary, a, dialog"))
            continue;
          const r = el.getBoundingClientRect();
          if (r.width * r.height <= 2000 || r.width < 2 || r.height < 2) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === "hidden" || cs.display === "none") continue;
          const bg = parse(cs.backgroundColor);
          if (bg && bg.a > 0.05 && lum(bg) < 0.75)
            dark.push(`${el.tagName}.${String(el.className).slice(0, 30)} L=${lum(bg).toFixed(2)}`);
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
        return {
          sheetBg: s.backgroundColor,
          bodyBg: body.backgroundColor,
          headingColor: getComputedStyle(heading).color,
          font: getComputedStyle(document.querySelector("main p, main h2, .welcome h1")!).fontFamily,
          scrollW: document.documentElement.scrollWidth,
          innerW: innerWidth,
          dark: [...new Set(dark)].slice(0, 8),
          darkCount: dark.length,
          colored: [...new Set(colored)].slice(0, 8),
          coloredCount: colored.length,
        };
      });
      expect(result.sheetBg, `${screen.name}@${width}: фон листа`).toBe("rgb(255, 255, 255)");
      expect(result.font, `${screen.name}@${width}: шрифт`).toContain("Noto Serif");
      expect(luminance(result.headingColor), `${screen.name}@${width}: текст`).toBeLessThanOrEqual(0.05);
      expect(result.scrollW, `${screen.name}@${width}: прокрутка`).toBeLessThanOrEqual(result.innerW);
      expect(result.darkCount, `${screen.name}@${width}: тёмные заливки\n${result.dark.join("\n")}`).toBe(0);
      expect(result.coloredCount, `${screen.name}@${width}: цветные элементы\n${result.colored.join("\n")}`).toBe(0);
    }
  }
});
