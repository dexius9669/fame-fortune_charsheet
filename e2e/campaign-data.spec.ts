import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { person } from "../tests/helpers";
import { loadFixture } from "../tests/campaign-load-fixtures";
import { caster, charm } from "../tests/viii-1-helpers";
import { formula } from "../tests/helpers";
import { startCast, activateTalisman } from "../src/engine/magic";
import { makeItem } from "../src/engine/equipment";
import { moneyValue } from "../src/engine/core";
import {
  BACKUP_KEY,
  STORAGE_KEY,
  emptyRepository,
  exportBackup,
  exportCharacter,
  importJson,
} from "../src/storage";

export async function upload(page: Page, content: string) {
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name: "campaign.json",
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });
}
export async function settled(page: Page) {
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
}
export async function savedRepository(page: Page) {
  await settled(page);
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    STORAGE_KEY,
  ) as Promise<ReturnType<typeof emptyRepository>>;
}
export async function savedCharacter(page: Page) {
  const r = await savedRepository(page);
  return r.characters.find((c) => c.id === r.activeId)!;
}
async function load(page: Page, c = person()) {
  c.mode = "campaign";
  await page.goto("./");
  await upload(page, exportCharacter(c));
  await settled(page);
  return c;
}
async function failWrites(page: Page, fail = true) {
  await page.evaluate(
    ({ key, fail }) => {
      const w = window as unknown as {
        originalSet?: typeof Storage.prototype.setItem;
        failWrites?: boolean;
      };
      w.failWrites = fail;
      if (!w.originalSet) {
        w.originalSet = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (w.failWrites && (k === key || k === key + ":backup"))
            throw new DOMException("QuotaExceededError", "QuotaExceededError");
          w.originalSet!.call(this, k, v);
        };
      }
    },
    { key: STORAGE_KEY, fail },
  );
}
async function downloadJson(page: Page, name: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name, exact: true }).click();
  const file = await event;
  return readFileSync((await file.path())!, "utf8");
}

test("быстрые команды: ранения, стрелы, покупки и редактор имущества не теряют соседние изменения", async ({
  page,
}) => {
  const c = person();
  c.money.gold = 1;
  c.items.push(makeItem("arrows"));
  await load(page, c);
  await page
    .getByRole("button", { name: "Ранение +1", exact: true })
    .evaluate((el) => {
      for (let i = 0; i < 2; i++) (el as HTMLButtonElement).click();
    });
  await page
    .getByRole("button", { name: "Израсходовать: стрела", exact: true })
    .evaluate((el) => {
      for (let i = 0; i < 7; i++) (el as HTMLButtonElement).click();
    });
  expect((await savedCharacter(page)).vitals.wounds).toBe(2);
  expect((await savedCharacter(page)).items[0].quantity).toBe(13);
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page
    .getByText("Магазин · приобрести снаряжение", { exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill("Кинжал");
  await page
    .getByRole("button", { name: "Купить Кинжал", exact: true })
    .evaluate((el) => {
      for (let i = 0; i < 5; i++) (el as HTMLButtonElement).click();
    });
  const purchased = await savedCharacter(page);
  expect(
    purchased.items
      .filter((x) => x.catalogId === "dagger")
      .reduce((n, x) => n + x.quantity, 0),
  ).toBe(5);
  expect(moneyValue(purchased.money)).toBe(moneyValue(c.money) - 1000);
  await page.locator('[data-stock="dagger"] > details > summary').click();
  const row = page.locator('[data-catalog="dagger"]').first();
  await row
    .getByRole("button", { name: "Подробнее: Кинжал", exact: true })
    .click();
  await row
    .getByLabel("Название предмета", { exact: true })
    .fill("Кинжал после стоянки");
  const after = await savedCharacter(page);
  expect(after.items[0].quantity).toBe(13);
  expect(after.vitals.wounds).toBe(2);
  expect(after.items.some((x) => x.name === "Кинжал после стоянки")).toBe(true);
  await page.reload();
  expect(await savedCharacter(page)).toEqual(after);
});
test("ошибка записи сохраняет работу, повторяет последнюю версию и экспортирует фактические данные", async ({
  page,
}) => {
  await load(page);
  const before = await savedCharacter(page);
  await failWrites(page);
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await expect(page.locator('[data-save-state="error"]')).toBeVisible();
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  expect(
    await page.evaluate(
      (key) =>
        JSON.parse(localStorage.getItem(key)!).characters[0].vitals.wounds,
      STORAGE_KEY,
    ),
  ).toBe(before.vitals.wounds);
  expect(
    importJson(await downloadJson(page, "Скачать актуальный JSON"))
      .characters[0].vitals.wounds,
  ).toBe(before.vitals.wounds + 2);
  // Ordinary navigation and notices never dismiss a failed save.
  await page.getByRole("button", { name: "Бросить 2к6", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Повторить сохранение" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Справочник", exact: true }).click();
  await page.getByLabel("Закрыть диалог").click();
  await failWrites(page, false);
  await page.getByRole("button", { name: "Повторить сохранение" }).click();
  expect((await savedCharacter(page)).vitals.wounds).toBe(
    before.vitals.wounds + 2,
  );
  await page.reload();
  expect((await savedCharacter(page)).vitals.wounds).toBe(
    before.vitals.wounds + 2,
  );
});

test("реальное переполнение localStorage и предупреждение о несохранённой работе", async ({
  page,
}) => {
  await load(page);
  const before = await savedRepository(page);
  await page.evaluate(() => {
    let i = 0;
    for (const size of [100_000, 10_000, 1000, 100, 1]) {
      try {
        for (;;) localStorage.setItem(`fill-${i++}`, "x".repeat(size));
      } catch {
        /* intentional quota */
      }
    }
  });
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await expect(page.locator('[data-save-state="error"]')).toBeVisible();
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!),
      STORAGE_KEY,
    ),
  ).toEqual(before);
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    ),
  ).toBe(false);
  expect(
    importJson(await downloadJson(page, "Скачать актуальный JSON"))
      .characters[0].vitals.wounds,
  ).toBe(1);
  await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith("fill-"))
      .forEach((k) => localStorage.removeItem(k)),
  );
  await page.getByRole("button", { name: "Повторить сохранение" }).click();
  await settled(page);
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    ),
  ).toBe(true);
});

