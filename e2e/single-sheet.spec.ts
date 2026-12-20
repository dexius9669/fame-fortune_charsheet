import {
  importCharacter,
  savedCharacter,
  savedDocument,
  waitForSaved,
} from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { person } from "../tests/helpers";
import { caster } from "../tests/viii-1-helpers";
import { catalogs } from "../src/data";
import {
  BACKUP_KEY,
  DAMAGED_KEY,
  STORAGE_KEY,
  parseCharacterJson,
} from "../src/storage";

async function downloadJson(page: Page, name: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name, exact: true }).click();
  const file = await event;
  return readFileSync((await file.path())!, "utf8");
}

test("один лист: пустой экран, меню действий и отмена нового персонажа", async ({
  page,
}) => {
  await page.goto("./");
  await expect(
    page.getByRole("button", { name: "Создать персонажа", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Пустой лист", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Открыть персонажа из JSON",
      exact: true,
    }),
  ).toBeVisible();
  const c = person();
  c.mode = "campaign";
  await importCharacter(page, c, "campaign.json");
  await waitForSaved(page);
  expect(await page.getByRole("button", { name: /^Персонажи/ }).count()).toBe(
    0,
  );
  expect(
    await page
      .getByRole("button", { name: "Скачать резервную копию", exact: true })
      .count(),
  ).toBe(0);
  await page.locator(".character-menu > summary").click();
  for (const label of [
    "Экспорт JSON",
    "Открыть персонажа из JSON",
    "Создать персонажа",
    "Пустой лист",
    "Очистить лист",
  ])
    await expect(
      page.getByRole("button", { name: label, exact: true }),
    ).toBeVisible();
  const before = await savedDocument(page);
  await page
    .getByRole("button", { name: "Создать персонажа", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Начать нового персонажа?",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(c.identity.name);
  expect(
    parseCharacterJson(await downloadJson(page, "Скачать JSON текущего листа"))
      .character,
  ).toEqual(await savedCharacter(page));
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await savedDocument(page)).toEqual(before);
  await expect(
    page.getByRole("heading", { name: c.identity.name, exact: true }),
  ).toBeVisible();
});

test("перенос старой коллекции: активный предложен, исходник скачивается, отмена ничего не меняет", async ({
  page,
}) => {
  const a = person(),
    b = person();
  a.identity.name = "Первый старый";
  b.identity.name = "Второй старый";
  a.mode = b.mode = "campaign";
  const legacy = JSON.stringify({
    version: 1,
    revision: 4,
    activeId: b.id,
    characters: [a, b],
  });
  const backup = JSON.stringify({
    version: 1,
    revision: 3,
    activeId: a.id,
    characters: [a],
  });
  await page.goto("./");
  await page.evaluate(
    ({ key, backupKey, legacy, backup }) => {
      localStorage.setItem(key, legacy);
      localStorage.setItem(backupKey, backup);
    },
    { key: STORAGE_KEY, backupKey: BACKUP_KEY, legacy, backup },
  );
  await page.reload();
  const dialog = page.getByRole("dialog", {
    name: "Перенос старого сохранения",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Персонаж для загрузки")).toHaveValue(b.id);
  expect(await downloadJson(page, "Скачать исходные данные")).toBe(legacy);
  expect(await downloadJson(page, "Скачать старую резервную копию")).toBe(
    backup,
  );
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY),
  ).toBe(legacy);
  await expect(
    page.getByRole("button", {
      name: "Перенести старое сохранение",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Перенести старое сохранение",
      exact: true,
    })
    .click();
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Перенести выбранного", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Второй старый", exact: true }),
  ).toBeVisible();
  await waitForSaved(page);
  const document = await savedDocument(page);
  expect(document.version).toBe(2);
  expect(document.character?.id).toBe(b.id);
  expect(
    await page.evaluate(
      (keys) => keys.map((key) => localStorage.getItem(key)),
      [BACKUP_KEY, DAMAGED_KEY],
    ),
  ).toEqual([null, null]);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Второй старый", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Перенос старого сохранения" }),
  ).toHaveCount(0);
});

