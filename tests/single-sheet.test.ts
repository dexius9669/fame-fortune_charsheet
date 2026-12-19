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
import type { Character } from "../src/model/character";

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
  if (loaded.kind !== "saved") throw new Error("Ожидалось сохранение");
  return loaded.save;
}

describe("один слот: документ и переходы", () => {
  it("документ имеет version 2, revision и nullable character без коллекции", async () => {
    const store = memory();
    const c = person();
    saveLocalSave(c, 0, store);
    const raw = JSON.parse(store.getItem(STORAGE_KEY)!);
    expect(Object.keys(raw).sort()).toEqual(["character", "revision", "version"]);
    expect(raw).toEqual({ version: 2, revision: 1, character: c });
    const session = new LocalSession(store, immediate);
    expect(await session.clearCharacter()).toBe(true);
    const cleared = JSON.parse(store.getItem(STORAGE_KEY)!);
    expect(cleared).toEqual({ version: 2, revision: 2, character: null });
    expect(store.getItem(BACKUP_KEY)).toBeNull();
    expect(store.getItem(DAMAGED_KEY)).toBeNull();
  });

  it("замена с тем же ID меняет лист и начинает чистый переход", async () => {
    const store = memory(),
      c = person();
    saveLocalSave(c, 0, store);
    const session = new LocalSession(store, immediate);
    const epoch = session.getSnapshot().sheetEpoch;
    const sameId = { ...structuredClone(c), identity: { ...c.identity, name: "Новое имя" } };
    expect(await session.replaceCharacter(sameId)).toBe(true);
    expect(session.getSnapshot().character).toEqual(sameId);
    expect(session.getSnapshot().sheetEpoch).toBe(epoch + 1);
    expect(saved(store).character?.identity.name).toBe("Новое имя");
  });

  it("смерть не удаляет и не заменяет лист автоматически", async () => {
    const store = memory(),
      dead: Character = { ...person(), mode: "campaign" };
    dead.vitals.dead = true;
    saveLocalSave(dead, 0, store);
    const session = new LocalSession(store, immediate);
    expect(session.getSnapshot().character?.vitals.dead).toBe(true);
    expect(saved(store).character?.id).toBe(dead.id);
    const replacement = person();
    replacement.mode = "campaign";
    expect(await session.replaceCharacter(replacement)).toBe(true);
    const reopened = new LocalSession(store, immediate);
    expect(reopened.getSnapshot().character?.id).toBe(replacement.id);
    expect(reopened.getSnapshot().character?.vitals.dead).toBe(false);
  });

  it("резервная копия со старым активным и новый импорт не оставляют второй персонаж", async () => {
    const store = memory(),
      old = person();
    old.mode = "campaign";
    saveLocalSave(old, 0, store);
    const session = new LocalSession(store, immediate);
    const a = person(),
      b = person();
    b.identity.name = "Из копии";
    const parsed = importJson(
      JSON.stringify({
        format: "psiu-backup",
        schemaVersion: 2,
        characters: [a, b],
        activeId: b.id,
      }),
    );
    expect(parsed.format).toBe("backup");
    if (parsed.format !== "backup") return;
    const chosen = parsed.selection.characters.find(
      (x) => x.character.id === b.id,
    )!.character;
    expect(await session.replaceCharacter(chosen)).toBe(true);
    expect(saved(store).character?.id).toBe(b.id);
    expect(await session.replaceCharacter(a)).toBe(true);
    expect(saved(store).character?.id).toBe(a.id);
    expect(Object.keys(JSON.parse(store.getItem(STORAGE_KEY)!))).not.toContain(
      "characters",
    );
  });

  it("исторические схемы 1, 2 и 3 и сырой объект принимаются", () => {
    const c = person();
    for (const schemaVersion of [1, 2, 3]) {
      const raw = JSON.parse(exportCharacter(c));
      raw.schemaVersion = schemaVersion;
      expect(
        parseCharacterJson(JSON.stringify(raw)).character.id,
      ).toBe(c.id);
    }
    const rawCharacter = JSON.parse(exportCharacter(c)).character;
    expect(parseCharacterJson(JSON.stringify(rawCharacter)).character.id).toBe(
      c.id,
    );
    const unsupported = JSON.parse(exportCharacter(c));
    unsupported.schemaVersion = 4;
    expect(() => importJson(JSON.stringify(unsupported))).toThrow(
      "не поддерживается",
    );
  });

  it("предупреждения относятся к текущему листу и сбрасываются при переходе", async () => {
    const store = memory(),
      session = new LocalSession(store, immediate),
      c = person();
    expect(
      await session.replaceCharacter(c, { warnings: ["Потеряна связь"] }),
    ).toBe(true);
    expect(session.getSnapshot().warnings).toEqual(["Потеряна связь"]);
    await turn();
    expect(session.getSnapshot().warnings).toEqual(["Потеряна связь"]);
    expect(await session.clearCharacter()).toBe(true);
    expect(session.getSnapshot().warnings).toEqual([]);
    expect(await session.replaceCharacter(c)).toBe(true);
    expect(session.getSnapshot().warnings).toEqual([]);
    await turn();
    const replacement = person();
    expect(
      await session.replaceCharacter(replacement, {
        warnings: ["Новое предупреждение"],
      }),
    ).toBe(true);
    expect(session.getSnapshot().warnings).toEqual(["Новое предупреждение"]);
  });

  it("старая коллекция без поля activeId требует явного выбора", async () => {
    const store = memory();
    const a = person(),
      b = person();
    const raw = JSON.stringify({
      version: 1,
      revision: 3,
      characters: [a, b],
    });
    store.setItem(STORAGE_KEY, raw);
    const session = new LocalSession(store, immediate);
    expect(session.getSnapshot().state).toBe("migration");
    expect(session.getSnapshot().pendingMigration?.recommendedId).toBe("");
    expect(session.getSnapshot().pendingMigration?.raw).toBe(raw);
    expect(await session.confirmMigration(a.id)).toBe(true);
    expect(saved(store).character?.id).toBe(a.id);
  });

  it("замена или очистка в одной вкладке не затирают ожидающую работу другой", async () => {
    const store = memory(),
      original = person();
    saveLocalSave(original, 0, store);
    const dirty = new LocalSession(store, immediate);
    const active = new LocalSession(store, immediate);
    store.fail(STORAGE_KEY);
    dirty.edit((c) => ({ ...c, age: 44 }));
    await turn();
    expect(dirty.getSnapshot().state).toBe("error");
    expect(dirty.getSnapshot().dirty).toBe(true);
    expect(dirty.getSnapshot().character?.age).toBe(44);
    store.fail("");
    expect(await active.clearCharacter()).toBe(true);
    dirty.refresh();
    expect(dirty.getSnapshot().state).toBe("conflict");
    expect(dirty.getSnapshot().character?.age).toBe(44);
    await dirty.retry();
    expect(dirty.getSnapshot().state).toBe("conflict");
    expect(saved(store).character).toBeNull();
    expect(active.getSnapshot().character).toBeNull();

    const store2 = memory(),
      base = person();
    saveLocalSave(base, 0, store2);
    const dirty2 = new LocalSession(store2, immediate);
    const replacer = new LocalSession(store2, immediate);
    store2.fail(STORAGE_KEY);
    dirty2.edit((c) => ({ ...c, age: 33 }));
    await turn();
    expect(dirty2.getSnapshot().state).toBe("error");
    store2.fail("");
    const replacement = person();
    replacement.identity.name = "Замена";
    expect(await replacer.replaceCharacter(replacement)).toBe(true);
    dirty2.refresh();
    expect(dirty2.getSnapshot().state).toBe("conflict");
    expect(dirty2.getSnapshot().character?.age).toBe(33);
    expect(saved(store2).character?.id).toBe(replacement.id);
    expect(new LocalSession(store2, immediate).getSnapshot().character?.id).toBe(
      replacement.id,
    );
  });
});
