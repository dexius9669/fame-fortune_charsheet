import { expect, it } from "vitest";
import type { Character } from "../src/model/character";
import { preparationState } from "../src/model/preparation";
import { preparationStatusText } from "../src/presentation/preparation";
import {
  activateTalisman,
  advancePreparation,
  advanceTime,
  resolveMagicEffect,
  ensurePreparationEffect,
  interruptCast,
  normalizeMagicEffects,
  reconcilePreparation,
  reviewLegacyPreparation,
  startCast,
  useScroll,
} from "../src/engine/magic";
import { releaseMagicContact } from "../src/engine/magic-items";
import { makeItem } from "../src/engine/equipment";
import { exportCharacter, importJson } from "../src/storage";
import { formula } from "./helpers";
import { caster, charm } from "./viii-1-helpers";

const roundtrip = (c: Character) =>
  importJson(exportCharacter(c)).characters[0];
function preparing() {
  const c = caster(),
    f = formula("Создание плодов");
  c.magic.known.push(f.id);
  startCast(c, f.id, 1);
  return c;
}
function gameData(c: Character) {
  const copy = structuredClone(c),
    p = copy.magic.preparation;
  if (p) {
    delete p.state;
    delete p.reason;
    delete p.reasonText;
    delete p.reviewRequired;
  }
  return copy;
}
function legacy(c: Character, status: string) {
  const p = c.magic.preparation!;
  delete p.state;
  delete p.reason;
  delete p.reasonText;
  p.status = status;
  return c;
}

it("адаптер различает все прежние переходы и сохраняет нестандартный текст", () => {
  const cases = [
    ["preparing", "preparing", undefined],
    ["Завершено", "completed", undefined],
    ["Прервано попаданием", "interrupted", "hit"],
    [
      "Прервано: состояние препятствует подготовке магии",
      "interrupted",
      "blocked-condition",
    ],
    ["Прервано: связь разрушена", "interrupted", "broken-link"],
    ["Прервано: утрачен контакт с предметом", "interrupted", "lost-contact"],
    ["Отменено добровольно", "cancelled", "voluntary"],
    ["Отменено", "cancelled", "legacy-cancellation"],
    [
      "Прервано: буря и неизвестная прежде причина",
      "interrupted",
      "legacy-interruption",
    ],
    ["Свойство требует решения Рефери", "requires-review", "missing-property"],
    [
      "Неизвестный результат прежнего редактора",
      "requires-review",
      "unknown-status",
    ],
  ] as const;
  for (const [status, state, reason] of cases) {
    const c = legacy(preparing(), status),
      before = gameData(c);
    let imported = roundtrip(c);
    expect(imported.magic.preparation, status).toMatchObject({ status, state });
    expect(imported.magic.preparation?.reason, status).toBe(reason);
    expect(gameData(imported), status).toEqual(before);
    if (reason !== "unknown-status")
      expect(preparationStatusText(imported.magic.preparation), status).toBe(
        status === "preparing" ? "подготовка" : status,
      );
    else expect(imported.magic.preparation?.reviewRequired).toBe(true);
    for (let i = 0; i < 3; i++) {
      const again = roundtrip(imported);
      expect(again, status).toEqual(imported);
      imported = again;
    }
  }
});

it("машинное состояние управляет переходами при любом историческом status", () => {
  const c = preparing();
  c.magic.preparation!.status = "Прервано: текст из старого редактора";
  advancePreparation(c);
  expect(c.magic.preparation?.state).toBe("completed");
  expect(c.magic.effects).toHaveLength(1);
  expect(c.magic.strain).toBe(1);
  expect(preparationStatusText(c.magic.preparation)).toBe("Завершено");

  const interrupted = preparing();
  interruptCast(interrupted);
  const before = structuredClone(interrupted);
  for (const status of ["preparing", "Завершено", "Любой новый перевод"]) {
    interrupted.magic.preparation!.status = status;
    advancePreparation(interrupted);
    ensurePreparationEffect(interrupted);
    expect(interrupted.magic.preparation?.state).toBe("interrupted");
    expect(interrupted.magic.preparation?.remaining).toBe(
      before.magic.preparation?.remaining,
    );
    expect(interrupted.magic.effects).toEqual(before.magic.effects);
    expect(interrupted.magic.strain).toBe(before.magic.strain);
    expect(preparationStatusText(interrupted.magic.preparation)).toBe(
      "Прервано попаданием",
    );
  }
});

