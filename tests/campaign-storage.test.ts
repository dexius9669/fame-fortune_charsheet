import { describe, expect, it } from "vitest";
import { LocalSession } from "../src/storage/session";
import {
  BACKUP_KEY,
  DAMAGED_KEY,
  STORAGE_KEY,
  exportCharacter,
  importJson,
  loadLocalSave,
  parseCharacterJson,
  saveLocalSave,
} from "../src/storage";
import { person } from "./helpers";
import { makeItem } from "../src/engine/equipment";
import { makeRecord, type Character } from "../src/model/character";

function memory() {
  const data = new Map<string, string>();
  let fault = "";
  return {
    data,
    fail: (key: string) => {
      fault = key;
    },
    getItem: (key: string) => {
      if (fault === "read") throw new Error("SecurityError");
      return data.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (fault === key) throw new Error("QuotaExceededError");
      data.set(key, value);
    },
    removeItem: (key: string) => {
      if (fault === key) throw new Error("QuotaExceededError");
      data.delete(key);
    },
  };
}
const immediate = async (fn: () => void) => {
  fn();
};
const turn = () => new Promise((resolve) => setTimeout(resolve, 0));
function saved(store: ReturnType<typeof memory>) {
  const loaded = loadLocalSave(store);
  if (loaded.kind !== "saved") throw new Error("Ожидалось новое сохранение");
  return loaded.save;
}
const aged = (c: Character, age: number): Character => ({ ...c, age });

