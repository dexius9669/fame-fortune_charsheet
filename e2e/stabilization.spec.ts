import { test, expect, type Page } from "@playwright/test";
import { person } from "../tests/helpers";
import { exportCharacter } from "../src/storage";
import { setCreationStage } from "../src/engine/character";
async function load(page: Page, stage: "review" | "education") {
  const c = person();
  setCreationStage(c, stage);
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  await page.goto("./");
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name: "control.json",
    mimeType: "application/json",
    buffer: Buffer.from(exportCharacter(c)),
  });
}
test("VIII-R07 завершение создания начинает лист сверху", async ({ page }) => {
  await load(page, "review");
  await expect(
    page.getByRole("button", {
      name: "Завершить создание персонажа",
      exact: true,
    }),
  ).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  // DOM click avoids Playwright scrolling to the button and masking the regression.
  await page
    .getByRole("button", { name: "Завершить создание персонажа", exact: true })
    .evaluate((b: HTMLButtonElement) => b.click());
  await expect(
    page.getByRole("button", { name: "Имущество", exact: true }),
  ).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
test("VIII-R07 образование → магазин сверху; покупка сохраняет прокрутку", async ({
  page,
}) => {
  await load(page, "education");
  await expect(
    page.getByRole("button", { name: /Далее: Снаряжение/ }),
  ).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await page
    .getByRole("button", { name: /Далее: Снаряжение/ })
    .evaluate((b: HTMLButtonElement) => b.click());
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  const buy = page.getByRole("button", { name: "Купить Кинжал", exact: true });
  await buy.scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(0);
  await page.evaluate(() => {
    const w = window as typeof window & { navigationScrollCalls: number };
    w.navigationScrollCalls = 0;
    const original = window.scrollTo.bind(window);
    window.scrollTo = ((...args: Parameters<typeof window.scrollTo>) => {
      w.navigationScrollCalls++;
      original(...args);
    }) as typeof window.scrollTo;
  });
  await buy.evaluate((b: HTMLButtonElement) => b.click());
  // Buying can grow the summary by one text line; native scroll anchoring may
  // adjust the numeric offset. It must not navigate/reset the viewport.
  await expect(buy).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  expect(
    await page.evaluate(
      () =>
        (window as typeof window & { navigationScrollCalls: number })
          .navigationScrollCalls,
    ),
  ).toBe(0);
});