test("недоступное хранилище при запуске не обрушает приложение", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("Access denied", "SecurityError");
      },
    });
  });
  await page.goto("./");
  await expect(
    page.getByRole("button", { name: "Создать персонажа", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Пустой лист", exact: true }).click();
  await expect(page.locator('[data-save-state="error"]')).toBeVisible();
  expect(
    importJson(await downloadJson(page, "Скачать актуальный JSON")).characters,
  ).toHaveLength(1);
});

test("длинная история отображается порциями и целиком сохраняется в JSON", async ({
  page,
}) => {
  const c = loadFixture(1, 1000, true).characters[0];
  await load(page, c);
  expect((await savedCharacter(page)).magic.effects).toHaveLength(1000);
  await expect(page.locator("[data-effect]")).toHaveCount(0);
  await page
    .getByText("Окончившиеся воздействия · 1000", { exact: true })
    .click();
  await expect(page.locator("[data-effect]")).toHaveCount(50);
  await page
    .getByRole("button", { name: "Показать ещё 50 воздействий", exact: true })
    .click();
  await expect(page.locator("[data-effect]")).toHaveCount(100);
  await page.getByRole("button", { name: "Журнал", exact: true }).click();
  await page.getByRole("button", { name: /^Журнал приключений/ }).click();
  await expect(page.locator(".record-card")).toHaveCount(100);
  await page
    .getByRole("button", { name: "Показать ещё 100 записей", exact: true })
    .click();
  await expect(page.locator(".record-card")).toHaveCount(200);
  expect((await savedCharacter(page)).records).toHaveLength(1000);
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page.locator('[data-stock="dagger"] > details > summary').click();
  await expect(page.locator("[data-item]")).toHaveCount(100);
  await page
    .getByRole("button", { name: "Показать ещё 100 предметов", exact: true })
    .click();
  await expect(page.locator("[data-item]")).toHaveCount(200);
  expect((await savedCharacter(page)).items).toHaveLength(1000);
  await page.reload();
  expect(await savedCharacter(page)).toEqual(c);
});

test("справочник загружается по запросу; ошибка его загрузки не мешает сохранению", async ({
  page,
}) => {
  let requests = 0;
  await page.route("**/src/data/sections.json*", (route) => {
    requests++;
    return route.abort();
  });
  await load(page);
  expect(requests).toBe(0);
  await page.getByRole("button", { name: "Справочник", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Не удалось загрузить справочник",
  );
  expect(requests).toBeGreaterThan(0);
  await page.getByLabel("Закрыть диалог").click();
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  expect((await savedCharacter(page)).vitals.wounds).toBe(1);
});

test("повреждённая локальная запись восстанавливается с сохранением исходного содержимого", async ({
  page,
}) => {
  await load(page);
  const before = await savedRepository(page);
  await page.evaluate(
    ({ key, backup, before }) => {
      localStorage.setItem(backup, JSON.stringify(before));
      localStorage.setItem(key, "{damaged");
    },
    { key: STORAGE_KEY, backup: BACKUP_KEY, before },
  );
  await page.reload();
  expect(await downloadJson(page, "Скачать исходную запись")).toBe("{damaged");
  await page
    .getByRole("button", { name: "Восстановить предыдущую копию", exact: true })
    .click();
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Восстановить всю копию", exact: true })
    .click();
  expect((await savedRepository(page)).characters).toEqual(before.characters);
  expect(
    await page.evaluate(
      (key) => localStorage.getItem(key + ":damaged"),
      STORAGE_KEY,
    ),
  ).toBe("{damaged");
  const recovered = await savedRepository(page);
  await page.evaluate(
    ({ key, value }) => localStorage.setItem(key, JSON.stringify(value)),
    {
      key: STORAGE_KEY,
      value: {
        ...recovered,
        characters: [{ schemaVersion: 3, id: "broken-character" }],
      },
    },
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Восстановить предыдущую копию", exact: true })
    .click();
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Восстановить всю копию", exact: true })
    .click();
  const restored = await savedRepository(page);
  expect(restored.characters).toEqual(before.characters);
  expect(restored.revision).toBe(recovered.revision + 1);
});

test("ошибка удаления и удаление в конфликтующей вкладке сохраняют исходную запись", async ({
  page,
  context,
}) => {
  const c = await load(page),
    before = await savedRepository(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await settled(other);
  await failWrites(other);
  await other.getByRole("button", { name: /^Персонажи/ }).click();
  other.once("dialog", (d) => d.accept());
  await other
    .getByRole("button", { name: `Удалить ${c.identity.name}`, exact: true })
    .click();
  await other.getByLabel("Закрыть диалог").click();
  await expect(other.locator('[data-save-state="error"]')).toBeVisible();
  expect(await savedRepository(page)).toEqual(before);
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await settled(page);
  await expect(other.locator('[data-save-state="conflict"]')).toBeVisible();
  expect((await savedCharacter(page)).vitals.wounds).toBe(1);
  expect(
    importJson(await downloadJson(other, "Скачать актуальный JSON")).characters,
  ).toHaveLength(0);
});

test("повторный импорт: замена, отдельная копия, пропуск, старая дата и защищённое восстановление", async ({
  page,
}) => {
  const c = await load(page);
  const original = await savedCharacter(page);
  const older = structuredClone(original);
  older.identity.name = "Старая версия";
  older.updatedAt = "2020-01-02T10:00:00Z";
  await upload(page, exportCharacter(older));
  await expect(page.getByRole("dialog")).toContainText("2020");
  await expect(
    page.getByRole("button", { name: "Импортировать выбранных" }),
  ).toBeDisabled();
  await page
    .getByRole("combobox", { name: "Действие для Старая версия" })
    .selectOption("skip");
  await page.getByRole("button", { name: "Импортировать выбранных" }).click();
  expect((await savedRepository(page)).characters).toEqual([original]);
  await upload(page, exportCharacter(older));
  await page
    .getByRole("combobox", { name: "Действие для Старая версия" })
    .selectOption("replace");
  await page.getByRole("button", { name: "Импортировать выбранных" }).click();
  expect((await savedRepository(page)).characters).toEqual([older]);
  const point = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    BACKUP_KEY,
  );
  expect(point.characters).toEqual([original]);
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await settled(page);
  await page.reload();
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).characters,
      BACKUP_KEY,
    ),
  ).toEqual([original]);
  await upload(page, exportCharacter(c));
  await page
    .getByRole("combobox", { name: `Действие для ${c.identity.name}` })
    .selectOption("copy");
  await page.getByRole("button", { name: "Импортировать выбранных" }).click();
  const repo = await savedRepository(page);
  expect(repo.characters).toHaveLength(2);
  expect(new Set(repo.characters.map((c) => c.id)).size).toBe(2);
});