describe("один лист: память, запись и восстановление", () => {
  it("семантически повреждённый JSON с положительной revision требует явного восстановления", async () => {
    const store = memory(),
      original = person();
    const damaged = JSON.stringify({
      version: 1,
      revision: 77,
      activeId: "bad",
      characters: [{ schemaVersion: 3, id: "bad" }],
    });
    store.setItem(STORAGE_KEY, damaged);
    store.setItem(BACKUP_KEY, JSON.stringify(original));
    const session = new LocalSession(store, immediate);
    expect(session.getSnapshot().state).toBe("error");
    expect(session.getSnapshot().recoveryRaw).toBe(damaged);
    expect(await session.replaceCharacter(original)).toBe(true);
    await turn();
    expect(store.getItem(STORAGE_KEY)).toBe(damaged);
    expect(session.getSnapshot().state).toBe("error");
    expect(
      parseCharacterJson(
        exportCharacter(session.getSnapshot().character!),
      ).character.age,
    ).toBe(original.age);
    expect(await session.cleanDamaged()).toBe(true);
    expect(session.getSnapshot().state).toBe("saved");
    expect(saved(store).revision).toBe(78);
    expect(saved(store).character).toEqual(original);
    expect(store.getItem(DAMAGED_KEY)).toBe(damaged);
    expect(store.getItem(BACKUP_KEY)).toBeNull();
  });

  it("отказ основной записи сохраняет работу, а повтор пишет последнюю версию", async () => {
    const store = memory(),
      original = person();
    saveLocalSave(original, 0, store);
    const baseline = store.data.get(STORAGE_KEY);
    const session = new LocalSession(store, immediate);
    store.fail(STORAGE_KEY);
    session.edit((c) => aged(c, 30));
    await turn();
    expect(session.getSnapshot().state).toBe("error");
    expect(session.getSnapshot().dirty).toBe(true);
    session.edit((c) => aged(c, 31));
    expect(session.getSnapshot().state).toBe("error");
    expect(store.data.get(STORAGE_KEY)).toBe(baseline);
    expect(
      parseCharacterJson(
        exportCharacter(session.getSnapshot().character!),
      ).character.age,
    ).toBe(31);
    store.fail("");
    await session.retry();
    expect(session.getSnapshot().state).toBe("saved");
    expect(saved(store).character?.age).toBe(31);
  });

  it("недоступное хранилище при запуске не обрушает приложение и позволяет повторить запись", async () => {
    const store = memory(),
      original = person();
    store.fail("read");
    const session = new LocalSession(store, immediate);
    expect(session.getSnapshot().state).toBe("error");
    expect(await session.replaceCharacter(original)).toBe(true);
    expect(session.getSnapshot().character?.id).toBe(original.id);
    await turn();
    expect(session.getSnapshot().state).toBe("error");
    expect(session.getSnapshot().dirty).toBe(true);
    store.fail("");
    await session.retry();
    expect(session.getSnapshot().state).toBe("saved");
    expect(saved(store).character).toEqual(original);
  });

  it("несколько изменений до получения блокировки сохраняются вместе, без устаревшего снимка", async () => {
    const store = memory();
    let release: (() => void) | undefined;
    const session = new LocalSession(
      store,
      (fn) =>
        new Promise<void>((resolve) => {
          release = () => {
            fn();
            resolve();
          };
        }),
    );
    const original = person();
    await session.replaceCharacter(original);
    await turn();
    release!();
    session.edit((c) => ({ ...c, revision: 0 }));
    for (let i = 0; i < 20; i++)
      session.edit((c) => ({ ...c, revision: c.revision + 1 }));
    release!();
    await turn();
    expect(saved(store).character?.revision).toBe(20);
    expect(session.getSnapshot().dirty).toBe(false);
  });

  it("две вкладки: грязная сохраняет свою работу; чистая принимает актуальное сохранение", async () => {
    const store = memory(),
      original = person();
    saveLocalSave(original, 0, store);
    const a = new LocalSession(store, immediate),
      b = new LocalSession(store, immediate);
    store.fail(STORAGE_KEY);
    b.edit((c) => aged(c, 40));
    await turn();
    store.fail("");
    a.edit((c) => aged(c, 50));
    await turn();
    b.refresh();
    expect(b.getSnapshot().state).toBe("conflict");
    await b.retry();
    expect(b.getSnapshot().state).toBe("conflict");
    expect(b.getSnapshot().character?.age).toBe(40);
    expect(saved(store).character?.age).toBe(50);
    b.reload();
    expect(b.getSnapshot().character?.age).toBe(50);
    expect(b.getSnapshot().dirty).toBe(false);
    const clean = new LocalSession(store, immediate);
    a.edit((c) => aged(c, 51));
    await turn();
    clean.refresh();
    expect(clean.getSnapshot().character?.age).toBe(51);
  });

  it("замена и очистка фиксируются только после успешной записи; отказ оставляет прежний лист", async () => {
    const store = memory(),
      original = person(),
      replacement = person();
    replacement.identity.name = "Замена";
    saveLocalSave(original, 0, store);
    const session = new LocalSession(store, immediate);
    const epoch = session.getSnapshot().sheetEpoch;
    store.fail(STORAGE_KEY);
    expect(await session.replaceCharacter(replacement)).toBe(false);
    expect(session.getSnapshot().character).toEqual(original);
    expect(saved(store).character).toEqual(original);
    expect(await session.clearCharacter()).toBe(false);
    expect(session.getSnapshot().character).toEqual(original);
    expect(saved(store).character).toEqual(original);
    store.fail("");
    expect(await session.replaceCharacter(replacement)).toBe(true);
    expect(session.getSnapshot().sheetEpoch).toBeGreaterThan(epoch);
    expect(saved(store).character).toEqual(replacement);
    expect(store.getItem(BACKUP_KEY)).toBeNull();
    store.fail(STORAGE_KEY);
    expect(await session.clearCharacter()).toBe(false);
    expect(session.getSnapshot().character).toEqual(replacement);
    expect(saved(store).character).toEqual(replacement);
    store.fail("");
    expect(await session.clearCharacter()).toBe(true);
    expect(saved(store).character).toBeNull();
    expect(new LocalSession(store, immediate).getSnapshot().character).toBe(
      null,
    );
  });

  it("задержанное автосохранение не возвращает заменённый лист", async () => {
    const store = memory(),
      original = person(),
      replacement = person();
    replacement.identity.name = "Новый";
    saveLocalSave(original, 0, store);
    let held = true;
    let captured: (() => void) | undefined;
    const session = new LocalSession(store, async (work) => {
      if (held)
        await new Promise<void>((resolve) => {
          captured = () => {
            work();
            resolve();
          };
        });
      else work();
    });
    session.edit((c) => aged(c, 30));
    await turn();
    const replacing = session.replaceCharacter(replacement);
    await turn();
    held = false;
    captured!();
    expect(await replacing).toBe(true);
    expect(saved(store).character).toEqual(replacement);
    expect(saved(store).character?.age).not.toBe(30);
  });

  it("устаревшая замена/очистка отменяется, если до записи вкладка получила новую версию", async () => {
    const store = memory(),
      original = person();
    saveLocalSave(original, 0, store);
    let held = true;
    let captured: (() => void) | undefined;
    const session = new LocalSession(store, async (work) => {
      if (held)
        await new Promise<void>((resolve) => {
          captured = () => {
            work();
            resolve();
          };
        });
      else work();
    });
    const replacement = person();
    replacement.identity.name = "Устаревшая замена";
    const replacing = session.replaceCharacter(replacement);
    await turn();
    const newer = person();
    newer.identity.name = "Новая запись";
    saveLocalSave(newer, 1, store);
    session.refresh();
    expect(session.getSnapshot().character?.id).toBe(newer.id);
    held = false;
    captured!();
    expect(await replacing).toBe(false);
    expect(saved(store).character?.id).toBe(newer.id);
    expect(session.getSnapshot().character?.id).toBe(newer.id);

    const store2 = memory();
    saveLocalSave(original, 0, store2);
    let held2 = true;
    let captured2: (() => void) | undefined;
    const session2 = new LocalSession(store2, async (work) => {
      if (held2)
        await new Promise<void>((resolve) => {
          captured2 = () => {
            work();
            resolve();
          };
        });
      else work();
    });
    const clearing = session2.clearCharacter();
    await turn();
    saveLocalSave(newer, 1, store2);
    session2.refresh();
    held2 = false;
    captured2!();
    expect(await clearing).toBe(false);
    expect(saved(store2).character?.id).toBe(newer.id);
  });

  it("устаревшее восстановление повреждённой записи не копирует новую валидную запись", async () => {
    const store = memory();
    store.setItem(STORAGE_KEY, "{damaged");
    let held = true;
    let captured: (() => void) | undefined;
    const session = new LocalSession(store, async (work) => {
      if (held)
        await new Promise<void>((resolve) => {
          captured = () => {
            work();
            resolve();
          };
        });
      else work();
    });
    const cleaning = session.cleanDamaged();
    await turn();
    const newer = person();
    newer.identity.name = "Восстановлено в другой вкладке";
    store.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 2, revision: 2, character: newer }),
    );
    session.refresh();
    held = false;
    captured!();
    expect(await cleaning).toBe(false);
    expect(saved(store).character?.id).toBe(newer.id);
    expect(store.getItem(DAMAGED_KEY)).toBeNull();
    expect(session.getSnapshot().character?.id).toBe(newer.id);
  });

  it("revision без записи и та же revision с другим содержимым не разрешают перезапись", () => {
    const store = memory(),
      c = person();
    expect(() => saveLocalSave(c, 1, store)).toThrow("удалена");
    const first = saveLocalSave(c, 0, store),
      baseline = store.getItem(STORAGE_KEY)!;
    store.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...first, character: { ...c, age: 99 } }),
    );
    expect(() =>
      saveLocalSave(first.character, first.revision, store, {
        expectedRaw: baseline,
      }),
    ).toThrow("другой вкладке");
  });

  it("обнаруженная гонка одинаковых revision сохраняет снимок проигравшей вкладки", () => {
    const store = memory(),
      original = person();
    const disk = saveLocalSave(original, 0, store);
    const session = new LocalSession(store, immediate);
    const overwritten = structuredClone(disk);
    overwritten.character!.age = 60;
    store.setItem(STORAGE_KEY, JSON.stringify(overwritten));
    session.refresh();
    expect(session.getSnapshot().state).toBe("conflict");
    expect(session.getSnapshot().dirty).toBe(true);
    expect(session.getSnapshot().character?.age).toBe(original.age);
  });

  it("старое сохранение без записи и частично повреждённая запись не перезаписываются молча", () => {
    const store = memory();
    store.setItem(STORAGE_KEY, "{broken");
    store.setItem(BACKUP_KEY, JSON.stringify(person()));
    const session = new LocalSession(store, immediate);
    expect(session.getSnapshot().state).toBe("error");
    expect(session.getSnapshot().legacyBackupRaw).not.toBe("");
    expect(session.getSnapshot().recoveryRaw).toBe("{broken");
    expect(() => saveLocalSave(person(), 0, store)).toThrow(/повреждены/);
    expect(store.getItem(STORAGE_KEY)).toBe("{broken");
  });
});

