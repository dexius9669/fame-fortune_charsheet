import { test, expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { person, trained } from "../tests/helpers";
import { type Character } from "../src/model/character";
import { buyItem, splitItem } from "../src/engine/equipment";
import { setCreationStage } from "../src/engine/character";
import { STORAGE_KEY, THEME_KEY } from "../src/storage";

const phase = process.env.RELEASE_PHASE ?? "after";
const output = `docs/release-screenshots/${phase}`;
const before = phase === "before";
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
function rich() {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  c.age = 52;
  c.generation.doubled = true;
  c.generation.origin = "wealthy";
  return c;
}

test("release: сравнительные экраны, обе темы и границы текста", async ({
  page,
}, info) => {
  test.skip(
    !process.env.RELEASE_EVIDENCE ||
      !["desktop", "firefox"].includes(info.project.name),
    "Снимки по запросу",
  );
  test.setTimeout(300000);
  await mkdir(output, { recursive: true });
  const errors: string[] = [];
  const resources: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) resources.push(`${r.status()} ${r.url()}`);
  });
  await page.goto(process.env.RELEASE_BASE_URL ?? "./");
  const metrics: unknown[] = [];
  for (const theme of ["dark", "light"])
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: width >= 1000 ? 1000 : 844 });
      for (const screen of [
        "education",
        "specialization",
        "shop-filters",
        "services",
        "return",
        "ammunition",
      ]) {
        const c = rich();
        if (screen === "education" || screen === "specialization") {
          trained(c, "engineer", "Гражданская");
          setCreationStage(c, "education");
        } else if (screen === "ammunition") {
          buyItem(c, "shortbow");
          buyItem(c, "quiver");
          buyItem(c, "arrows");
          const special = splitItem(
            c,
            c.items.find((x) => x.catalogId === "arrows")!.id,
            5,
          );
          special.material = "silver";
          special.magic.enchanted = true;
          special.magic.B = 2;
          c.mode = "campaign";
        } else {
          setCreationStage(c, "equipment");
          trained(c, "weapon:compositebow");
          if (screen === "return") {
            buyItem(c, "arrows", 3);
            c.items[0].paidBronze = 1000;
          }
        }
        await seed(page, c, theme);
        if (screen === "education" || screen === "specialization") {
          if (!(await page.locator(".budget-values").isVisible()))
            await page
              .locator(".mobile-selection-disclosure > summary")
              .click();
          await page.getByLabel("Поиск обучения").fill("Инженер");
          if (screen === "specialization" && !before)
            await page
              .getByRole("button", { name: "Добавить: Инженер", exact: true })
              .click();
        }
        if (screen === "shop-filters") {
          await page
            .getByLabel("Только освоенное оружие", { exact: true })
            .check();
          await page
            .getByRole("group", { name: "Категории товаров" })
            .getByRole("button", { name: "Доспехи", exact: true })
            .click();
        }
        if (screen === "services")
          await page.getByLabel("Поиск товара").fill("общем зале");
        if (screen === "return")
          await page.getByLabel("Поиск товара").fill("Стрелы");
        if (screen === "ammunition")
          await page
            .locator(".weapon-actions")
            .getByRole("button", { name: /Израсходовать:/ })
            .click();
        const size = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          width: innerWidth,
          font: parseFloat(getComputedStyle(document.body).fontSize),
          dialog: [...document.querySelectorAll("dialog[open]")].map((e) =>
            e.getBoundingClientRect().toJSON(),
          ),
          text: [
            ...document.querySelectorAll(
              ".budget-values b,.course-cost > b,.selected-course small,.ammunition-choices button",
            ),
          ].map((e) => {
            const box = e.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(e);
            const rects = [...range.getClientRects()];
            return {
              label: e.textContent,
              box: box.toJSON(),
              rects: rects.map((r) => r.toJSON()),
            };
          }),
        }));
        metrics.push({ theme, screen, ...size });
        if (!before) {
          expect(size.scroll).toBeLessThanOrEqual(width);
          expect(size.font).toBeGreaterThanOrEqual(18);
          for (const box of size.dialog) {
            expect(box.left).toBeGreaterThanOrEqual(0);
            expect(box.right).toBeLessThanOrEqual(width);
          }
          for (const t of size.text)
            if (t.box.width && t.box.height)
              for (const rect of t.rects) {
                expect(rect.left).toBeGreaterThanOrEqual(-1);
                expect(rect.right).toBeLessThanOrEqual(width + 1);
              }
        }
        await page.screenshot({
          path: `${output}/${screen}-${width}-${theme}.png`,
          fullPage: true,
        });
      }
    }
  expect(errors).toEqual([]);
  expect(resources).toEqual([]);
  await writeFile(`${output}/metrics.json`, JSON.stringify(metrics, null, 2));
});

test("release: текстовые PDF полного и компактного листа", async ({
  page,
}, info) => {
  test.skip(
    !process.env.RELEASE_EVIDENCE || info.project.name !== "desktop",
    "PDF по запросу в Chromium",
  );
  await mkdir(output, { recursive: true });
  const c = rich();
  trained(c, "engineer", "Гражданская");
  const partial = trained(c, "lore", "Астрономия");
  partial.completed = false;
  partial.studiedDays = 500;
  c.mode = "campaign";
  c.vitals.wounds = 0.5;
  buyItem(c, "shortbow");
  buyItem(c, "quiver");
  buyItem(c, "arrows");
  await page.goto(process.env.RELEASE_BASE_URL ?? "./");
  await seed(page, c, "dark");
  await page.evaluate(() => {
    window.print = () => {};
  });
  for (const mode of ["полный", "компактный"]) {
    await page.emulateMedia({ media: "screen" });
    await page.locator(".character-menu > summary").click();
    await page
      .getByRole("button", { name: `Печать: ${mode} лист`, exact: true })
      .click();
    await page.emulateMedia({ media: "print" });
    if (!before) {
      await expect(page.locator(".print-sheet")).toContainText("5 лет");
      await expect(page.locator(".print-sheet")).toContainText(
        "1 год 4 месяца 20 дней",
      );
      await expect(page.locator(".print-sheet")).toContainText("0,5");
    }
    await page.pdf({
      path: `${output}/print-${mode === "полный" ? "full" : "compact"}.pdf`,
      format: "A4",
    });
  }
});
