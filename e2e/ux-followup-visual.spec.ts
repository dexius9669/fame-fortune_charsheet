import { makeItem, equip } from "../src/engine/equipment";
import { test, expect } from "@playwright/test";
import { exportCharacter, THEME_KEY } from "../src/storage";
import { followupCharacter, followupMage } from "../tests/ux-followup-fixtures";

const phase = process.env.IX1_PHASE ?? "after";
test.use({
  baseURL:
    process.env.IX1_BASE_URL ?? "http://127.0.0.1:4173/fame-fortune_charsheet/",
});

for (const theme of ["dark", "light"]) {
  for (const width of [320, 390, 768, 1280]) {
    test(`IX.1 ${theme} ${width}: реальные экраны и вложенные редакторы`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("./");
      await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
        name: "followup.json",
        mimeType: "application/json",
        buffer: Buffer.from(exportCharacter(followupCharacter())),
      });
      await page.evaluate(
        ([key, value]) => localStorage.setItem(key, value),
        [THEME_KEY, theme],
      );
      await page.reload();
      await page
        .getByRole("table", { name: "Вооружение" })
        .getByRole("button", { name: /Дубина/ })
        .click();
      const path = `docs/ux-followup/${phase}/${theme}-${width}`;
      await page.locator("main").screenshot({ path: `${path}-sheet.png` });
      if (phase === "before") {
        await page
          .getByRole("button", { name: "Боевые условия", exact: true })
          .click();
        await page
          .getByRole("dialog")
          .screenshot({ path: `${path}-combat.png` });
        await page.getByLabel("Закрыть диалог").click();
      }
      await page.locator(".checks > summary").click();
      await page.getByText("Формы Безумия · к6", { exact: true }).click();
      await page.locator(".checks").screenshot({ path: `${path}-checks.png` });
      for (const name of ["Добавить состояние", "Отдых и усталость"]) {
        await page.getByRole("button", { name, exact: true }).click();
        await page.getByRole("dialog").screenshot({
          path: `${path}-${name.startsWith("Добавить") ? "conditions" : "rest"}.png`,
        });
        await page.getByLabel("Закрыть диалог").click();
      }
      if (phase === "after") {
        await expect(
          page.getByRole("button", { name: "Боевые условия", exact: true }),
        ).toHaveCount(0);
        await expect(
          page.getByLabel("Атакующее существо владеет магией"),
        ).toHaveCount(0);
      }
      await page
        .locator(".tab-bar")
        .getByRole("button", { name: "Образование", exact: true })
        .click();
      const education = page
        .locator("details.section")
        .filter({
          has: page.locator("summary", {
            hasText: "Дополнительно: свои курсы",
          }),
        });
      await education.locator(":scope > summary").click();
      await education.screenshot({ path: `${path}-education-editor.png` });
      await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
        name: "mage.json",
        mimeType: "application/json",
        buffer: Buffer.from(exportCharacter(followupMage(true))),
      });
      await page.locator("main").screenshot({ path: `${path}-effects.png` });
      if (phase === "after") {
        const checksLabels = ["Яды и болезни", "Против Чар"];
        await page.locator(".checks > summary").click();
        for (const name of checksLabels) {
          const lines = await page
            .locator(".memo-table--numeric td")
            .filter({ hasText: name })
            .evaluate((el) => {
              const range = document.createRange();
              range.selectNodeContents(el);
              return range.getClientRects().length;
            });
          expect(lines).toBe(1);
        }
        const heavy = followupCharacter();
        const armor = makeItem("armor-heavy");
        heavy.items.push(armor);
        equip(heavy, armor.id, true);
        await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
          name: "heavy.json",
          mimeType: "application/json",
          buffer: Buffer.from(exportCharacter(heavy)),
        });
        const defense = page.locator("section.section").filter({
          has: page.getByRole("heading", { name: "Защита", exact: true }),
        });
        await expect(
          page.getByRole("button", { name: "Открыть шлем", exact: true }),
        ).toBeVisible();
        await defense.screenshot({ path: `${path}-helmet-closed.png` });
        await page
          .getByRole("button", { name: "Открыть шлем", exact: true })
          .click();
        await defense.screenshot({ path: `${path}-helmet-open.png` });
        for (const flag of ["knockedDown", "blind", "paralyzed"]) {
          await page
            .getByRole("button", { name: "Добавить состояние", exact: true })
            .click();
          const modal = page.getByRole("dialog");
          await modal
            .getByLabel("Добавляемое состояние", { exact: true })
            .selectOption(flag);
          await modal
            .getByRole("button", { name: "Добавить состояние", exact: true })
            .click();
          await page.getByLabel("Закрыть диалог").click();
        }
        await page
          .locator("section.section")
          .filter({
            has: page.getByRole("heading", { name: "Состояние", exact: true }),
          })
          .screenshot({ path: `${path}-active-conditions.png` });
      }
    });
  }
}