describe("однократный перенос старых коллекций", () => {
  const legacy = (
    chars: Character[],
    activeId: string,
    revision = 5,
  ) =>
    JSON.stringify({
      version: 1,
      revision,
      activeId,
      characters: chars,
    });

  it("пустая старая коллекция переводится в пустой документ и убирает старую копию", async () => {
    const store = memory();
    store.setItem(STORAGE_KEY, legacy([], "", 3));
    store.setItem(BACKUP_KEY, legacy([person()], person().id, 2));
    const session = new LocalSession(store, immediate);
    await turn();
    expect(session.getSnapshot().character).toBeNull();
    expect(session.getSnapshot().state).toBe("saved");
    expect(saved(store).revision).toBe(4);
    expect(saved(store).character).toBeNull();
    expect(store.getItem(BACKUP_KEY)).toBeNull();
  });

  it("один старый персонаж сохраняется без выбора, даже при неверном activeId", async () => {
    const store = memory();
    const c = person();
    c.creationStage = "equipment";
    c.step = 3;
    c.mode = "campaign";
    c.records.push({
      ...makeRecord("journal", "День"),
      id: "r1",
      body: "История",
    });
    store.setItem(STORAGE_KEY, legacy([c], "missing", 7));
    const session = new LocalSession(store, immediate);
    await turn();
    expect(session.getSnapshot().state).toBe("saved");
    expect(session.getSnapshot().pendingMigration).toBeNull();
    expect(session.getSnapshot().character?.id).toBe(c.id);
    expect(session.getSnapshot().character?.creationStage).toBe("equipment");
    expect(session.getSnapshot().character?.records).toHaveLength(1);
    expect(saved(store).revision).toBe(8);
    expect(saved(store).character?.id).toBe(c.id);
    expect(new LocalSession(store, immediate).getSnapshot().character?.id).toBe(
      c.id,
    );
  });

  it("несколько персонажей требуют выбора; отмена не меняет старые данные", async () => {
    const store = memory();
    const a = person(),
      b = person();
    a.identity.name = "А";
    b.identity.name = "Б";
    const raw = legacy([a, b], "missing", 4);
    store.setItem(STORAGE_KEY, raw);
    const backupRaw = legacy([a], a.id, 3);
    store.setItem(BACKUP_KEY, backupRaw);
    const session = new LocalSession(store, immediate);
    expect(session.getSnapshot().state).toBe("migration");
    expect(session.getSnapshot().character).toBeNull();
    expect(session.getSnapshot().pendingMigration?.recommendedId).toBe("");
    expect(session.getSnapshot().pendingMigration?.raw).toBe(raw);
    expect(session.getSnapshot().legacyBackupRaw).toBe(backupRaw);
    session.dismissMigration();
    expect(session.getSnapshot().migrationDismissed).toBe(true);
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
    expect(store.getItem(BACKUP_KEY)).toBe(backupRaw);
    expect(await session.replaceCharacter(person())).toBe(false);
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
    expect(session.getSnapshot().migrationDismissed).toBe(false);
  });

  it("в коллекции с валидным activeId предлагается активный, но запись подтверждается явно", async () => {
    const store = memory();
    const a = person(),
      b = person(),
      c = person();
    const raw = legacy([a, b, c], b.id, 6);
    store.setItem(STORAGE_KEY, raw);
    const session = new LocalSession(store, immediate);
    expect(session.getSnapshot().pendingMigration?.recommendedId).toBe(b.id);
    expect(await session.confirmMigration(c.id)).toBe(true);
    expect(session.getSnapshot().character?.id).toBe(c.id);
    expect(session.getSnapshot().pendingMigration).toBeNull();
    expect(saved(store).revision).toBe(7);
    expect(saved(store).character?.id).toBe(c.id);
    expect(saved(store).character?.identity.name).toBe(c.identity.name);
    expect(new LocalSession(store, immediate).getSnapshot().state).toBe("saved");
  });

  it("сбой записи при переносе сохраняет исходную коллекцию, повтор завершает перенос", async () => {
    const store = memory();
    const a = person(),
      b = person();
    const raw = legacy([a, b], a.id, 9);
    store.setItem(STORAGE_KEY, raw);
    const session = new LocalSession(store, immediate);
    store.fail(STORAGE_KEY);
    expect(await session.confirmMigration(a.id)).toBe(false);
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
    expect(session.getSnapshot().pendingMigration).not.toBeNull();
    store.fail("");
    expect(await session.confirmMigration(a.id)).toBe(true);
    expect(saved(store).revision).toBe(10);
    expect(saved(store).character?.id).toBe(a.id);
  });

  it("повреждённая запись в коллекции не отбрасывается молча", () => {
    const store = memory();
    const a = person();
    store.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        revision: 1,
        activeId: a.id,
        characters: [a, { schemaVersion: 3, id: "bad" }],
      }),
    );
    const loaded = loadLocalSave(store);
    expect(loaded.kind).toBe("error");
    if (loaded.kind !== "error") return;
    expect(loaded.error).toMatch(/Повреждённая запись/);
    expect(loaded.raw).toContain("bad");
  });
});