test("старая коллекция без активного ID требует явного выбора", async ({
  page,
}) => {
  const a = person(),
    b = person();
  a.identity.name = "Первый";
  b.identity.name = "Второй";
  a.mode = b.mode = "campaign";
  const legacy = JSON.stringify({
    version: 1,
    revision: 2,
    activeId: "missing",
    characters: [a, b],
  });
  await page.goto("./");
  await page.evaluate(
    ({ key, legacy }) => localStorage.setItem(key, legacy),
    { key: STORAGE_KEY, legacy },
  );
  await page.reload();
  const dialog = page.getByRole("dialog", {
    name: "Перенос старого сохранения",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Персонаж для загрузки")).toHaveValue("");
  await expect(
    dialog.getByRole("button", { name: "Перенести выбранного", exact: true }),
  ).toBeDisabled();
  await dialog.getByLabel("Персонаж для загрузки").selectOption(a.id);
  await dialog
    .getByRole("button", { name: "Перенести выбранного", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Первый", exact: true }),
  ).toBeVisible();
  await waitForSaved(page);
  expect((await savedDocument(page)).character?.id).toBe(a.id);
});

test("погибший лист остаётся до явной замены и не остаётся после неё", async ({
  page,
}) => {
  const dead = person();
  dead.mode = "campaign";
  dead.identity.name = "Погибший";
  dead.vitals.dead = true;
  await page.goto("./");
  await importCharacter(page, dead, "dead.json");
  await waitForSaved(page);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Погибший", exact: true }),
  ).toBeVisible();
  expect((await savedCharacter(page)).vitals.dead).toBe(true);
  await page.locator(".character-menu > summary").click();
  await page.getByRole("button", { name: "Пустой лист", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Начать пустой лист?",
    exact: true,
  });
  await expect(dialog).toContainText("Погибший");
  await dialog
    .getByRole("button", { name: "Создать пустой лист", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await waitForSaved(page);
  const document = await savedDocument(page);
  expect(document.character?.id).not.toBe(dead.id);
  expect(JSON.stringify(document)).not.toContain(dead.id);
  expect(
    await page.evaluate(
      (keys) => keys.map((key) => localStorage.getItem(key)),
      [BACKUP_KEY, DAMAGED_KEY],
    ),
  ).toEqual([null, null]);
});

test("M01: старое локальное сохранение с рисковыми данными переносится только после подтверждения", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const spell = (name: string) => catalogs.spells.find((x) => x.name === name)!;
  const wind = spell("Ветер");
  const control = spell("Управление мёртвыми");
  const animation = spell("Оживление мёртвых");
  const c = caster(12);
  c.identity.name = "Старое сохранение";
  const raw = c as unknown as { magic: Record<string, unknown> };
  raw.magic.effects = [
    {
      id: "anim-a",
      name: "Оживление мёртвых",
      formulaId: animation.id,
      active: true,
      notes: "",
      target: "А",
      status: "active",
    },
    {
      id: "anim-b",
      name: "Оживление мёртвых",
      formulaId: animation.id,
      active: true,
      notes: "",
      target: "Б",
      status: "active",
    },
    {
      id: "control",
      name: "Управление мёртвыми",
      formulaId: control.id,
      nextDueHour: 24,
      active: false,
      notes: "",
      target: "Отряд",
      status: "due",
      result: "Приказ охранять вход",
      maintenance: { cost: 2, intervalHours: 24, pending: true },
      undeadTargets: [
        { id: "t1", animationEffectId: "anim-a", nextDueHour: 24 },
        { id: "t2", animationEffectId: "anim-b", nextDueHour: 24 },
      ],
      targetCount: 2,
    },
  ];
  raw.magic.preparation = {
    formulaId: wind.id,
    baseCost: 6,
    actualCost: 12,
    ownCost: 12,
    rounds: 5,
    remaining: 3,
    target: "Паруса „Совы“",
    state: "preparing",
    kind: "formula",
  };
  const legacy = JSON.stringify({
    version: 1,
    revision: 4,
    activeId: c.id,
    characters: [c],
  });
  await page.goto("./");
  await page.evaluate(
    ({ key, legacy }) => localStorage.setItem(key, legacy),
    { key: STORAGE_KEY, legacy },
  );
  await page.reload();
  const dialog = page.getByRole("dialog", {
    name: "Перенос старого сохранения",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("В старом сохранении найдено 1 персонаж");
  expect(await downloadJson(page, "Скачать исходные данные")).toBe(legacy);
  // Cancelling leaves the original bytes untouched.
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY),
  ).toBe(legacy);
  await page
    .getByRole("button", {
      name: "Перенести старое сохранение",
      exact: true,
    })
    .click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Персонаж для загрузки")).toHaveValue(c.id);
  await dialog
    .getByRole("button", { name: "Перенести выбранного", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Старое сохранение", exact: true }),
  ).toBeVisible();
  await waitForSaved(page);
  const document = await savedDocument(page);
  expect(document.version).toBe(2);
  expect(document.character?.id).toBe(c.id);
  const effects = document.character!.magic.effects;
  expect(effects).toHaveLength(4);
  const controlEffect = effects.find((e) => e.name === "Управление мёртвыми")!;
  expect(controlEffect.active).toBe(true);
  expect(controlEffect.notes).toContain("Подчинённые мертвецы: А, Б (2).");
  expect(controlEffect.notes).toContain(
    "На 24-м часу ожидалась оплата за двоих.",
  );
  expect(controlEffect.notes).toContain("Приказ охранять вход");
  expect(
    effects.some((e) => e.notes.includes("Незаконченная подготовка: Ветер.")),
  ).toBe(true);
  expect(JSON.stringify(document)).not.toContain('"preparation"');
  // Repeated reloads neither duplicate notes nor rewrite the migrated record.
  const migrated = JSON.stringify(effects);
  await page.reload();
  await waitForSaved(page);
  const reloaded = await savedDocument(page);
  expect(reloaded.character?.magic.effects).toHaveLength(4);
  expect(JSON.stringify(reloaded.character?.magic.effects)).toBe(migrated);
  await expect(page.locator("[data-effect]")).toHaveCount(4);
  await expect(
    page.locator("[data-effect]").filter({ hasText: "Управление мёртвыми" }),
  ).toContainText("Приказ охранять вход");
  await expect(
    page
      .locator("[data-effect]")
      .filter({ hasText: "Незаконченная подготовка: Ветер." }),
  ).toContainText("Паруса „Совы“");
});
