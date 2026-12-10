import { test, type Page } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createCharacter, type Character } from "../src/model/character";
import { STORAGE_KEY, THEME_KEY } from "../src/storage";
import { buyItem } from "../src/engine/equipment";
import { finishCreation, setCreationStage } from "../src/engine/character";
import type { CreationStage } from "../src/model/character";
import { person, trained, magician } from "../tests/helpers";

/**
 * Reproducible visual evidence. Run explicitly:
 *   VISUAL_EVIDENCE=1 npx playwright test e2e/visual.spec.ts --project=desktop
 * `VISUAL_PHASE=before|after` selects the output directory (default: after).
 */
const phase = process.env.VISUAL_PHASE ?? "after";
const evidence = `docs/visual-screenshots/${phase}`;

async function seed(page: Page, c: Character, theme: string) {
  await page.evaluate(
    ({ key, character, theme, themeKey }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          revision: 0,
          activeId: character.id,
          characters: [character],
        }),
      );
      localStorage.setItem(themeKey, theme);
    },
    { key: STORAGE_KEY, character: c, theme, themeKey: THEME_KEY },
  );
  await page.reload();
}

const MEASURE = [
  "body",
  ".app-shell",
  "main",
  ".masthead",
  ".brand",
  ".character-bar",
  ".character-bar h1",
  ".character-bar .character-meta",
  ".eyebrow",
  ".summary-strip",
  ".summary-strip > div",
  ".summary-strip strong",
  ".summary-strip small",
  ".sidebar",
  ".sidebar nav button",
  ".section",
  ".section-heading",
  ".section-heading h2",
  ".hint",
  ".micro",
  ".field > span",
  ".trait-table",
  ".trait-cell",
  ".trait-name",
  ".trait-value",
  ".state-row",
  ".state-line",
  ".section p",
  ".weapon-table",
  ".weapon-row",
  ".weapon-name b",
  ".weapon-ba",
  ".weapon-props",
  ".defense-value strong",
  ".defense-table",
  ".supply-row",
  ".inventory-row",
  ".inventory-item-main strong",
  ".inventory-item-main small",
  ".item-qty",
  ".item-load",
  ".inventory-quick-actions button",
  ".carrier-card",
  ".carrier-card h3",
  ".carrier-load",
  ".record-card",
  ".shop-row h3",
  ".shop-row small",
  ".course-catalog-row h3",
  ".course-summary",
  ".spell > summary",
  "button",
  "input",
  "select",
];

async function measure(page: Page) {
  return page.evaluate((selectors) => {
    const px = (v: string) => {
      const n = Number.parseFloat(v);
      return Number.isFinite(n) ? Math.round(n * 10) / 10 : v;
    };
    const rows: Record<string, unknown>[] = [];
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (!el) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      rows.push({
        selector,
        fontSize: px(cs.fontSize),
        lineHeight: cs.lineHeight === "normal" ? "normal" : px(cs.lineHeight),
        height: Math.round(r.height * 10) / 10,
        width: Math.round(r.width * 10) / 10,
        padding: cs.padding,
        color: cs.color,
        background: cs.backgroundColor,
      });
    }
    return {
      viewport: { width: innerWidth, height: innerHeight },
      scrollWidth: document.documentElement.scrollWidth,
      contentWidth: document.querySelector("main")?.getBoundingClientRect()
        .width,
      rows,
    };
  }, MEASURE);
}

const fixture = new URL("../tests/fixtures/erzhan-v2.json", import.meta.url);

async function playCharacter() {
  const data = JSON.parse(await readFile(fixture, "utf8"));
  const c: Character = data.character;
  c.identity.name = "Ержан";
  if (c.mode !== "campaign") finishCreation(c);
  return c;
}

async function magicCharacter() {
  const c = magician();
  c.identity.name = "Заклинатель";
  finishCreation(c);
  return c;
}

async function educationCharacter() {
  const c = person();
  trained(c, "ranger");
  trained(c, "weapon:spear");
  c.generation.educationApproved = true;
  setCreationStage(c, "education");
  return c;
}

async function shopCharacter() {
  const c = person();
  c.money.silver = 120;
  buyItem(c, "dagger");
  buyItem(c, "torches");
  setCreationStage(c, "equipment");
  return c;
}

async function journalCharacter() {
  const c = person();
  finishCreation(c);
  c.records = [
    {
      id: "rec-1",
      kind: "goal",
      name: "Вернуть клинок отца",
      status: "В пути",
      description: "Клинок удерживает зимний князь в крепости на перевале.",
      obligations: "Не вступать в союз с разбойниками.",
      reward: "Слава рода и помощь ярла.",
      result: "",
      at: new Date("2026-01-12").toISOString(),
    },
    {
      id: "rec-2",
      kind: "reputation",
      name: "Доверие лесного народа",
      status: "Осторожное",
      description: "Помог проводникам у брода.",
      obligations: "",
      reward: "",
      result: "",
      at: new Date("2026-02-02").toISOString(),
    },
  ];
  c.identity.notes =
    "Держать путь на север до первых заморозков.\nОставить долю добычи проводникам.";
  return c;
}