test("вся резервная копия сохраняет активного Персонажа; повреждённая копия не импортируется частично", async ({
  page,
}) => {
  await load(page);
  const before = await savedRepository(page);
  const a = person(),
    b = person();
  b.identity.name = "Активный из копии";
  const backup = { ...emptyRepository(), characters: [a, b], activeId: b.id };
  const broken = JSON.parse(exportBackup(backup));
  broken.characters[1].items = [{ id: "broken" }];
  await upload(page, JSON.stringify(broken));
  expect(await savedRepository(page)).toEqual(before);
  await upload(page, exportBackup(backup));
  await expect(
    page.getByRole("button", { name: "Скачать текущий набор перед заменой" }),
  ).toBeVisible();
  expect(
    importJson(await downloadJson(page, "Скачать текущий набор перед заменой"))
      .characters,
  ).toEqual(before.characters);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Восстановить всю копию" }).click();
  const after = await savedRepository(page);
  expect(after.characters).toEqual([a, b]);
  expect(after.activeId).toBe(b.id);
  await page.reload();
  expect((await savedRepository(page)).activeId).toBe(b.id);
});

test("ошибка записи после импорта и восстановления не объявляется сохранением", async ({
  page,
}) => {
  await load(page);
  const before = await savedRepository(page);
  const extra = person();
  extra.mode = "campaign";
  await failWrites(page);
  await upload(page, exportCharacter(extra));
  await expect(page.locator('[data-save-state="error"]')).toBeVisible();
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!),
      STORAGE_KEY,
    ),
  ).toEqual(before);
  expect(
    importJson(await downloadJson(page, "Скачать актуальный JSON")).characters,
  ).toHaveLength(2);
  await failWrites(page, false);
  await page.getByRole("button", { name: "Повторить сохранение" }).click();
  expect((await savedRepository(page)).characters).toHaveLength(2);
  await failWrites(page);
  await upload(
    page,
    exportBackup({
      ...emptyRepository(),
      characters: [extra],
      activeId: extra.id,
    }),
  );
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Восстановить всю копию" }).click();
  await expect(page.locator('[data-save-state="error"]')).toBeVisible();
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).characters.length,
      STORAGE_KEY,
    ),
  ).toBe(2);
});

