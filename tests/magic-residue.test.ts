import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { caster } from "./viii-1-helpers";
import { person } from "./helpers";
import { makeItem } from "../src/engine/equipment";
import { hasLegacyMagicData, normalizeMagicEffects } from "../src/engine/magic";
import { LocalSession } from "../src/storage/session";
import {
  BACKUP_KEY,
  STORAGE_KEY,
  exportCharacter,
  loadLocalSave,
  parseCharacterJson,
  validateCharacter,
} from "../src/storage";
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

const PATRON_NOTES = [
  "Активность и обычаи вида: Стаи лесных волков",
  "Обязательства: Не нападать на волков",
  "Способности: Облик волка без Напряжения",
  "Зов: Зов стаи за 2 Напряжения",
  "Последствия нарушения: Союз разорван",
  "Заметки: Запись Рефери",
].join("\n");

const RESEARCH_RESULT = [
  "Условия: Три недели в архиве",
  "Прогресс: Половина выполнена",
  "Результат: Найден способ",
].join("\n");

/** A sheet in the old shape: patron prose, research fields and item counters. */
function oldResidueCharacter(): Character {
  const c = caster();
  c.mode = "campaign";
  c.magic.animalPatron = {
    species: "Волк",
    active: true,
    activity: "Стаи лесных волков",
    obligations: "Не нападать на волков",
    abilities: "Облик волка без Напряжения",
    call: "Зов стаи за 2 Напряжения",
    loss: "Союз разорван",
    notes: "Запись Рефери",
    refereeException: "Допуск Рефери",
  };
  c.magic.methods = [
    {
      id: "res-1",
      kind: "research",
      name: "Способ",
      description: "Три недели в архиве",
      status: "Половина выполнена",
      obligations: "",
      reward: "",
      result: "Найден способ",
      at: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "res-2",
      kind: "research",
      name: "Новое исследование",
      description: "",
      status: "В работе",
      obligations: "",
      reward: "",
      result: "Только текст результата",
      at: "2026-01-02T00:00:00.000Z",
    },
    {
      id: "res-3",
      kind: "research",
      name: "Пустое исследование",
      description: "",
      status: "В работе",
      obligations: "",
      reward: "",
      result: "",
      at: "2026-01-03T00:00:00.000Z",
    },
    {
      id: "method-1",
      kind: "formula",
      name: "Освоенный способ",
      description: "Описание способа",
      status: "Готово",
      obligations: "",
      reward: "",
      result: "Итог способа",
      at: "2026-01-04T00:00:00.000Z",
    },
  ];
  const counted = makeItem("dagger");
  counted.magic.enchanted = true;
  counted.magic.remainingRounds = 3;
  counted.magic.lastUsedHour = 12;
  counted.notes = "Заметка владельца";
  const stale = makeItem("dagger");
  stale.magic.enchanted = false;
  stale.magic.activeMode = "strength";
  stale.magic.remainingRounds = 2;
  stale.magic.lastUsedHour = null;
  const empty = makeItem("dagger");
  empty.magic.enchanted = true;
  empty.magic.remainingRounds = 0;
  empty.magic.lastUsedHour = null;
  empty.notes = "Свои заметки";
  c.items.push(counted, stale, empty);
  return c;
}

