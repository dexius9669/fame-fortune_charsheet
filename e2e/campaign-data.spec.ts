import {
  importCharacter,
  importRaw,
  savedDocument,
  savedCharacter,
  storedDocument,
  uploadJson,
  waitForSaved,
  waitForSavedCharacter,
} from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { person } from "../tests/helpers";
import { loadFixture } from "../tests/campaign-load-fixtures";
import { makeItem } from "../src/engine/equipment";
import { moneyValue } from "../src/engine/core";
import {
  BACKUP_KEY,
  DAMAGED_KEY,
  STORAGE_KEY,
  parseCharacterJson,
} from "../src/storage";

async function load(page: Page, c = person()) {
  c.mode = "campaign";
  await page.goto("./");
  await importCharacter(page, c, "campaign.json");
  await waitForSaved(page);
  return c;
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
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
          if (
            w.failWrites &&
            (k === key || k === key + ":damaged")
          )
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
  // Расход боеприпасов теперь ведётся числом в имуществе: кнопка «−» в строке запаса.
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page
    .locator('[data-catalog="arrows"]')
    .getByRole("button", { name: /Израсходовать/ })
    .evaluate((el) => {
      for (let i = 0; i < 7; i++) (el as HTMLButtonElement).click();
    });
  expect((await savedCharacter(page)).vitals.wounds).toBe(2);
  expect((await savedCharacter(page)).items[0].quantity).toBe(13);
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
        JSON.parse(localStorage.getItem(key)!).character.vitals.wounds,
      STORAGE_KEY,
    ),
  ).toBe(before.vitals.wounds);
  expect(
    parseCharacterJson(await downloadJson(page, "Скачать актуальный JSON"))
      .character.vitals.wounds,
  ).toBe(before.vitals.wounds + 2);
  // Ordinary navigation and notices never dismiss a failed save.
  await page.getByRole("button", { name: "Бросить 2к6", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Повторить сохранение" }),
  ).toBeVisible();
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
  // Replacing a value with one of the same length still fits the quota, so
  // this first change is saved; the growing change below is the failing one.
  await expect
    .poll(async () => (await storedDocument(page)).character?.vitals.wounds)
    .toBe(1);
  const savedBeforeOverflow = await storedDocument(page);
  // Текст заметок длиннее любой из оставшихся щелей в заполненном хранилище.
  const notes =
    "Переполнение. Запись, которая уже не помещается в заполненное хранилище: " +
    "длинный день пути, два обещания и долг перед проводниками, " +
    "которые придётся записать в заметки листа целиком.";
  await page.getByLabel("Заметки", { exact: true }).fill(notes);
  await expect(page.locator('[data-save-state="error"]')).toBeVisible();
  expect(await storedDocument(page)).toEqual(savedBeforeOverflow);
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    ),
  ).toBe(false);
  const pending = parseCharacterJson(
    await downloadJson(page, "Скачать актуальный JSON"),
  ).character;
  expect(pending.vitals.wounds).toBe(1);
  expect(pending.identity.notes).toBe(notes);
  // Текст заметок остаётся в актуальном JSON, а записи не переписываются.
  expect(pending.records).toEqual(savedBeforeOverflow.character!.records);
  await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith("fill-"))
      .forEach((k) => localStorage.removeItem(k)),
  );
  await page.getByRole("button", { name: "Повторить сохранение" }).click();
  await waitForSaved(page);
  expect((await savedCharacter(page)).identity.notes).toBe(notes);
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
    parseCharacterJson(await downloadJson(page, "Скачать актуальный JSON"))
      .character,
  ).toBeTruthy();
});

