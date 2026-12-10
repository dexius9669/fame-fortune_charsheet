import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { magician } from "../tests/helpers";
import { finishCreation } from "../src/engine/character";
import { exportCharacter } from "../src/storage";

const fixture = new URL("../tests/fixtures/erzhan-v2.json", import.meta.url);
async function importText(page: Page, text: string) {
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name: "character.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
}
const px = (value: string) => Number.parseFloat(value);

test("дизайн-система: ширина, типографика, действия и масштабирование", async ({
  page,
}) => {
  await page.goto("./");
  await importText(page, await readFile(fixture, "utf8"));
  await page.setViewportSize({ width: 1920, height: 1080 });
  const shell = await page.locator(".app-shell").boundingBox();
  expect(shell!.width).toBeLessThanOrEqual(832);
  const sizes = await page.evaluate(() => {
    const style = (selector: string) => {
      const el = document.querySelector(selector);
      return el ? getComputedStyle(el) : null;
    };
    return {
      name: style(".character-bar h1")?.fontSize,
      section: style(".section-heading h2")?.fontSize,
      traitValue: style(".trait-cell .trait-value")?.fontSize,
      traitName: style(".trait-cell .trait-name")?.fontSize,
      ba: style(".weapon-ba")?.fontSize,
      defense: style(".defense-value strong")?.fontSize,
      props: style(".weapon-props")?.fontSize,
      micro: style(".micro")?.fontSize,
      body: getComputedStyle(document.body).fontSize,
      button: style(".context-actions button")?.fontSize,
      controlHeight: style(".context-actions button")?.minHeight,
    };
  });
  expect(px(sizes.name!)).toBeGreaterThanOrEqual(31);
  expect(px(sizes.section!)).toBeGreaterThanOrEqual(21);
  expect(px(sizes.traitValue!)).toBeGreaterThanOrEqual(23);
  expect(px(sizes.traitName!)).toBeGreaterThanOrEqual(15);
  expect(px(sizes.ba!)).toBeGreaterThanOrEqual(21);
  expect(px(sizes.defense!)).toBeGreaterThanOrEqual(30);
  expect(px(sizes.props!)).toBeGreaterThanOrEqual(15);
  expect(px(sizes.micro!)).toBeGreaterThanOrEqual(14);
  expect(px(sizes.body!)).toBeGreaterThanOrEqual(17);
  expect(px(sizes.button!)).toBeGreaterThanOrEqual(16);
  expect(px(sizes.controlHeight!)).toBeGreaterThanOrEqual(40);

  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Выстрелить стрелой", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Выстрелить болтом", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Подобрать боеприпасы", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Израсходовать:/ }).first(),
  ).toBeVisible();

  for (const width of [320, 390, 430, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }

  await page.setViewportSize({ width: 640, height: 900 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-sheet")).toBeVisible();
  await expect(page.locator(".app-shell")).toBeHidden();
  await expect(page.locator(".print-sheet")).toContainText("Ержан");
});

test("клавиатура и обе темы: фокус, переключатели и контрастные состояния", async ({
  page,
}) => {
  await page.goto("./");
  const c = magician();
  finishCreation(c);
  await importText(page, exportCharacter(c));
  await page.locator(".skip-link").focus();
  await expect(page.locator(".skip-link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#workspace$/);
  await page.getByRole("button", { name: "Включить светлую тему" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Включить тёмную тему" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Справочник", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByLabel("Закрыть диалог").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator(".character-menu > summary").click();
  await expect(
    page.getByRole("button", { name: "Экспорт JSON", exact: true }),
  ).toBeVisible();
});