test("две вкладки: грязная экспортирует работу и явно загружает актуальную; чистая обновляется безопасно", async ({
  page,
  context,
}) => {
  await load(page);
  const other = await context.newPage();
  await other.goto("./");
  await settled(other);
  await failWrites(other);
  await other.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await expect(other.locator('[data-save-state="error"]')).toBeVisible();
  await page
    .getByRole("button", { name: "Начать схватку", exact: true })
    .click();
  await settled(page);
  await expect(other.locator('[data-save-state="conflict"]')).toBeVisible();
  const work = importJson(await downloadJson(other, "Скачать актуальный JSON"))
    .characters[0];
  expect(work.vitals.wounds).toBe(1);
  expect((await savedCharacter(page)).vitals.wounds).toBe(0);
  other.once("dialog", (d) => d.accept());
  await other
    .getByRole("button", { name: "Загрузить актуальное сохранение" })
    .click();
  expect((await savedCharacter(other)).combat.inEncounter).toBe(true);
  await page
    .getByRole("button", { name: "Завершить схватку", exact: true })
    .click();
  await settled(page);
  await expect(
    other.getByRole("button", { name: "Начать схватку", exact: true }),
  ).toBeVisible();
});

test("одновременные записи двух вкладок под Web Locks не теряют проигравшую работу", async ({
  page,
  context,
}) => {
  await load(page);
  const other = await context.newPage();
  await other.goto("./");
  await settled(other);
  // Hold the origin's shared lock so both tabs prepare against the same baseline.
  await page.evaluate((key) => {
    const w = window as unknown as { releaseLock: () => void };
    void navigator.locks.request(
      key,
      () =>
        new Promise<void>((resolve) => {
          w.releaseLock = resolve;
        }),
    );
  }, STORAGE_KEY);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          typeof (window as unknown as { releaseLock: unknown }).releaseLock,
      ),
    )
    .toBe("function");
  await page
    .getByRole("button", { name: "Ранение +1", exact: true })
    .evaluate((el) => (el as HTMLButtonElement).click());
  await other
    .getByRole("button", { name: "Начать схватку", exact: true })
    .evaluate((el) => (el as HTMLButtonElement).click());
  await page.evaluate(() =>
    (window as unknown as { releaseLock: () => void }).releaseLock(),
  );
  await expect
    .poll(async () =>
      [
        await page.locator("[data-save-state]").getAttribute("data-save-state"),
        await other
          .locator("[data-save-state]")
          .getAttribute("data-save-state"),
      ].sort(),
    )
    .toEqual(["conflict", "saved"]);
  const disk = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).characters[0],
    STORAGE_KEY,
  );
  expect(disk.vitals.wounds === 1 || disk.combat.inEncounter === true).toBe(
    true,
  );
  const loser = (await page.locator('[data-save-state="conflict"]').count())
    ? page
    : other;
  expect(
    importJson(await downloadJson(loser, "Скачать актуальный JSON")).characters,
  ).toHaveLength(1);
});

