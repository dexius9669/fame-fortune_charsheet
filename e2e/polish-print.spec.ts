import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { person, trained } from "../tests/helpers";
import { buyItem } from "../src/engine/equipment";
import { exportCharacter } from "../src/storage";

test("POL: полный и компактный печатные листы сохраняют номенклатуру", async ({
  page,
}, info) => {
  const c = person();
  c.money.gold = 100;
  c.identity.name = "Печатная проверка ПсИУ";
  trained(c, "engineer", "Военная");
  trained(c, "soldier-bow", "longbow");
  trained(c, "shield-training");
  for (const id of [
    "longbow",
    "dagger",
    "bastard",
    "shirt-linen",
    "quiver",
    "arrows",
    "mule",
    "waterskin",
  ])
    buyItem(c, id);
  c.mode = "campaign";
  await page.goto("./");
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name: "print.json",
    mimeType: "application/json",
    buffer: Buffer.from(exportCharacter(c)),
  });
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
    await page.setViewportSize({ width: 702, height: 1000 });
    const print = page.locator(".print-sheet");
    await expect(print).toBeVisible();
    await expect(page.locator(".app-shell")).toBeHidden();
    for (const text of [
      "Проницательность",
      "Владение Щитом",
      "Лук, длинный",
      "Меч, полуторный / Бастард",
      "Военная специализация",
      "20/20",
    ])
      await expect(print).toContainText(text);
    await expect(print).not.toContainText("longbow");
    await expect(print).not.toContainText("Подготовка щитоносца");
    const traits = await page.locator(".print-traits th").evaluateAll((cells) =>
      cells.map((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return {
          cell: cell.getBoundingClientRect().toJSON(),
          text: range.getBoundingClientRect().toJSON(),
        };
      }),
    );
    for (const t of traits) {
      expect(t.text.left).toBeGreaterThanOrEqual(t.cell.left);
      expect(t.text.right).toBeLessThanOrEqual(t.cell.right);
    }
    if (info.project.name === "desktop") {
      await mkdir("docs/polish-screenshots", { recursive: true });
      await page.pdf({
        path: `docs/polish-screenshots/print-${mode === "полный" ? "full" : "compact"}.pdf`,
        format: "A4",
        printBackground: false,
      });
    }
  }
});
