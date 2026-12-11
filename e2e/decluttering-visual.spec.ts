import { test, type Page } from "@playwright/test";
import { exportCharacter, THEME_KEY } from "../src/storage";
import { uxCharacter } from "../tests/ux-fixtures";
import { caster, cast, charm } from "../tests/viii-1-helpers";

const phase = process.env.UX_SHOT_PHASE ?? "after";

async function load(page: Page, theme: "dark" | "light") {
  await page.goto("./");
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name: "ux.json",
    mimeType: "application/json",
    buffer: Buffer.from(exportCharacter(uxCharacter())),
  });
  await page.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    [THEME_KEY, theme],
  );
  await page.reload();
  await page.getByRole("heading", { name: "Черты", exact: true }).waitFor();
}

async function shot(
  locator: ReturnType<Page["locator"]>,
  name: string,
  width: number,
) {
  await locator.screenshot({
    path: `docs/ux-decluttering/${phase}/${name}-${width}.png`,
  });
}

test("UX-аудит: основные экраны на пяти ширинах", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  for (const theme of ["dark", "light"] as const) {
    await load(page, theme);
    for (const width of [320, 390, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => window.scrollTo(0, 0));
      const suffix = `${testInfo.project.name}-${theme}`;
      await page.locator("main").screenshot({
        path: `docs/ux-decluttering/${phase}/sheet-${suffix}-${width}.png`,
        animations: "disabled",
      });
      const checks = page.locator(".checks");
      if (await checks.count()) {
        if (
          (await checks.locator(":scope > summary").getAttribute("open")) ===
          null
        )
          await checks.locator(":scope > summary").click();
        await shot(checks, `checks-${suffix}`, width);
        await checks.locator(":scope > summary").click();
      }
      const armament = page
        .locator("section.section")
        .filter({
          has: page.getByRole("heading", { name: "Вооружение", exact: true }),
        });
      if (await armament.count()) {
        await shot(armament.first(), `armament-${suffix}`, width);
        const defense = page
          .locator("section.section")
          .filter({
            has: page.getByRole("heading", { name: "Защита", exact: true }),
          });
        if (await defense.count())
          await shot(defense.first(), `defense-${suffix}`, width);
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    const tabs = page.locator(".tab-bar");
    await tabs
      .getByRole("button", { name: "Образование", exact: true })
      .click();
    const learned = page.locator(".learned-education").first();
    if (await learned.count()) {
      await shot(learned, `education-${testInfo.project.name}-${theme}`, 1280);
    }
    await tabs.getByRole("button", { name: "Имущество", exact: true }).click();
    await page.locator("main").screenshot({
      path: `docs/ux-decluttering/${phase}/inventory-${testInfo.project.name}-${theme}.png`,
    });
  }
});

test("UX-аудит: магия и магические предметы", async ({ page }) => {
  test.setTimeout(60_000);
  const c = caster(40);
  cast(c, "Зрение Мага");
  c.items.push(charm("Жемчужина"));
  for (const theme of ["dark", "light"] as const) {
    await page.goto("./");
    await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
      name: "mage.json",
      mimeType: "application/json",
      buffer: Buffer.from(exportCharacter(c)),
    });
    await page.evaluate(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_KEY, theme],
    );
    await page.reload();
    await page
      .locator(".tab-bar")
      .getByRole("button", { name: "Магия", exact: true })
      .click();
    await page.locator("main").screenshot({
      path: `docs/ux-decluttering/${phase}/magic-desktop-${theme}.png`,
    });
    await page.setViewportSize({ width: 390, height: 900 });
    await page.locator("main").screenshot({
      path: `docs/ux-decluttering/${phase}/magic-mobile-${theme}.png`,
    });
    await page.setViewportSize({ width: 1280, height: 900 });
  }
});