test("длинная история отображается порциями и целиком сохраняется в JSON", async ({
  page,
}) => {
  const c = loadFixture(1000, true);
  await load(page, c);
  expect((await savedCharacter(page)).magic.effects).toHaveLength(1000);
  await expect(page.locator("[data-effect]")).toHaveCount(0);
  // Старые записи не превращаются в тысячу карточек на листе.
  await expect(page.locator(".record-card")).toHaveCount(0);
  await expect(page.locator("[data-record]")).toHaveCount(0);
  await expect(page.locator("[data-ruling]")).toHaveCount(0);
  await page
    .getByText("Завершённые воздействия · 1000", { exact: true })
    .click();
  await expect(page.locator("[data-effect]")).toHaveCount(50);
  await page
    .getByRole("button", { name: "Показать ещё 50", exact: true })
    .click();
  await expect(page.locator("[data-effect]")).toHaveCount(100);
  await page.getByText("Другие записи · 1000", { exact: true }).click();
  await expect(page.locator(".record-card")).toHaveCount(100);
  await expect(page.locator("[data-record]")).toHaveCount(100);
  // Каждая следующая порция открывается той же кнопкой до самой последней.
  for (let shown = 200; shown <= 1000; shown += 100) {
    await page
      .getByRole("button", { name: "Показать ещё 100", exact: true })
      .click();
    await expect(page.locator(".record-card")).toHaveCount(shown);
  }
  await expect(
    page.getByRole("button", { name: "Показать ещё 100", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('[data-record="record-0"]')).toHaveCount(1);
  await expect(page.locator('[data-record="record-999"]')).toHaveCount(1);
  const history = await savedCharacter(page);
  expect(history.records).toHaveLength(1000);
  expect(history.records).toEqual(c.records);
  // Все раскрытые порции не создают горизонтальной прокрутки.
  const viewport = page.viewportSize();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await noOverflow(page);
  }
  await page.setViewportSize(viewport ?? { width: 1280, height: 900 });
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


test("повреждённая запись сохраняет байты, скачивается и очищается только явно", async ({
  page,
}) => {
  await load(page);
  const before = await savedDocument(page);
  const legacyBackup = JSON.stringify({
    version: 1,
    revision: 1,
    activeId: before.character!.id,
    characters: [before.character],
  });
  await page.evaluate(
    ({ key, backup, raw }) => {
      localStorage.setItem(backup, raw);
      localStorage.setItem(key, "{damaged");
    },
    { key: STORAGE_KEY, backup: BACKUP_KEY, raw: legacyBackup },
  );
  await page.reload();
  expect(await downloadJson(page, "Скачать исходную запись")).toBe(
    "{damaged",
  );
  expect(await downloadJson(page, "Скачать старую резервную копию")).toBe(
    legacyBackup,
  );
  expect(
    await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY),
  ).toBe("{damaged");
  await page.getByRole("button", { name: "Пустой лист", exact: true }).click();
  await expect(page.locator('[data-save-state="error"]')).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY),
  ).toBe("{damaged");
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Очистить повреждённую запись", exact: true })
    .click();
  await waitForSaved(page);
  expect(
    await page.evaluate(
      (key) => localStorage.getItem(key + ":damaged"),
      STORAGE_KEY,
    ),
  ).toBe("{damaged");
  expect(
    await page.evaluate(
      (key) => localStorage.getItem(key + ":backup"),
      STORAGE_KEY,
    ),
  ).toBeNull();
  const recovered = await savedDocument(page);
  expect(recovered.version).toBe(2);
  expect(recovered.character?.mode).toBe("campaign");
});