describe("исторический импорт и повреждённые данные", () => {
  it("старые персональные JSON и резервная копия дают один проверенный лист", () => {
    const a = person(),
      b = person();
    a.identity.name = "Первый";
    b.identity.name = "Второй";
    const individual = parseCharacterJson(exportCharacter(a));
    expect(individual.character).toEqual(a);
    const result = importJson(
      JSON.stringify({
        format: "psiu-backup",
        schemaVersion: 3,
        characters: [a, b],
        activeId: b.id,
      }),
    );
    expect(result.format).toBe("backup");
    if (result.format !== "backup") return;
    expect(result.selection.characters.map((x) => x.character.id)).toEqual([
      a.id,
      b.id,
    ]);
    expect(result.selection.recommendedId).toBe(b.id);
  });

  it("пустая резервная копия не может очистить текущий лист", () => {
    const raw = JSON.stringify({
      format: "psiu-backup",
      schemaVersion: 3,
      characters: [],
      activeId: "",
    });
    expect(() => importJson(raw)).toThrow("не содержит");
  });

  it("повторяющиеся записи истории проверяются до импорта", () => {
    const c = person();
    const item = makeItem("dagger");
    c.items.push(item);
    c.vitals.conditions = Array.from({ length: 2 }, () => ({
      id: "same",
      name: "Увечье",
      kind: "injury",
      notes: "",
      active: true,
      speed: 1,
      action: 0,
      physical: 0,
      defense: 0,
      ranged: 0,
      blocksMagic: false,
    }));
    expect(() => parseCharacterJson(exportCharacter(c))).toThrow("повторяются");
  });
});
