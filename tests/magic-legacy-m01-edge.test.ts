import { describe, expect, it } from "vitest";
import { caster } from "./viii-1-helpers";
import { person } from "./helpers";
import { catalogs } from "../src/data";
import { makeItem } from "../src/engine/equipment";
import { hasLegacyMagicData, normalizeMagicEffects } from "../src/engine/magic";
import {
  STORAGE_KEY,
  exportCharacter,
  loadLocalSave,
  parseCharacterJson,
  validateCharacter,
} from "../src/storage";
import type { Character } from "../src/model/character";

const spell = (name: string) => catalogs.spells.find((x) => x.name === name)!;
const wind = spell("Ветер");
const control = spell("Управление мёртвыми");
const animation = spell("Оживление мёртвых");

const roundtrip = (c: Character) =>
  parseCharacterJson(exportCharacter(c)).character;

function oldCharacter(): {
  c: Character;
  magic: Record<string, unknown>;
  item: ReturnType<typeof makeItem>;
} {
  const c = caster();
  c.mode = "campaign";
  c.magic.strain = 7;
  const item = makeItem("dagger");
  item.name = "Кинжал мастера";
  item.magic.enchanted = true;
  c.items.push(item);
  const magic = c.magic as unknown as Record<string, unknown>;
  magic.timeHours = 30;
  magic.lastRestHour = 12;
  return { c, magic, item };
}