test("ошибка очистки сохраняет лист, а чистая вкладка следует новой записи", async ({
  page,
  context,
}) => {
  await load(page);
  const before = await savedDocument(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await waitForSaved(other);
  await failWrites(other);
  await other.locator(".character-menu > summary").click();
  await other.getByRole("button", { name: "Очистить лист", exact: true }).click();
  const dialog = other.getByRole("dialog", {
    name: "Очистить текущий лист?",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Очистить лист", exact: true })
    .click();
  await expect(other.locator('[data-save-state="error"]')).toBeVisible();
  expect(await savedDocument(page)).toEqual(before);
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await waitForSaved(page);
  await other.reload();
  expect((await savedCharacter(other)).vitals.wounds).toBe(1);
});

test("импорт заменяет лист после подтверждения; отмена и отклонённый файл ничего не меняют", async ({
  page,
}) => {
  await load(page);
  const original = await savedCharacter(page);
  const older = structuredClone(original);
  older.identity.name = "Старая версия";
  older.updatedAt = "2020-01-02T10:00:00Z";
  await importCharacter(page, older, "campaign.json", { replace: false });
  const dialog = page.getByRole("dialog", {
    name: "Заменить текущий лист?",
    exact: true,
  });
  await expect(dialog).toContainText("2020");
  expect(
    parseCharacterJson(
      await downloadJson(page, "Скачать JSON текущего листа"),
    ).character,
  ).toEqual(original);
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  expect((await savedDocument(page)).character).toEqual(original);
  await uploadJson(page, "{broken", "broken.json");
  await expect(page.getByRole("alert").last()).toContainText(
    "повреждённый JSON",
  );
  expect((await savedDocument(page)).character).toEqual(original);
  await importCharacter(page, older, "campaign.json");
  await waitForSaved(page);
  expect((await savedDocument(page)).character).toEqual(older);
  expect((await savedDocument(page)).character?.id).toBe(original.id);
  await page.reload();
  expect(await savedCharacter(page)).toEqual(older);
  const other = person();
  other.mode = "campaign";
  other.identity.name = "Другой";
  await importCharacter(page, other, "campaign.json");
  await waitForSaved(page);
  expect((await savedDocument(page)).character?.id).toBe(other.id);
});

test("резервная копия извлекает одного выбранного персонажа и не загружается целиком", async ({
  page,
}) => {
  await load(page);
  const before = await savedDocument(page);
  const a = person(),
    b = person();
  a.identity.name = "А";
  b.identity.name = "Б";
  const broken = JSON.stringify({
    format: "psiu-backup",
    schemaVersion: 3,
    characters: [a, { schemaVersion: 3, id: "broken" }],
    activeId: a.id,
  });
  await uploadJson(page, broken, "backup.json");
  await expect(page.getByRole("alert").last()).toContainText(
    "Повреждённая запись",
  );
  expect(await savedDocument(page)).toEqual(before);
  const empty = JSON.stringify({
    format: "psiu-backup",
    schemaVersion: 3,
    characters: [],
    activeId: "",
  });
  await uploadJson(page, empty, "backup.json");
  await expect(page.getByRole("alert").last()).toContainText("не содержит");
  expect(await savedDocument(page)).toEqual(before);
  const backup = JSON.stringify({
    format: "psiu-backup",
    schemaVersion: 3,
    characters: [a, b],
    activeId: "missing",
  });
  await uploadJson(page, backup, "backup.json");
  const choose = page.getByRole("dialog", {
    name: "Выбор персонажа из резервной копии",
    exact: true,
  });
  await expect(choose).toBeVisible();
  await expect(choose.getByLabel("Персонаж для загрузки")).toHaveValue("");
  await expect(
    choose.getByRole("button", { name: "Выбрать персонажа", exact: true }),
  ).toBeDisabled();
  await expect(choose).toContainText(
    "Активный персонаж старой копии не найден",
  );
  expect(await downloadJson(page, "Скачать исходные данные")).toBe(backup);
  await choose.getByLabel("Персонаж для загрузки").selectOption(b.id);
  await choose
    .getByRole("button", { name: "Выбрать персонажа", exact: true })
    .click();
  const replace = page.getByRole("dialog", {
    name: "Заменить текущий лист?",
    exact: true,
  });
  await expect(replace).toBeVisible();
  await replace
    .getByRole("button", { name: "Заменить лист", exact: true })
    .click();
  await waitForSaved(page);
  expect((await savedDocument(page)).character?.id).toBe(b.id);
  expect((await savedDocument(page)).character?.identity.name).toBe("Б");
});

test("ошибка записи при замене оставляет прежний лист; повтор замены сохраняет новый", async ({
  page,
}) => {
  await load(page);
  const before = await savedDocument(page);
  const extra = person();
  extra.mode = "campaign";
  extra.identity.name = "Новый";
  await failWrites(page);
  await importCharacter(page, extra, "campaign.json", { replace: false });
  const dialog = page.getByRole("dialog", {
    name: "Заменить текущий лист?",
    exact: true,
  });
  await dialog
    .getByRole("button", { name: "Заменить лист", exact: true })
    .click();
  await expect(page.locator('[data-save-state="error"]')).toBeVisible();
  expect((await storedDocument(page)).character).toEqual(before.character);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: before.character!.identity.name,
      exact: true,
    }),
  ).toBeVisible();
  await failWrites(page, false);
  await importCharacter(page, extra, "campaign.json");
  await waitForSaved(page);
  expect((await savedDocument(page)).character).toEqual(extra);
});

