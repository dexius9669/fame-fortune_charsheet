import { importCharacter } from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { parseCharacterJson } from "../src/storage";
import { setCreationStage } from "../src/engine/character";
import type { Character } from "../src/model/character";
const capture = process.env.VII_VISUAL === "1",
  phase = process.env.VII_PHASE ?? "after";
const fixture = (n: string) =>
  parseCharacterJson(
    readFileSync(new URL("../tests/fixtures/" + n, import.meta.url), "utf8"),
  ).character;
const sizes = [
  [320, 844],
  [360, 844],
  [390, 844],
  [430, 844],
  [480, 844],
  [560, 844],
  [600, 900],
  [768, 1024],
  [1280, 720],
  [1366, 768],
  [1920, 1080],
  [2560, 1440],
];
async function load(page: Page, c: Character, theme: string) {
  await page.goto(process.env.VII_BASE_URL ?? "./");
  await importCharacter(page, c, "visual.json");
  if ((await page.locator("html").getAttribute("data-theme")) !== theme) {
    await page
      .getByRole("button", {
        name: theme === "light" ? "Светлая тема" : "Тёмная тема",
        exact: true,
      })
      .click();
    await page.waitForTimeout(80);
  }
  await page.evaluate(() => document.fonts.ready);
}
async function inventory(page: Page) {
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
}
test("VII: фактические снимки, обе темы и все заданные разрешения", async ({
  page,
  browserName,
}, info) => {
  test.skip(!capture);
  test.setTimeout(600000);
  const folder = `test-results/iteration-vii-${phase}-${browserName}`;
  mkdirSync(folder, { recursive: true });
  const metrics: unknown[] = [];
  const issues: string[] = [];
  page.on("pageerror", (e) => issues.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) issues.push(`${r.status()} ${r.url()}`);
  });
  const shot = async (name: string, w: number, h: number, theme: string) => {
    await page.evaluate(() => document.fonts.ready);
    const data = await page.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
      font: getComputedStyle(document.body).fontSize,
      summaryHeight:
        document.querySelector(".shop-summary")?.getBoundingClientRect()
          .height ?? 0,
      dialog: !!document.querySelector("[role=dialog]"),
      nav: [...document.querySelectorAll(".step-nav button")].map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, text: e.textContent };
      }),
    }));
    metrics.push({ name, w, h, theme, ...data });
    expect(data.scroll).toBeLessThanOrEqual(w + 1);
    expect(parseFloat(data.font)).toBeGreaterThanOrEqual(17);
    if (data.summaryHeight)
      expect(data.summaryHeight).toBeLessThanOrEqual(w < 600 ? 230 : 200);
    const file = `${name}-${w}-${theme}.png`;
    await page.screenshot({ path: `${folder}/${file}`, fullPage: true });
    if ((w === 390 && theme === "dark") || (w === 1280 && theme === "light")) {
      const dir = `docs/iteration-vii-screenshots/${phase}${browserName === "firefox" ? "-firefox" : ""}`;
      mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: `${dir}/${file}`, fullPage: true });
    }
  };
  for (const [w, h] of sizes)
    for (const theme of ["dark", "light"]) {
      await page.setViewportSize({ width: w, height: h });
      const albert = fixture("albert-v3.json");
      await load(page, albert, theme);
      await shot("magic-items", w, h, theme);
      await inventory(page);
      await shot("inventory", w, h, theme);
      if (phase !== "before") {
        await page
          .getByRole("button", { name: "Выбрать несколько", exact: true })
          .click();
        await page.getByRole("dialog").getByRole("checkbox").first().check();
        await page
          .getByLabel("Куда переложить выбранное")
          .selectOption(albert.companions[0].id);
        await shot("batch-transfer", w, h, theme);
        await page.getByRole("button", { name: "Отмена", exact: true }).click();
        await page
          .locator('[data-stock="waterskin"]')
          .getByRole("button", { name: "Вода", exact: true })
          .click();
        await shot("water", w, h, theme);
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "Закрыть диалог", exact: true })
          .click();
      }
      const creation = fixture("albert-v3.json");
      creation.mode = "creation";
      setCreationStage(creation, "equipment");
      creation.money.gold = 100;
      await load(page, creation, theme);
      if (phase !== "before")
        await page
          .getByLabel("Куда складывать покупки")
          .selectOption(creation.companions[0].id);
      await page.getByLabel("Поиск товара").fill("Стрелы");
      await shot("shop", w, h, theme);
      await page
        .getByRole("button", {
          name: "Массовая закупка: Стрелы, 20 шт.",
          exact: true,
        })
        .click();
      await page.getByRole("dialog").getByRole("spinbutton").fill("4");
      await shot("bulk-purchase", w, h, theme);
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Закрыть диалог", exact: true })
        .click();
      await page
        .getByRole("button", { name: "2 Происхождение", exact: true })
        .click();
      await shot("inheritance", w, h, theme);
      await page.getByRole("button", { name: "1 Черты", exact: true }).click();
      await page
        .locator("summary")
        .filter({ hasText: "Дополнительно: ручной ввод и броски" })
        .click();
      await shot("traits", w, h, theme);
      const maguss = fixture("maguss-v3.json");
      await load(page, maguss, theme);
      if (phase !== "before") {
        await page
          .getByRole("button", { name: "Добавить воздействие", exact: true })
          .click();
        await page
          .getByLabel("Название воздействия", { exact: true })
          .fill("Зрение Мага");
        await page
          .getByRole("button", {
            name: "Сохранить воздействие",
            exact: true,
          })
          .click();
        await page
          .getByRole("button", { name: "Персонаж", exact: true })
          .click();
        await shot("active-spell", w, h, theme);
      }
      await inventory(page);
      await shot("transport", w, h, theme);
      if (phase !== "before") {
        await page
          .getByRole("button", { name: "Запрячь", exact: true })
          .click();
        await shot("harness", w, h, theme);
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "Закрыть диалог", exact: true })
          .click();
      }
    }
  writeFileSync(
    `${folder}/metrics.json`,
    JSON.stringify({ metrics, issues }, null, 2),
  );
  expect(issues).toEqual([]);
  await info.attach("metrics", {
    path: `${folder}/metrics.json`,
    contentType: "application/json",
  });
});