it("старые завершённые, прерванные и отменённые свитки не расходуются повторно", () => {
  for (const status of [
    "Завершено",
    "Прервано попаданием",
    "Отменено добровольно",
  ]) {
    const c = caster(),
      item = makeItem("writing"),
      f = formula("Создание плодов");
    item.quantity = 2;
    item.magic.useKind = "scroll";
    c.items.push(item);
    useScroll(c, item.id, f.id, 1);
    if (status === "Завершено") advancePreparation(c);
    else interruptCast(c, status);
    expect(item.quantity).toBe(1);
    legacy(c, status);
    const before = gameData(c);
    let imported = roundtrip(c);
    for (let i = 0; i < 3; i++) {
      advancePreparation(imported);
      ensurePreparationEffect(imported);
      imported = roundtrip(imported);
      expect(gameData(imported), status).toEqual(before);
    }
  }
});

it("коды причин охватывают состояние, контакт, разрушенную связь и неизвестное свойство", () => {
  const c = preparing();
  c.combat.paralyzed = true;
  reconcilePreparation(c);
  expect(c.magic.preparation).toMatchObject({
    state: "interrupted",
    reason: "blocked-condition",
    remaining: 1,
  });
  expect(c.magic.strain).toBe(1);

  const broken = preparing();
  broken.magic.preparation!.kind = "restoration";
  broken.magic.preparation!.restoreEffectId = "missing";
  advancePreparation(broken);
  expect(broken.magic.preparation).toMatchObject({
    state: "interrupted",
    reason: "broken-link",
    remaining: 1,
  });

  const owner = caster(),
    item = charm("Жемчужина");
  owner.items.push(item);
  activateTalisman(owner, item.id, "reserve", true);
  const spent = owner.magic.strain;
  releaseMagicContact(owner, item.id);
  expect(owner.magic.preparation).toMatchObject({
    state: "interrupted",
    reason: "lost-contact",
    remaining: 1,
  });
  expect(owner.magic.strain).toBe(spent);

  const unresolved = caster(),
    changed = charm("Жемчужина");
  unresolved.items.push(changed);
  activateTalisman(unresolved, changed.id, "reserve", true);
  changed.magic.effectId = "Неизвестный предмет";
  advancePreparation(unresolved);
  expect(unresolved.magic.preparation).toMatchObject({
    state: "requires-review",
    reason: "missing-property",
    remaining: 0,
  });
  expect(unresolved.magic.effects).toHaveLength(0);
  expect(unresolved.magic.strain).toBe(2);
});

it("прежний строковый аргумент прерывания остаётся совместимым", () => {
  for (const reason of [
    "Отменено",
    "Прервано: буря",
    "Произвольное пояснение",
  ]) {
    const c = preparing();
    interruptCast(c, reason);
    expect(c.magic.preparation?.state).toBe(
      reason === "Отменено" ? "cancelled" : "interrupted",
    );
    expect(preparationStatusText(c.magic.preparation)).toBe(reason);
    expect(c.magic.strain).toBe(1);
    expect(c.magic.effects).toHaveLength(0);
  }
});

it("неизвестный статус уточняется только как оконченная история, сохраняя игровые данные", () => {
  for (const decision of ["interrupted", "cancelled"] as const) {
    const c = legacy(preparing(), "Нераспознанная историческая запись"),
      before = gameData(c);
    normalizeMagicEffects(c);
    expect(preparationState(c.magic.preparation)).toBe("requires-review");
    advancePreparation(c);
    ensurePreparationEffect(c);
    expect(gameData(c)).toEqual(before);
    expect(() => reviewLegacyPreparation(c, "Источник уточнения")).toThrow(
      "прервана или отменена",
    );
    expect(c.rulings).toHaveLength(0);
    reviewLegacyPreparation(
      c,
      "Рефери подтвердил окончание этой записи",
      undefined,
      undefined,
      decision,
    );
    expect(c.magic.preparation).toMatchObject({
      state: decision,
      reason: "legacy-review",
      status: "Нераспознанная историческая запись",
    });
    expect(c.magic.strain).toBe(1);
    expect(c.magic.effects).toHaveLength(0);
    expect(c.magic.preparation?.remaining).toBe(1);
    expect(c.rulings).toHaveLength(1);
    expect(roundtrip(roundtrip(c))).toEqual(c);
  }
});


it("подготовка формул 3.3.22 сохраняет состояние и цель при экспорте", () => {
  const c = caster(40);
  c.magic.path = "dark";
  const f = formula("Управление мёртвыми", "dark");
  c.magic.known.push(f.id);
  startCast(c, f.id, 3, "", "Мертвец у моста");
  advancePreparation(c);
  expect(c.magic.preparation?.state).toBe("completed");
  expect(c.magic.effects.at(-1)?.name).toBe("Управление мёртвыми");
  resolveMagicEffect(c, c.magic.effects.at(-1)!.id, true);
  advanceTime(c, 24);
  expect(c.magic.effects.at(-1)?.status).toBe("due");
  const restored = roundtrip(c);
  expect(restored.magic.effects.at(-1)).toEqual(c.magic.effects.at(-1));
});