test("две вкладки: грязная экспортирует работу и явно загружает актуальную; чистая обновляется безопасно", async ({
  page,
  context,
}) => {
  await load(page);
  const other = await context.newPage();
  await other.goto("./");
  await waitForSaved(other);
  await failWrites(other);
  await other.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await expect(other.locator('[data-save-state="error"]')).toBeVisible();
  const wound = page.getByRole("button", { name: "Ранение +1", exact: true });
  await wound.click();
  await wound.click();
  await waitForSaved(page);
  await expect(other.locator('[data-save-state="conflict"]')).toBeVisible();
  const work = parseCharacterJson(
    await downloadJson(other, "Скачать актуальный JSON"),
  ).character;
  expect(work.vitals.wounds).toBe(1);
  expect((await savedCharacter(page)).vitals.wounds).toBe(2);
  other.once("dialog", (d) => d.accept());
  await other
    .getByRole("button", { name: "Загрузить актуальное сохранение" })
    .click();
  await waitForSaved(other);
  expect((await savedCharacter(other)).vitals.wounds).toBe(2);
});

test("одновременные записи двух вкладок под Web Locks не теряют проигравшую работу", async ({
  page,
  context,
}) => {
  await load(page);
  const other = await context.newPage();
  await other.goto("./");
  await waitForSaved(other);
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
    .getByRole("button", { name: "Ранение +1", exact: true })
    .evaluate((el) => {
      const button = el as HTMLButtonElement;
      button.click();
      button.click();
    });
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
    (key) => JSON.parse(localStorage.getItem(key)!).character,
    STORAGE_KEY,
  );
  expect([1, 2]).toContain(disk.vitals.wounds);
  const loser = (await page.locator('[data-save-state="conflict"]').count())
    ? page
    : other;
  expect(
    parseCharacterJson(await downloadJson(loser, "Скачать актуальный JSON"))
      .character,
  ).toBeTruthy();
});

test("очистка листа после подтверждения и перезагрузки не возвращает прежнего персонажа", async ({
  page,
}) => {
  const a = await load(page);
  const menu = page.locator(".character-menu > summary");
  await menu.click();
  await page.getByRole("button", { name: "Очистить лист", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Очистить текущий лист?",
    exact: true,
  });
  await expect(dialog).toContainText(a.identity.name);
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  expect((await savedDocument(page)).character?.id).toBe(a.id);
  await menu.click();
  await page.getByRole("button", { name: "Очистить лист", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Очистить лист", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Создать персонажа", exact: true }),
  ).toBeVisible();
  await waitForSaved(page);
  const cleared = await savedDocument(page);
  expect(cleared.version).toBe(2);
  expect(cleared.character).toBeNull();
  expect(cleared.revision).toBeGreaterThan(0);
  expect(
    await page.evaluate(
      (keys) => keys.map((k) => localStorage.getItem(k)),
      [BACKUP_KEY, DAMAGED_KEY],
    ),
  ).toEqual([null, null]);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Создать персонажа", exact: true }),
  ).toBeVisible();
  expect((await savedDocument(page)).character).toBeNull();
});

test("контрольные сохранения схем 2/3 переживают замену, перезагрузку и перенос в чистое хранилище", async ({
  page,
  browser,
}) => {
  for (const name of ["erzhan-v2.json", "albert-v3.json", "maguss-v3.json"]) {
    const source = readFileSync(`tests/fixtures/${name}`, "utf8"),
      expected = parseCharacterJson(source).character;
    await page.goto("./");
    await importRaw(page, source, "campaign.json");
    await waitForSavedCharacter(page, expected.id);
    const before = await savedCharacter(page);
    expect(before).toEqual(expected);
    await page.reload();
    expect(await savedCharacter(page)).toEqual(before);
    const clean = await browser.newContext();
    const target = await clean.newPage();
    await target.goto(page.url());
    await importCharacter(target, before, "campaign.json");
    await waitForSavedCharacter(target, before.id);
    expect(await savedCharacter(target)).toEqual(before);
    await clean.close();
  }
});
