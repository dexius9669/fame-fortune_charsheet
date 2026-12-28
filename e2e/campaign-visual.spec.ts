import { importCharacter, waitForSaved } from "./helpers";
import { test, expect } from "@playwright/test";
import { person } from "../tests/helpers";
import { STORAGE_KEY } from "../src/storage";
import { mkdirSync } from "node:fs";

test("изменённые сообщения сохранения и импорта: обе темы", async ({
  page,
}, info) => {
  test.skip(
    !process.env.CAMPAIGN_VISUAL,
    "Только целевые снимки изменённого интерфейса",
  );
  const c = person();
  c.mode = "campaign";
  await page.goto("./");
  await importCharacter(page, c, "visual.json");
  mkdirSync("docs/campaign-readiness", { recursive: true });
  for (const theme of ["dark", "light"]) {
    if ((await page.locator("html").getAttribute("data-theme")) !== theme) {
      await page
        .getByRole("button", {
          name: theme === "light" ? "Светлая тема" : "Тёмная тема",
          exact: true,
        })
        .click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    }
    await page.evaluate((key) => {
      const original = Storage.prototype.setItem;
      (window as unknown as { restoreStorage: () => void }).restoreStorage =
        () => {
          Storage.prototype.setItem = original;
        };
      Storage.prototype.setItem = function (k, v) {
        if (k === key)
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        original.call(this, k, v);
      };
    }, STORAGE_KEY);
    await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
    await expect(page.locator('[data-save-state="error"]')).toBeVisible();
    await page.locator(".save-problem").scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `docs/campaign-readiness/save-${info.project.name}-${theme}.png`,
    });
    await page.evaluate(() =>
      (window as unknown as { restoreStorage: () => void }).restoreStorage(),
    );
    await page.getByRole("button", { name: "Повторить сохранение" }).click();
    await waitForSaved(page);
    await importCharacter(page, c, "visual.json", { replace: false });
    await expect(
      page.getByRole("dialog", { name: "Заменить текущий лист?" }),
    ).toBeVisible();
    expect(
      await page
        .getByRole("dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await page.screenshot({
      path: `docs/campaign-readiness/import-${info.project.name}-${theme}.png`,
    });
    await page
      .getByRole("button", { name: "Отмена", exact: true })
      .click();
    await page.getByRole("button", { name: "Лечение −1", exact: true }).click();
  }
});
