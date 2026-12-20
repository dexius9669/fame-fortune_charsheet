import { describe, expect, it } from "vitest";
import { caster } from "./viii-1-helpers";
import { person } from "./helpers";
import { catalogs } from "../src/data";
import {
  hasLegacyMagicData,
  normalizeMagicEffects,
} from "../src/engine/magic";
import { LocalSession } from "../src/storage/session";
import {
  BACKUP_KEY,
  STORAGE_KEY,
  exportCharacter,
  loadLocalSave,
  parseCharacterJson,
  validateCharacter,
} from "../src/storage";
import { makeItem } from "../src/engine/equipment";
import type { Character } from "../src/model/character";

const spell = (name: string) => catalogs.spells.find((x) => x.name === name)!;
const wind = spell("Ветер");
const control = spell("Управление мёртвыми");
const animation = spell("Оживление мёртвых");
const obedience = spell("Подчинение разума");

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

/** A character as the old mechanical engine saved it (schema 3 with legacy magic fields). */
function legacyMagicCharacter(): Character {
  const c = caster(12);
  c.mode = "campaign";
  c.magic.strain = 12;
  const raw = c as unknown as {
    magic: Record<string, unknown>;
  };
  raw.magic.timeHours = 30;
  raw.magic.lastRestHour = 12;
  raw.magic.effects = [
    {
      id: "anim-a",
      name: "Оживление мёртвых",
      formulaId: animation.id,
      baseCost: 6,
      nextDueHour: 0,
      active: true,
      notes: "",
      target: "А",
      status: "active",
      durationKind: "hours",
      remaining: 18,
      timingVersion: 1,
    },
    {
      id: "anim-b",
      name: "Оживление мёртвых",
      formulaId: animation.id,
      baseCost: 6,
      nextDueHour: 0,
      active: true,
      notes: "",
      target: "Б",
      status: "active",
      durationKind: "hours",
      remaining: 18,
      timingVersion: 1,
    },
    {
      id: "control",
      name: "Управление мёртвыми",
      formulaId: control.id,
      baseCost: 3,
      nextDueHour: 24,
      active: false,
      notes: "",
      target: "Отряд",
      status: "due",
      result: "Приказ охранять вход",
      maintenance: {
        cost: 2,
        intervalHours: 24,
        failure: "end",
        choice: "ask",
        pending: true,
      },
      undeadTargets: [
        { id: "t1", animationEffectId: "anim-a", nextDueHour: 24 },
        { id: "t2", animationEffectId: "anim-b", nextDueHour: 24 },
      ],
      targetCount: 2,
      timingVersion: 1,
    },
    {
      id: "pending",
      name: "Подчинение разума",
      formulaId: obedience.id,
      baseCost: 8,
      nextDueHour: 24,
      active: false,
      notes: "Ожидание",
      target: "Стражник",
      status: "pending",
      maintenance: {
        cost: 1,
        intervalHours: 24,
        failure: "suspend",
        choice: "ask",
      },
      timingVersion: 1,
    },
    {
      id: "ended",
      name: "Ветер",
      formulaId: wind.id,
      baseCost: 6,
      nextDueHour: 0,
      active: false,
      notes: "",
      target: "Корабль",
      status: "ended",
      result: "Паруса подняты",
      timingVersion: 1,
    },
    {
      id: "resisted",
      name: "Ветер",
      formulaId: wind.id,
      baseCost: 6,
      nextDueHour: 0,
      active: false,
      notes: "",
      target: "Берег",
      status: "resisted",
      timingVersion: 1,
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
    timingVersion: 1,
  };
  return c;
}

function oldJsonDocument(c: Character, schemaVersion = 2) {
  const doc = JSON.parse(exportCharacter(c));
  doc.schemaVersion = schemaVersion;
  return JSON.stringify(doc);
}

function legacyCollection(chars: Character[], activeId: string, revision = 4) {
  return JSON.stringify({
    version: 1,
    revision,
    activeId,
    characters: chars,
  });
}

describe("M01: перенос старых сохранений магии", () => {
  it("текущий JSON с простыми воздействиями не меняется", () => {
    const c = caster();
    c.magic.effects.push({
      id: "now",
      name: "Ветер",
      target: "Паруса",
      notes: "Своя заметка",
      active: true,
    });
    const restored = parseCharacterJson(exportCharacter(c)).character;
    expect(restored).toEqual(c);
    expect(normalizeMagicEffects(structuredClone(restored))).toEqual(restored);
    expect(hasLegacyMagicData(restored)).toBe(false);
  });

  it("старый JSON: ожидание оплаты и решения остаётся активным, приказ и сроки сохраняются", () => {
    const raw = legacyMagicCharacter();
    const imported = parseCharacterJson(oldJsonDocument(raw)).character;
    expect(imported.magic.strain).toBe(12);
    const magic = imported.magic as unknown as Record<string, unknown>;
    expect(magic.preparation).toBeUndefined();
    expect(magic.timeHours).toBeUndefined();
    expect(magic.lastRestHour).toBeUndefined();
    for (const e of imported.magic.effects)
      expect(Object.keys(e).sort()).toEqual([
        "active",
        "id",
        "name",
        "notes",
        "target",
      ]);

    const due = imported.magic.effects.find((x) => x.id === "control")!;
    expect(due.active).toBe(true);
    expect(due.target).toBe("Отряд");
    expect(due.notes).toContain("Подчинённые мертвецы: А, Б (2).");
    expect(due.notes).toContain("На 24-м часу ожидалась оплата за двоих.");
    expect(due.notes).toContain("Приказ охранять вход");

    const pending = imported.magic.effects.find((x) => x.id === "pending")!;
    expect(pending.active).toBe(true);
    expect(pending.notes).toContain("Ожидание");
    expect(pending.notes).toContain("Следующая оплата: на 24-м часу.");
    expect(pending.notes).toContain("Воздействие ожидало разрешения результата.");
    expect(pending.target).toBe("Стражник");

    const ended = imported.magic.effects.find((x) => x.id === "ended")!;
    expect(ended.active).toBe(false);
    expect(ended.notes).toContain("Воздействие завершено.");
    expect(ended.notes).toContain("Паруса подняты");

    const resisted = imported.magic.effects.find((x) => x.id === "resisted")!;
    expect(resisted.active).toBe(false);
    expect(resisted.notes).toContain("Воздействие не подействовало.");

    // Repeated normalization and re-import are idempotent.
    const once = normalizeMagicEffects(structuredClone(imported));
    expect(once).toEqual(imported);
    expect(parseCharacterJson(exportCharacter(imported)).character).toEqual(
      imported,
    );
    expect(once.magic.strain).toBe(12);
  });

  it("незаконченная подготовка становится редактируемой записью без повторного расхода", () => {
    const raw = legacyMagicCharacter();
    const imported = parseCharacterJson(oldJsonDocument(raw, 3)).character;
    const prep = imported.magic.effects.filter(
      (x) => x.notes.includes("Незаконченная подготовка"),
    );
    expect(prep).toHaveLength(1);
    const [record] = prep;
    expect(record.active).toBe(true);
    expect(record.name).toBe("Ветер");
    expect(record.target).toBe("Паруса „Совы“");
    expect(record.notes).toContain("Незаконченная подготовка: Ветер.");
    expect(record.notes).toContain("Цель: Паруса „Совы“.");
    expect(record.notes).toContain("Собственного Напряжения оплачено: 12.");
    expect(record.notes).toContain("Осталось раундов: 3 из 5.");
    expect(imported.magic.strain).toBe(12);
    // A completed preparation is not duplicated as a new record.
    const doneRaw = legacyMagicCharacter();
    (doneRaw.magic as unknown as Record<string, unknown>).preparation = {
      formulaId: wind.id,
      baseCost: 6,
      actualCost: 12,
      ownCost: 12,
      rounds: 5,
      remaining: 0,
      target: "Паруса",
      state: "completed",
    };
    const done = parseCharacterJson(oldJsonDocument(doneRaw)).character;
    expect(
      done.magic.effects.filter((x) => x.notes.includes("Незаконченная")),
    ).toHaveLength(0);
  });

  it("риск потери: legacy-auto не перезаписывает старый лист до подтверждения, отмена и копии работают", async () => {
    const store = memory();
    const old = legacyMagicCharacter();
    const raw = legacyCollection([old], old.id, 7);
    const backup = legacyCollection([person()], person().id, 3);
    store.setItem(STORAGE_KEY, raw);
    store.setItem(BACKUP_KEY, backup);
    const loaded = loadLocalSave(store);
    expect(loaded.kind).toBe("legacy-select");
    expect(hasLegacyMagicData(old)).toBe(true);

    const session = new LocalSession(store, immediate);
    await turn();
    expect(session.getSnapshot().state).toBe("migration");
    expect(session.getSnapshot().character).toBeNull();
    expect(session.getSnapshot().pendingMigration?.raw).toBe(raw);
    expect(session.getSnapshot().legacyBackupRaw).toBe(backup);
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
    expect(store.getItem(BACKUP_KEY)).toBe(backup);

    session.dismissMigration();
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
    expect(store.getItem(BACKUP_KEY)).toBe(backup);
    await turn();
    expect(store.getItem(STORAGE_KEY)).toBe(raw);

    // Failed write keeps both the source and the old backup.
    store.fail(STORAGE_KEY);
    expect(await session.confirmMigration(old.id)).toBe(false);
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
    expect(store.getItem(BACKUP_KEY)).toBe(backup);
    store.fail("");
    expect(await session.confirmMigration(old.id)).toBe(true);
    const saved = JSON.parse(store.getItem(STORAGE_KEY)!) as {
      version: number;
      revision: number;
      character: Character;
    };
    expect(saved.version).toBe(2);
    expect(saved.revision).toBe(8);
    expect(store.getItem(BACKUP_KEY)).toBeNull();
    expect(saved.character.magic.strain).toBe(12);
    expect(
      saved.character.magic.effects.find((x) => x.id === "control")?.active,
    ).toBe(true);
    expect(
      saved.character.magic.effects.find((x) => x.id === "control")?.notes,
    ).toContain("Приказ охранять вход");
    expect(
      saved.character.magic.effects.some((x) =>
        x.notes.includes("Незаконченная подготовка"),
      ),
    ).toBe(true);
  });

  it("два повторных открытия не дублируют заметки и не меняют расход", async () => {
    const store = memory();
    const old = legacyMagicCharacter();
    store.setItem(STORAGE_KEY, legacyCollection([old], old.id, 2));
    const first = new LocalSession(store, immediate);
    expect(await first.confirmMigration(old.id)).toBe(true);
    const afterFirst = JSON.parse(store.getItem(STORAGE_KEY)!);
    const countNotes = (doc: { character: Character }) =>
      doc.character.magic.effects.map((x) => x.notes);

    const second = new LocalSession(store, immediate);
    expect(second.getSnapshot().state).toBe("saved");
    const afterSecond = JSON.parse(store.getItem(STORAGE_KEY)!);
    expect(countNotes(afterSecond)).toEqual(countNotes(afterFirst));
    expect(afterSecond.character.magic.strain).toBe(12);
    expect(afterSecond.character.magic.effects.length).toBe(
      afterFirst.character.magic.effects.length,
    );
    expect(await second.replaceCharacter(afterSecond.character)).toBe(true);
    const afterThird = JSON.parse(store.getItem(STORAGE_KEY)!);
    expect(countNotes(afterThird)).toEqual(countNotes(afterFirst));
    expect(afterThird.character.magic.strain).toBe(12);
    const reopened = new LocalSession(store, immediate);
    expect(reopened.getSnapshot().character?.magic.effects.map((x) => x.notes)).toEqual(
      countNotes(afterFirst),
    );
  });

  it("обычный лист без риска по-прежнему запускается без лишнего выбора", async () => {
    const store = memory();
    const c = person();
    const raw = legacyCollection([c], c.id, 5);
    store.setItem(STORAGE_KEY, raw);
    const session = new LocalSession(store, immediate);
    await turn();
    expect(session.getSnapshot().state).toBe("saved");
    expect(session.getSnapshot().pendingMigration).toBeNull();
    expect(JSON.parse(store.getItem(STORAGE_KEY)!).version).toBe(2);
    expect(session.getSnapshot().character?.id).toBe(c.id);
  });

  it("старый документ версии 2 с механической магией тоже требует подтверждения", async () => {
    const store = memory();
    const old = legacyMagicCharacter();
    const raw = JSON.stringify({ version: 2, revision: 5, character: old });
    store.setItem(STORAGE_KEY, raw);
    const loaded = loadLocalSave(store);
    expect(loaded.kind).toBe("legacy-select");
    const session = new LocalSession(store, immediate);
    await turn();
    expect(session.getSnapshot().state).toBe("migration");
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
    expect(await session.confirmMigration(old.id)).toBe(true);
    const saved = JSON.parse(store.getItem(STORAGE_KEY)!);
    expect(saved.version).toBe(2);
    expect(saved.revision).toBe(6);
    const moved = saved.character as Character;
    expect(moved.magic.strain).toBe(12);
    expect(moved.magic.effects.find((x) => x.id === "control")?.notes).toContain(
      "На 24-м часу ожидалась оплата за двоих.",
    );
    // Opening the converted sheet again needs no migration.
    const again = loadLocalSave(store);
    expect(again.kind).toBe("saved");
  });

  it("при противоречивом старом предмете загрузка очищает временное свойство", () => {
    const c = person();
    const item = makeItem("dagger");
    item.name = "Кинжал-Бык";
    item.notes = "Заметка владельца";
    item.magic.enchanted = false;
    item.magic.activeMode = "strength";
    c.items.push(item);
    const imported = validateCharacter(structuredClone(c));
    const restored = imported.items[0];
    expect(restored.magic.activeMode).toBe("");
    expect(restored.magic.enchanted).toBe(false);
    expect(restored.name).toBe("Кинжал-Бык");
    expect(restored.notes).toBe("Заметка владельца");
  });

  it("hasLegacyMagicData распознаёт старые поля и подготовку", () => {
    expect(hasLegacyMagicData(person())).toBe(false);
    expect(hasLegacyMagicData(legacyMagicCharacter())).toBe(true);
    const c = person();
    (c.magic as unknown as Record<string, unknown>).preparation = {
      formulaId: wind.id,
      state: "preparing",
    };
    expect(hasLegacyMagicData(c)).toBe(true);
  });
});