test("удаление активного, неактивного и последнего Персонажа с восстановлением", async ({
  page,
}) => {
  const a = await load(page),
    b = person();
  b.mode = "campaign";
  b.identity.name = "Другой";
  await upload(page, exportCharacter(b));
  await settled(page);
  const active = b.id;
  await page.getByRole("button", { name: /^Персонажи/ }).click();
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: `Удалить ${a.identity.name}`, exact: true })
    .click();
  expect((await savedRepository(page)).activeId).toBe(active);
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Удалить Другой", exact: true })
    .click();
  expect((await savedRepository(page)).characters).toHaveLength(0);
  await page
    .getByText("Резервная копия и восстановление", { exact: true })
    .click();
  await page
    .getByRole("button", { name: "Восстановить предыдущую копию" })
    .click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Восстановить всю копию" }).click();
  expect((await savedRepository(page)).characters.map((c) => c.id)).toEqual([
    b.id,
  ]);
});

test("подготовка прерывается Параличом через интерфейс и после импорта", async ({
  page,
}) => {
  const c = caster();
  const f = formula("Подчинение разума");
  c.magic.known.push(f.id);
  startCast(c, f.id, f.modes[0].cost);
  await load(page, c);
  await page
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await page
    .getByLabel("Добавляемое состояние", { exact: true })
    .selectOption("paralyzed");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await page.getByLabel("Закрыть диалог").click();
  await page.getByRole("button", { name: "Магия", exact: true }).click();
  const saved = await savedCharacter(page);
  expect(saved.magic.preparation!.status).toContain("Прервано");
  expect(saved.magic.strain).toBe(c.magic.strain);
  expect(saved.magic.effects).toHaveLength(0);
  await expect(
    page.getByText(/Прервано: состояние препятствует/),
  ).toBeVisible();
  await page.reload();
  expect((await savedCharacter(page)).magic.preparation!.status).toContain(
    "Прервано",
  );
  const owner = person();
  owner.mode = "campaign";
  owner.combat.inEncounter = false;
  const item = charm("Алмаз");
  owner.items.push(item);
  activateTalisman(owner, item.id, "protection");
  await load(page, owner);
  await expect(
    page.getByRole("button", {
      name: "Завершить раунд подготовки",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await page
    .getByLabel("Добавляемое состояние", { exact: true })
    .selectOption("paralyzed");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await page.getByLabel("Закрыть диалог").click();
  await expect(
    page.getByText(/Прервано: состояние препятствует подготовке магии/),
  ).toBeVisible();
  expect((await savedCharacter(page)).magic.effects).toHaveLength(0);
  await page
    .getByRole("button", { name: "Завершить состояние: Паралич", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Завершить раунд подготовки",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByText(/Прервано: состояние препятствует подготовке магии/),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Включить светлую тему", exact: true })
    .click();
  await expect(
    page.getByText(/Прервано: состояние препятствует подготовке магии/),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("контрольные сохранения схем 2/3 переживают замену, перезагрузку и перенос в чистое хранилище", async ({
  page,
  browser,
}) => {
  for (const name of ["erzhan-v2.json", "albert-v3.json", "maguss-v3.json"]) {
    const source = readFileSync(`tests/fixtures/${name}`, "utf8"),
      expected = importJson(source).characters[0];
    await page.goto("./");
    await upload(page, source);
    await settled(page);
    const before = await savedCharacter(page);
    expect(before).toEqual(expected);
    await page.reload();
    expect(await savedCharacter(page)).toEqual(before);
    const clean = await browser.newContext();
    const target = await clean.newPage();
    await target.goto(page.url());
    await upload(target, exportCharacter(before));
    expect(await savedCharacter(target)).toEqual(before);
    await clean.close();
  }
});
