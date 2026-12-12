import { describe, expect, it } from "vitest";
import { RepositorySession } from "../src/storage/session";
import {
  BACKUP_KEY,
  DAMAGED_KEY,
  STORAGE_KEY,
  emptyRepository,
  exportBackup,
  importJson,
  loadRepository,
  saveRepository,
} from "../src/storage";
import { person } from "./helpers";
import { makeItem } from "../src/engine/equipment";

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
  };
}
const immediate = async (fn: () => void) => {
  fn();
};
const turn = () => new Promise((resolve) => setTimeout(resolve, 0));
function repository() {
  const repo = emptyRepository();
  const c = person();
  repo.characters = [c];
  repo.activeId = c.id;
  return repo;
}
describe("кампания: память, запись и восстановление", () => {
  it("семантически повреждённый JSON с положительной revision требует явного восстановления", async () => {
    const storage = memory(),
      original = repository();
    const damaged = JSON.stringify({
      ...original,
      revision: 77,
      characters: [{ schemaVersion: 3, id: "bad" }],
    });
    storage.setItem(STORAGE_KEY, damaged);
    storage.setItem(BACKUP_KEY, JSON.stringify(original));
    const session = new RepositorySession(storage, immediate);
    session.edit(() => repository());
    await session.retry();
    expect(session.getSnapshot().state).toBe("error");
    expect(storage.getItem(STORAGE_KEY)).toBe(damaged);
    session.restore(original.characters, original.activeId);
    await turn();
    expect(session.getSnapshot().state).toBe("saved");
    expect(loadRepository(storage).repository.revision).toBe(78);
    expect(loadRepository(storage).repository.characters).toEqual(
      original.characters,
    );
    expect(storage.getItem(DAMAGED_KEY)).toBe(damaged);
  });
  it.each([STORAGE_KEY, BACKUP_KEY, "read"])(
    "отказ %s: память и предыдущая запись сохраняются; повтор пишет последнюю работу",
    async (key) => {
      const storage = memory();
      saveRepository(repository(), 0, storage);
      const baseline = storage.data.get(STORAGE_KEY);
      const session = new RepositorySession(storage, immediate);
      storage.fail(key);
      session.edit((r) => ({
        ...r,
        characters: r.characters.map((c) => ({ ...c, age: 30 })),
      }));
      await turn();
      expect(session.getSnapshot().state).toBe("error");
      expect(session.getSnapshot().dirty).toBe(true);
      session.edit((r) => ({
        ...r,
        characters: r.characters.map((c) => ({ ...c, age: 31 })),
      }));
      expect(session.getSnapshot().state).toBe("error");
      expect(storage.data.get(STORAGE_KEY)).toBe(baseline);
      expect(
        importJson(exportBackup(session.getSnapshot().repository)).characters[0]
          .age,
      ).toBe(31);
      storage.fail("");
      await session.retry();
      expect(session.getSnapshot().state).toBe("saved");
      expect(loadRepository(storage).repository.characters[0].age).toBe(31);
    },
  );
  it("несколько изменений до получения блокировки сохраняются вместе, без устаревшего снимка", async () => {
    const storage = memory();
    let release: (() => void) | undefined;
    const session = new RepositorySession(
      storage,
      (fn) =>
        new Promise<void>((resolve) => {
          release = () => {
            fn();
            resolve();
          };
        }),
    );
    session.edit(() => repository());
    for (let i = 0; i < 20; i++)
      session.edit((r) => ({
        ...r,
        characters: r.characters.map((c) => ({
          ...c,
          revision: c.revision + 1,
        })),
      }));
    release!();
    await turn();
    expect(loadRepository(storage).repository.characters[0].revision).toBe(20);
    expect(session.getSnapshot().dirty).toBe(false);
  });
  it("две вкладки: грязная сохраняет свою работу; чистая принимает актуальное сохранение", async () => {
    const storage = memory();
    saveRepository(repository(), 0, storage);
    const a = new RepositorySession(storage, immediate),
      b = new RepositorySession(storage, immediate);
    storage.fail(STORAGE_KEY);
    b.edit((r) => ({
      ...r,
      activeId: r.activeId,
      characters: r.characters.map((c) => ({ ...c, age: 40 })),
    }));
    await turn();
    storage.fail("");
    a.edit((r) => ({
      ...r,
      characters: r.characters.map((c) => ({ ...c, age: 50 })),
    }));
    await turn();
    b.refresh();
    expect(b.getSnapshot().state).toBe("conflict");
    await b.retry();
    expect(b.getSnapshot().state).toBe("conflict");
    expect(b.getSnapshot().repository.characters[0].age).toBe(40);
    expect(loadRepository(storage).repository.characters[0].age).toBe(50);
    b.reload();
    expect(b.getSnapshot().repository.characters[0].age).toBe(50);
    expect(b.getSnapshot().dirty).toBe(false);
    const clean = new RepositorySession(storage, immediate);
    a.edit((r) => ({
      ...r,
      characters: r.characters.map((c) => ({ ...c, age: 51 })),
    }));
    await turn();
    clean.refresh();
    expect(clean.getSnapshot().repository.characters[0].age).toBe(51);
  });
  it("удаление, обычная правка и перезапуск не стирают защищённую резервную запись", async () => {
    const storage = memory(),
      original = repository();
    saveRepository(original, 0, storage);
    const session = new RepositorySession(storage, immediate);
    session.edit((r) => ({ ...r, characters: [], activeId: "" }), true);
    await turn();
    const point = storage.getItem(BACKUP_KEY);
    const reloaded = new RepositorySession(storage, immediate);
    const replacement = repository();
    reloaded.edit((r) => ({
      ...r,
      characters: replacement.characters,
      activeId: replacement.activeId,
    }));
    await turn();
    expect(storage.getItem(BACKUP_KEY)).toBe(point);
    const previous = reloaded.previous();
    reloaded.restore(previous.characters, previous.activeId);
    await turn();
    expect(loadRepository(storage).repository.characters).toEqual(
      original.characters,
    );
  });
  it("отказ основной записи откатывает замену прежней резервной копии", async () => {
    const storage = memory(),
      original = repository();
    saveRepository(original, 0, storage);
    const previousBackup = JSON.stringify({ ...original, recoveryPoint: true });
    storage.setItem(BACKUP_KEY, previousBackup);
    const session = new RepositorySession(storage, immediate);
    const main = storage.getItem(STORAGE_KEY);
    storage.fail(STORAGE_KEY);
    session.edit((r) => ({ ...r, characters: [], activeId: "" }), true);
    await turn();
    expect(session.getSnapshot().state).toBe("error");
    expect(storage.getItem(STORAGE_KEY)).toBe(main);
    expect(storage.getItem(BACKUP_KEY)).toBe(previousBackup);
  });
  it("восстановление повреждённой записи: сбой не уничтожает ни основной JSON, ни резерв; диагностика переживает успех", async () => {
    const storage = memory(),
      original = repository();
    storage.setItem(STORAGE_KEY, "{damaged");
    storage.setItem(BACKUP_KEY, JSON.stringify(original));
    const session = new RepositorySession(storage, immediate);
    storage.fail(STORAGE_KEY);
    session.restore(original.characters, original.activeId);
    await turn();
    expect(storage.getItem(STORAGE_KEY)).toBe("{damaged");
    expect(storage.getItem(BACKUP_KEY)).toBe(JSON.stringify(original));
    storage.fail("");
    await session.retry();
    expect(storage.getItem(DAMAGED_KEY)).toBe("{damaged");
    expect(loadRepository(storage).repository.characters).toEqual(
      original.characters,
    );
  });
  it("revision без записи и та же revision с другим содержимым не разрешают перезапись", () => {
    const storage = memory(),
      r = repository();
    expect(() => saveRepository(r, 1, storage)).toThrow("удалена");
    const saved = saveRepository(r, 0, storage),
      baseline = storage.getItem(STORAGE_KEY)!;
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...saved, activeId: "different" }),
    );
    expect(() =>
      saveRepository(saved, 1, storage, { expectedRaw: baseline }),
    ).toThrow("другой вкладке");
  });
  it("обнаруженная гонка одинаковых revision сохраняет снимок проигравшей вкладки", () => {
    const storage = memory(),
      original = repository();
    const disk = saveRepository(original, 0, storage);
    const session = new RepositorySession(storage, immediate);
    const overwritten = structuredClone(disk);
    overwritten.characters[0].age = 60;
    storage.setItem(STORAGE_KEY, JSON.stringify(overwritten));
    session.refresh();
    expect(session.getSnapshot().state).toBe("conflict");
    expect(session.getSnapshot().dirty).toBe(true);
    expect(session.getSnapshot().repository.characters[0].age).toBe(
      original.characters[0].age,
    );
  });
  it("повреждённая многоперсонажная копия отклоняется целиком, включая дубли ID и отсутствующего активного", () => {
    const r = repository(),
      backup = JSON.parse(exportBackup(r));
    backup.characters.push({ schemaVersion: 999 });
    expect(() => importJson(JSON.stringify(backup))).toThrow();
    backup.characters = [r.characters[0], r.characters[0]];
    expect(() => importJson(JSON.stringify(backup))).toThrow("повторяются");
    backup.characters = r.characters;
    backup.activeId = "missing";
    expect(() => importJson(JSON.stringify(backup))).toThrow("Активный");
    expect(r.characters).toHaveLength(1);
  });
  it("внутренние ссылки подготовки и повторяющиеся записи истории проверяются до импорта", () => {
    const r = repository();
    const c = r.characters[0];
    const item = makeItem("dagger");
    c.items.push(item);
    c.magic.preparation = {
      formulaId: "",
      baseCost: 0,
      actualCost: 0,
      ownCost: 0,
      saveModifier: 0,
      rounds: 3,
      remaining: 2,
      status: "preparing",
      kind: "talisman",
      target: "",
      itemId: "missing",
    };
    expect(() => importJson(exportBackup(r))).toThrow("Отсутствует предмет");
    c.magic.preparation = null;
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
    expect(() => importJson(exportBackup(r))).toThrow("повторяются");
  });
});