describe("M01 edge: одиночная связь мертвецов и поля подготовки", () => {
  it("одиночный animationEffectId с targetCount переносит имя и число в заметки", () => {
    const { c, magic } = oldCharacter();
    magic.effects = [
      {
        id: "anim-a",
        name: "Оживление мёртвых",
        formulaId: animation.id,
        baseCost: 6,
        nextDueHour: 0,
        active: true,
        notes: "",
        target: "Старый Джо",
        status: "active",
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
        animationEffectId: "anim-a",
        targetCount: 2,
        maintenance: {
          cost: 2,
          intervalHours: 24,
          failure: "end",
          choice: "ask",
          pending: true,
        },
        timingVersion: 1,
      },
    ];
    const imported = roundtrip(c);
    expect(imported.magic.strain).toBe(7);
    const due = imported.magic.effects.find((x) => x.id === "control")!;
    expect(due.active).toBe(true);
    expect(due.notes).toContain("Подчинённые мертвецы: Старый Джо (2).");
    expect(due.notes).toContain("На 24-м часу ожидалась оплата за двоих.");
    expect(due.notes).toContain("Приказ охранять вход");
    expect(normalizeMagicEffects(structuredClone(imported))).toEqual(imported);
    expect(roundtrip(imported)).toEqual(imported);
  });

  it("без targetCount одиночная связь даёт хотя бы одного подчинённого", () => {
    const { c, magic } = oldCharacter();
    magic.effects = [
      {
        id: "anim-a",
        name: "Оживление мёртвых",
        formulaId: animation.id,
        target: "Костяк",
        active: true,
        status: "active",
        timingVersion: 1,
      },
      {
        id: "control",
        name: "Управление мёртвыми",
        formulaId: control.id,
        active: false,
        status: "pending",
        animationEffectId: "anim-a",
        target: "Отряд",
        timingVersion: 1,
      },
    ];
    const imported = roundtrip(c);
    const pending = imported.magic.effects.find((x) => x.id === "control")!;
    expect(pending.active).toBe(true);
    expect(pending.notes).toContain("Подчинённые мертвецы: Костяк (1).");
    expect(pending.notes).toContain("Воздействие ожидало разрешения результата.");
  });

  it("переносит property, sourceItemId, application, onsetHour, carrierId, maintenancePerRound и reviewRequired", () => {
    const { c, magic, item } = oldCharacter();
    magic.effects = [
      {
        id: "legacy-extra",
        name: "Ветер",
        formulaId: wind.id,
        baseCost: 6,
        nextDueHour: 24,
        active: true,
        status: "active",
        target: "Корабль",
        notes: "Своя заметка",
        property: "sails",
        sourceItemId: item.id,
        application: "sails",
        onsetHour: 12,
        carrierId: "carrier-x",
        maintenancePerRound: 2,
        reviewRequired: ["Уточните срок", "Уточните связь"],
      },
    ];
    const imported = roundtrip(c);
    const effect = imported.magic.effects[0];
    expect(effect.active).toBe(true);
    expect(effect.notes).toContain("Своя заметка");
    expect(effect.notes).toContain("Свойство: sails.");
    expect(effect.notes).toContain("Источник: Кинжал мастера.");
    expect(effect.notes).toContain("Применение: паруса (sails).");
    expect(effect.notes).toContain("Носитель: carrier-x.");
    expect(effect.notes).toContain("Начало: на 12-м часу.");
    expect(effect.notes).toContain(
      "Поддержание: 2 ед. Напряжения за каждый раунд.",
    );
    expect(effect.notes).toContain(
      "Требует уточнения: Уточните срок; Уточните связь.",
    );
    expect(normalizeMagicEffects(structuredClone(imported))).toEqual(imported);
  });

  it("подготовка переносит targetCount, animationIds, itemId, application, reasonText, saveModifier и carrierId", () => {
    const { c, magic, item } = oldCharacter();
    magic.effects = [
      {
        id: "anim-a",
        name: "Оживление мёртвых",
        formulaId: animation.id,
        target: "А",
        active: true,
        status: "active",
        timingVersion: 1,
      },
      {
        id: "anim-b",
        name: "Оживление мёртвых",
        formulaId: animation.id,
        target: "Б",
        active: true,
        status: "active",
        timingVersion: 1,
      },
    ];
    magic.preparation = {
      formulaId: control.id,
      baseCost: 3,
      actualCost: 3,
      ownCost: 1,
      rounds: 5,
      remaining: 2,
      target: "Кладбище",
      state: "requires-review",
      kind: "formula",
      targetCount: 2,
      animationIds: ["anim-a", "anim-b"],
      itemId: item.id,
      application: "combat",
      reasonText: "Нужно уточнить свойство",
      saveModifier: -1,
      carrierId: "carrier-x",
    };
    const imported = roundtrip(c);
    expect(imported.magic.strain).toBe(7);
    const prep = imported.magic.effects.find((x) =>
      x.notes.includes("Незаконченная подготовка"),
    )!;
    expect(prep.active).toBe(true);
    expect(prep.name).toBe("Управление мёртвыми");
    expect(prep.target).toBe("Кладбище");
    expect(prep.notes).toContain("Незаконченная подготовка: Управление мёртвыми.");
    expect(prep.notes).toContain("Цель: Кладбище.");
    expect(prep.notes).toContain("Собственного Напряжения оплачено: 1.");
    expect(prep.notes).toContain("Полная стоимость подготовки: 3.");
    expect(prep.notes).toContain("Осталось раундов: 2 из 5.");
    expect(prep.notes).toContain("Число целей: 2.");
    expect(prep.notes).toContain("Связанные мертвецы: А, Б.");
    expect(prep.notes).toContain("Предмет: Кинжал мастера.");
    expect(prep.notes).toContain("Носитель: carrier-x.");
    expect(prep.notes).toContain("Применение: бой (combat).");
    expect(prep.notes).toContain("Причина: Нужно уточнить свойство.");
    expect(prep.notes).toContain("Поправка к спасброску: -1.");
    expect(prep.notes).toContain("Статус подготовки требует уточнения.");
    const again = roundtrip(imported);
    expect(again).toEqual(imported);
  });

  it("неизвестный itemId и отсутствующие animationIds сохраняют хотя бы id", () => {
    const { c, magic } = oldCharacter();
    magic.preparation = {
      formulaId: wind.id,
      state: "preparing",
      rounds: 3,
      remaining: 1,
      target: "Паруса",
      itemId: "missing-item",
      animationIds: ["missing-anim"],
    };
    const imported = roundtrip(c);
    const prep = imported.magic.effects.find((x) =>
      x.notes.includes("Незаконченная подготовка"),
    )!;
    expect(prep.notes).toContain("Предмет: missing-item.");
    expect(prep.notes).toContain("Связанные мертвецы: missing-anim.");
  });
});