describe("раунд 2C: технический остаток модели", () => {
  it("новый персонаж не содержит пустых технических полей", () => {
    const c = person();
    expect(c.magic.animalPatron).toEqual({
      species: "",
      active: false,
      notes: "",
      refereeException: "",
    });
    for (const key of ["activity", "obligations", "abilities", "call", "loss"])
      expect(
        Object.hasOwn(c.magic.animalPatron ?? {}, key),
        key,
      ).toBe(false);
    const item = makeItem("dagger");
    expect(Object.hasOwn(item.magic, "remainingRounds")).toBe(false);
    expect(Object.hasOwn(item.magic, "lastUsedHour")).toBe(false);
    expect(hasLegacyMagicData(c)).toBe(false);
  });

  it("старый JSON: покровитель, исследование и предметы свёрнуты без потери текста", () => {
    const imported = parseCharacterJson(
      exportCharacter(oldResidueCharacter()),
    ).character;
    const patron = imported.magic.animalPatron!;
    expect(patron.species).toBe("Волк");
    expect(patron.active).toBe(true);
    expect(patron.refereeException).toBe("Допуск Рефери");
    expect(patron.notes).toBe(PATRON_NOTES);
    for (const key of ["activity", "obligations", "abilities", "call", "loss"])
      expect(Object.hasOwn(patron, key), key).toBe(false);

    const research = imported.magic.methods.find((x) => x.id === "res-1")!;
    expect(research.result).toBe(RESEARCH_RESULT);
    expect(research.description).toBe("");
    expect(research.status).toBe("");
    const resultOnly = imported.magic.methods.find((x) => x.id === "res-2")!;
    expect(resultOnly.result).toBe("Результат: Только текст результата");
    expect(resultOnly.description).toBe("");
    expect(resultOnly.status).toBe("");
    const empty = imported.magic.methods.find((x) => x.id === "res-3")!;
    expect(empty.result).toBe("");
    expect(empty.description).toBe("");
    expect(empty.status).toBe("");
    const method = imported.magic.methods.find((x) => x.id === "method-1")!;
    expect(method.description).toBe("Описание способа");
    expect(method.status).toBe("Готово");
    expect(method.result).toBe("Итог способа");

    const [counted, stale, untouched] = imported.items;
    expect(counted.notes).toBe(
      "Заметка владельца\nОсталось раундов: 3.\nПоследнее использование: 12-й час.",
    );
    expect(stale.notes).toBe("Осталось раундов: 2.");
    expect(stale.magic.activeMode).toBe("");
    expect(untouched.notes).toBe("Свои заметки");
    for (const item of imported.items) {
      expect(Object.hasOwn(item.magic, "remainingRounds")).toBe(false);
      expect(Object.hasOwn(item.magic, "lastUsedHour")).toBe(false);
    }
  });

  it("двойная загрузка идемпотентна, импорт/экспорт сохраняет тексты", () => {
    const old = oldResidueCharacter();
    const once = parseCharacterJson(exportCharacter(old)).character;
    const twice = parseCharacterJson(exportCharacter(old)).character;
    expect(twice).toEqual(once);
    expect(normalizeMagicEffects(structuredClone(once))).toEqual(once);
    expect(validateCharacter(structuredClone(once))).toEqual(once);
    const roundtrip = parseCharacterJson(exportCharacter(once)).character;
    expect(roundtrip).toEqual(once);
    expect(roundtrip.magic.animalPatron?.notes).toBe(PATRON_NOTES);
    expect(roundtrip.magic.methods[0].result).toBe(RESEARCH_RESULT);
    expect(roundtrip.magic.animalPatron?.notes.split("Заметки:").length).toBe(2);
    expect(roundtrip.magic.methods[0].result.split("Условия:").length).toBe(2);
  });

  it("старые фикстуры валидируются и не теряют данные", () => {
    for (const name of ["albert-v3", "erzhan-v2", "maguss-v3"]) {
      const text = readFileSync(
        new URL(`./fixtures/${name}.json`, import.meta.url),
        "utf8",
      );
      const c = parseCharacterJson(text).character;
      expect(c.id).toBeTruthy();
      for (const method of c.magic.methods) {
        if (method.kind !== "research") continue;
        expect(method.description).toBe("");
        expect(method.status).toBe("");
      }
      for (const item of c.items) {
        expect(
          Object.hasOwn(item.magic, "remainingRounds"),
          `${name}:${item.name}`,
        ).toBe(false);
        expect(
          Object.hasOwn(item.magic, "lastUsedHour"),
          `${name}:${item.name}`,
        ).toBe(false);
      }
      expect(parseCharacterJson(exportCharacter(c)).character).toEqual(c);
    }
  });

  it("источник риска учитывает старые тексты покровителя, исследований и предметов", () => {
    const c = person();
    c.magic.animalPatron = {
      species: "Волк",
      active: false,
      activity: "Стаи",
      obligations: "",
      abilities: "",
      call: "",
      loss: "",
      notes: "",
      refereeException: "",
    };
    expect(hasLegacyMagicData(c)).toBe(true);
    const cleared = person();
    cleared.magic.animalPatron = {
      species: "Волк",
      active: false,
      activity: "",
      obligations: "",
      abilities: "",
      call: "",
      loss: "",
      notes: "",
      refereeException: "",
    };
    expect(hasLegacyMagicData(cleared)).toBe(false);
    const research = person();
    research.magic.methods.push({
      id: "r",
      kind: "research",
      name: "Исследование",
      description: "",
      status: "В работе",
      obligations: "",
      reward: "",
      result: "Текст",
      at: "2026-01-01T00:00:00.000Z",
    });
    expect(hasLegacyMagicData(research)).toBe(false);
    research.magic.methods[0].description = "Условия";
    expect(hasLegacyMagicData(research)).toBe(true);
    const item = person();
    const counted = makeItem("dagger");
    counted.magic.remainingRounds = 3;
    item.items.push(counted);
    expect(hasLegacyMagicData(item)).toBe(true);
    const emptyItem = person();
    const zero = makeItem("dagger");
    zero.magic.remainingRounds = 0;
    zero.magic.lastUsedHour = null;
    emptyItem.items.push(zero);
    expect(hasLegacyMagicData(emptyItem)).toBe(false);
  });

  it("старая коллекция с текстами покровителя требует подтверждения и переносит их один раз", async () => {
    const store = memory();
    const old = oldResidueCharacter();
    const raw = JSON.stringify({
      version: 1,
      revision: 4,
      activeId: old.id,
      characters: [old],
    });
    const backup = JSON.stringify({ version: 1, revision: 3, characters: [] });
    store.setItem(STORAGE_KEY, raw);
    store.setItem(BACKUP_KEY, backup);
    expect(loadLocalSave(store).kind).toBe("legacy-select");
    const session = new LocalSession(store, immediate);
    await turn();
    expect(session.getSnapshot().state).toBe("migration");
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
    expect(await session.confirmMigration(old.id)).toBe(true);
    expect(store.getItem(BACKUP_KEY)).toBeNull();
    const saved = JSON.parse(store.getItem(STORAGE_KEY)!) as {
      character: Character;
    };
    const patron = saved.character.magic.animalPatron!;
    expect(patron.notes).toBe(PATRON_NOTES);
    expect(Object.hasOwn(patron, "activity")).toBe(false);
    expect(saved.character.magic.methods[0].result).toBe(RESEARCH_RESULT);
    expect(saved.character.items[0].notes).toContain(
      "Последнее использование: 12-й час.",
    );
    const reopened = new LocalSession(store, immediate);
    expect(reopened.getSnapshot().character?.magic.animalPatron?.notes).toBe(
      PATRON_NOTES,
    );
    expect(
      reopened.getSnapshot().character?.magic.methods[0].result,
    ).toBe(RESEARCH_RESULT);
  });

  it("сбой записи при переносе старой коллекции не меняет источник и копию", async () => {
    const store = memory();
    const old = oldResidueCharacter();
    const raw = JSON.stringify({
      version: 1,
      revision: 4,
      activeId: old.id,
      characters: [old],
    });
    const backup = JSON.stringify({ version: 1, revision: 2, characters: [] });
    store.setItem(STORAGE_KEY, raw);
    store.setItem(BACKUP_KEY, backup);
    const session = new LocalSession(store, immediate);
    store.fail(STORAGE_KEY);
    expect(await session.confirmMigration(old.id)).toBe(false);
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
    expect(store.getItem(BACKUP_KEY)).toBe(backup);
    store.fail("");
    expect(await session.confirmMigration(old.id)).toBe(true);
    expect(store.getItem(BACKUP_KEY)).toBeNull();
  });
});
