import { test, expect, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { person, trained } from "../tests/helpers";
import type { Character } from "../src/model/character";
import { setCreationStage } from "../src/engine/character";
import { STORAGE_KEY, THEME_KEY } from "../src/storage";

const phase = process.env.POLISH_PHASE ?? "after";
const output = `docs/polish-screenshots/${phase}`;
const sizes = [
  [1280, 720],
  [1366, 768],
  [1920, 1080],
  [2560, 1440],
  [320, 800],
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
];

async function seed(page: Page, c: Character, theme: string) {
  await page.evaluate(
    ({ c, theme, key, themeKey }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          revision: 0,
          activeId: c.id,
          characters: [c],
        }),
      );
      localStorage.setItem(themeKey, theme);
    },
    { c, theme, key: STORAGE_KEY, themeKey: THEME_KEY },
  );
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
}

test("polish: сравнительные снимки и фактические размеры", async ({
  page,
}, info) => {
  test.skip(
    !process.env.POLISH_EVIDENCE ||
      !["desktop", "firefox"].includes(info.project.name),
    "Снимки по запросу",
  );
  test.setTimeout(300000);
  await mkdir(output, { recursive: true });
  const c = person();
  c.money.silver = 120;
  c.generation.capitalRoll = [6, 6];
  trained(c, "ranger");
  trained(c, "weapon:compositebow");
  trained(c, "weapon:dagger");
  const fixture = JSON.parse(
    await readFile(
      new URL("../tests/fixtures/erzhan-v2.json", import.meta.url),
      "utf8",
    ),
  ).character;
  const metrics: unknown[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./");
  for (const theme of ["dark", "light"])
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      for (const screen of [
        "shop",
        "capital",
        "education",
        "sheet",
        "inventory",
      ]) {
        const character = structuredClone(
          screen === "sheet" || screen === "inventory" ? fixture : c,
        );
        if (screen === "shop" || screen === "capital")
          setCreationStage(character, "equipment");
        if (screen === "capital") {
          character.generation.capitalRoll = null;
          character.generation.manual = false;
          character.money.silver = 0;
        }
        if (screen === "education") setCreationStage(character, "education");
        await seed(page, character, theme);
        if (screen === "inventory")
          await page
            .getByRole("button", { name: "Имущество", exact: true })
            .click();
        if (screen === "shop")
          await page
            .getByRole("group", { name: "Категории товаров" })
            .getByRole("button", { name: "Оружие", exact: true })
            .click();
        const measured = await page.evaluate(() => {
          const rect = (el: Element) => {
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
          };
          const rows = [...document.querySelectorAll(".shop-row")]
            .slice(0, 22)
            .map((el) => ({ id: el.getAttribute("data-good"), ...rect(el) }));
          const traits = [...document.querySelectorAll(".trait-cell")].map(
            (el) => ({
              cell: rect(el),
              name: rect(el.querySelector(".trait-name")!),
              font: getComputedStyle(el.querySelector(".trait-name")!).fontSize,
            }),
          );
          const summary = document.querySelector(".shop-summary");
          const columns = (head: string, row: string) =>
            [head, row].map((s) =>
              [...(document.querySelector(s)?.children ?? [])]
                .slice(0, 5)
                .map((el) => rect(el).x),
            );
          return {
            overflow: document.documentElement.scrollWidth > innerWidth,
            rows,
            traits,
            summary: summary ? rect(summary) : null,
            weapons: columns(".weapon-head", ".weapon-row"),
            inventory: columns(".inventory-head", ".inventory-row"),
          };
        });
        metrics.push({ theme, width, height, screen, ...measured });
        if (phase !== "before") {
          expect(measured.overflow, `${screen} ${width} ${theme}`).toBe(false);
          for (const t of measured.traits)
            expect(t.name.width).toBeLessThanOrEqual(t.cell.width);
        }
        if ([390, 1280, 1920].includes(width)) {
          if (screen === "shop" || screen === "capital") {
            await page.evaluate(() => {
              const list = document.querySelector(".shop-list")!;
              list.scrollTop = 0;
              window.scrollTo(
                0,
                window.scrollY + list.getBoundingClientRect().top - 100,
              );
            });
            await page.screenshot({
              path: `${output}/${screen}-${width}-${theme}.png`,
            });
          } else {
            const selector =
              screen === "sheet" || screen === "inventory"
                ? "main"
                : ".education-selection";
            await page
              .locator(selector)
              .first()
              .screenshot({
                path: `${output}/${screen}-${width}-${theme}.png`,
              });
          }
        }
        if (screen === "shop") {
          await page.locator(".shop-row").nth(8).scrollIntoViewIfNeeded();
          const sticky = await page.locator(".shop-summary").boundingBox();
          metrics.push({ theme, width, screen: "scroll", sticky });
          if (phase !== "before")
            expect(sticky!.height).toBeLessThan(height * 0.22);
        }
      }
    }
  await writeFile(`${output}/metrics.json`, JSON.stringify(metrics, null, 2));
  expect(errors).toEqual([]);
});