const screens = [
  ["sheet", async () => playCharacter(), "", ""],
  ["inventory", async () => playCharacter(), "", "Имущество"],
  ["journal", async () => journalCharacter(), "", "Журнал"],
  ["magic", async () => magicCharacter(), "", "Магия"],
  ["education", async () => educationCharacter(), "education", ""],
  ["shop", async () => shopCharacter(), "equipment", ""],
  ["traits", async () => createCharacter(), "traits", ""],
  ["origin", async () => person(), "origin", ""],
] as const;

test("visual evidence", async ({ page }, testInfo) => {
  test.skip(
    !process.env.VISUAL_EVIDENCE,
    "Visual evidence runs on request only",
  );
  test.skip(testInfo.project.name !== "desktop", "Desktop screenshot matrix");
  test.setTimeout(240000);
  await mkdir(evidence, { recursive: true });
  const metrics: Record<string, unknown>[] = [];
  await page.goto("./");
  for (const theme of ["dark", "light"]) {
    for (const width of [320, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({
        width,
        height: width === 1920 ? 1080 : 900,
      });
      for (const [name, source, stage, tab] of screens) {
        const character = await source();
        if (stage) setCreationStage(character, stage as CreationStage);
        await seed(page, character, theme);
        if (tab)
          await page
            .getByRole("navigation", { name: "Разделы листа" })
            .getByRole("button", { name: tab, exact: true })
            .click();
        await page.waitForTimeout(80);
        if ([390, 1440, 1920].includes(width)) {
          await page.screenshot({
            path: `${evidence}/${name}-${width}-${theme}.png`,
            fullPage: true,
          });
        }
        if ([390, 1920].includes(width)) {
          if (name === "sheet") {
            for (const [slug, title] of [
              ["traits", "Черты"],
              ["state", "Состояние"],
              ["weapons", "Вооружение"],
              ["defense", "Защита"],
              ["supplies", "Припасы"],
            ] as const) {
              const section = page
                .locator("main section")
                .filter({
                  has: page.getByRole("heading", { name: title, exact: true }),
                })
                .first();
              if (await section.count())
                await section.screenshot({
                  path: `${evidence}/section-${slug}-${width}-${theme}.png`,
                });
            }
          }
          if (name === "inventory") {
            const group = page.locator(".inventory-group").first();
            if (await group.count())
              await group.screenshot({
                path: `${evidence}/section-inventory-${width}-${theme}.png`,
              });
            const animal = page.locator(".carrier-card").first();
            if (await animal.count())
              await animal.screenshot({
                path: `${evidence}/section-animal-${width}-${theme}.png`,
              });
          }
          if (name === "journal") {
            const record = page.locator(".record-card").first();
            if (await record.count())
              await record.screenshot({
                path: `${evidence}/section-record-${width}-${theme}.png`,
              });
          }
        }
        if ([390, 1920].includes(width)) {
          metrics.push({
            screen: name,
            theme,
            ...(await measure(page)),
          });
        }
      }
    }
  }
  await writeFile(`${evidence}/metrics.json`, JSON.stringify(metrics, null, 2));
});

test("reference modal and print", async ({ page }, testInfo) => {
  test.skip(
    !process.env.VISUAL_EVIDENCE,
    "Visual evidence runs on request only",
  );
  test.skip(testInfo.project.name !== "desktop", "Desktop screenshot matrix");
  await mkdir(evidence, { recursive: true });
  const c = await playCharacter();
  await page.goto("./");
  await seed(page, c, "dark");
  await page.getByRole("button", { name: "Справочник", exact: true }).click();
  await page.screenshot({
    path: `${evidence}/reference-1920-dark.png`,
  });
  await page.getByLabel("Закрыть диалог").click();
  await page
    .getByRole("button", { name: /^Персонажи/ })
    .first()
    .click();
  await page.screenshot({
    path: `${evidence}/manage-1920-dark.png`,
  });
  await page.getByLabel("Закрыть диалог").click();
  await page.evaluate(() => {
    window.print = () => {};
  });
  await page.locator(".character-menu > summary").click();
  await page
    .getByRole("button", { name: "Печать: полный лист", exact: true })
    .click();
  await page.emulateMedia({ media: "print" });
  await page.pdf({
    path: `${evidence}/print-sheet.pdf`,
    format: "A4",
    printBackground: false,
  });
});