describe("M01 edge: hasLegacyMagicData и подготовка", () => {
  const withPreparation = (prep: unknown) => {
    const c = person();
    (c.magic as unknown as Record<string, unknown>).preparation = prep;
    return c;
  };

  it("completed/interrupted/cancelled и пустая подготовка не считаются риском", () => {
    expect(hasLegacyMagicData(withPreparation({}))).toBe(false);
    expect(hasLegacyMagicData(withPreparation(null))).toBe(false);
    expect(
      hasLegacyMagicData(
        withPreparation({ formulaId: wind.id, state: "completed" }),
      ),
    ).toBe(false);
    expect(
      hasLegacyMagicData(
        withPreparation({ formulaId: wind.id, state: "interrupted" }),
      ),
    ).toBe(false);
    expect(
      hasLegacyMagicData(
        withPreparation({ formulaId: wind.id, state: "cancelled" }),
      ),
    ).toBe(false);
    expect(
      hasLegacyMagicData(
        withPreparation({ formulaId: wind.id, status: "Завершено" }),
      ),
    ).toBe(false);
    expect(
      hasLegacyMagicData(
        withPreparation({ formulaId: wind.id, status: "Прервано попаданием" }),
      ),
    ).toBe(false);
    // Completed preparation is not turned into an active record.
    const c = withPreparation({
      formulaId: wind.id,
      state: "completed",
      target: "Корабль",
    });
    const imported = roundtrip(c);
    expect(imported.magic.effects).toHaveLength(0);
  });

  it("preparing/requires-review/неизвестное состояние считаются риском", () => {
    expect(
      hasLegacyMagicData(
        withPreparation({ formulaId: wind.id, state: "preparing" }),
      ),
    ).toBe(true);
    expect(
      hasLegacyMagicData(
        withPreparation({ formulaId: wind.id, state: "requires-review" }),
      ),
    ).toBe(true);
    expect(
      hasLegacyMagicData(withPreparation({ formulaId: wind.id })),
    ).toBe(true);
    expect(
      hasLegacyMagicData(
        withPreparation({ formulaId: wind.id, status: "preparing" }),
      ),
    ).toBe(true);
    expect(
      hasLegacyMagicData(withPreparation({ formulaId: wind.id, status: "?" })),
    ).toBe(true);
    const store = {
      getItem: (key: string) =>
        key === "psiu:fame-fortune:characters:v1"
          ? JSON.stringify({
              version: 1,
              revision: 2,
              activeId: "",
              characters: [withPreparation({})],
            })
          : null,
    };
    expect(loadLocalSave(store).kind).toBe("legacy-auto");
  });

  it("ненулевые timeHours/lastRestHour считаются риском, нулевые — нет", () => {
    const timed = person();
    (timed.magic as unknown as Record<string, unknown>).timeHours = 24;
    expect(hasLegacyMagicData(timed)).toBe(true);
    const timedRaw = JSON.stringify({
      version: 1,
      revision: 1,
      activeId: timed.id,
      characters: [timed],
    });
    expect(
      loadLocalSave({
        getItem: (key) => (key === STORAGE_KEY ? timedRaw : null),
      }).kind,
    ).toBe("legacy-select");
    const rested = person();
    (rested.magic as unknown as Record<string, unknown>).lastRestHour = 12;
    expect(hasLegacyMagicData(rested)).toBe(true);
    const empty = person();
    const emptyMagic = empty.magic as unknown as Record<string, unknown>;
    emptyMagic.timeHours = 0;
    emptyMagic.lastRestHour = null;
    expect(hasLegacyMagicData(empty)).toBe(false);
    const imported = validateCharacter(structuredClone(timed));
    const magic = imported.magic as unknown as Record<string, unknown>;
    expect(magic.timeHours).toBeUndefined();
    expect(magic.lastRestHour).toBeUndefined();
  });
});
