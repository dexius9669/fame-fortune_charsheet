import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { person, formula } from "./helpers";
import { caster, cast, finish } from "./viii-1-helpers";
import {
  advanceTime,
  declineMaintenance,
  endMagicEffect,
  maintenanceCost,
  maintenanceDueCost,
  maintenanceNextCost,
  payMaintenance,
  planMaintenance,
  releaseUndeadTarget,
  resolveMagicEffect,
  reviewLegacyEffect,
  setUndeadControlCount,
  startCast,
  strainLimit,
} from "../src/engine/magic";
import {
  assignFeed,
  buyItem,
  inventoryLoad,
  makeItem,
  removeCarrier,
  returnPurchase,
  sellItem,
  undoPurchasePack,
} from "../src/engine/equipment";
import {
  makeNaturalMaterialItem,
  setNaturalMaterialActive,
} from "../src/engine/natural-materials";
import {
  activeSaveBonuses,
  saveContextSources,
  savingBonus,
  specificSavingBonus,
} from "../src/engine/magic-items";
import {
  BACKUP_KEY,
  STORAGE_KEY,
  emptyRepository,
  exportCharacter,
  importJson,
  loadRepository,
  saveRepository,
  validateCharacter,
} from "../src/storage";
import { RepositorySession } from "../src/storage/session";
import { ActiveEffects } from "../src/ui/MagicEffects";
import { Checks } from "../src/ui/Checks";
import type { Character } from "../src/model/character";

const roundtrip = (c: Character) =>
  importJson(exportCharacter(c)).characters[0];

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

function reopenPair(c: Character) {
  const other = person();
  const store = memory();
  const repo = { ...emptyRepository(), characters: [c, other], activeId: c.id };
  saveRepository(repo, 0, store);
  const loaded = loadRepository(store);
  expect(loaded.error).toBe("");
  expect(loaded.warnings).toEqual([]);
  expect(loaded.repository.characters).toHaveLength(2);
  const imported = importJson(exportCharacter(loaded.repository.characters[0]));
  expect(imported.warnings).toEqual([]);
  expect(imported.characters[0]).toEqual(loaded.repository.characters[0]);
  return loaded.repository.characters[0];
}

function darkCaster() {
  const c = caster(100);
  c.magic.path = "dark";
  return c;
}
function animation(c: Character, target = "Труп А") {
  return cast(c, "Оживление мёртвых", "dark", target);
}
function controlCast(
  c: Character,
  animationIds: string[],
  target = "Мёртвец",
  targetCount = 1,
) {
  const f = formula("Управление мёртвыми", "dark");
  if (!c.magic.known.includes(f.id)) c.magic.known.push(f.id);
  const before = new Set(c.magic.effects.map((x) => x.id));
  startCast(
    c,
    f.id,
    f.modes[0].cost,
    "",
    target,
    undefined,
    "",
    targetCount,
    animationIds,
  );
  finish(c);
  const created = c.magic.effects.find((x) => !before.has(x.id));
  if (created) resolveMagicEffect(c, created.id, true);
  return created;
}

describe("повторное ревью 3.3.22 XVIII: RR01 фураж", () => {
  it("выбытие животного снимает назначение у всех записей и сохраняет запас", () => {
    const c = person();
    c.money.gold = 30;
    const horseItem = buyItem(c, "warhorse");
    const second = buyItem(c, "warhorse");
    expect(second).toBeTruthy();
    const [horse, other] = c.companions;
    const fodderId = buyItem(c, "fodder", 4, horse.id);
    assignFeed(c, fodderId, horse.id);
    const used = makeItem("fodder");
    used.quantity = 2;
    used.location = "stashed";
    used.status = "used";
    used.feedFor = horse.id;
    const lost = makeItem("fodder");
    lost.quantity = 1;
    lost.location = "self";
    lost.status = "lost";
    lost.feedFor = horse.id;
    const otherFood = makeItem("fodder");
    otherFood.quantity = 3;
    otherFood.location = "self";
    otherFood.feedFor = other.id;
    c.items.push(used, lost, otherFood);
    removeCarrier(c, horse.id, "self");
    expect(c.items.find((x) => x.id === fodderId)).toMatchObject({
      quantity: 4,
      location: "self",
      status: "owned",
    });
    expect(c.items.find((x) => x.id === fodderId)?.feedFor).toBeUndefined();
    expect(c.items.find((x) => x.id === used.id)).toMatchObject({
      quantity: 2,
      location: "stashed",
      status: "used",
    });
    expect(c.items.find((x) => x.id === used.id)?.feedFor).toBeUndefined();
    expect(c.items.find((x) => x.id === lost.id)).toMatchObject({
      quantity: 1,
      location: "self",
      status: "lost",
    });
    expect(c.items.find((x) => x.id === lost.id)?.feedFor).toBeUndefined();
    expect(c.items.find((x) => x.id === otherFood.id)?.feedFor).toBe(other.id);
    reopenPair(c);
    expect(c.companions.some((x) => x.id === horse.id)).toBe(false);
    expect(reopenPair(c).companions.some((x) => x.id === horse.id)).toBe(false);
    expect(horseItem).toBeTruthy();
  });

  it("возврат покупки, частичная отмена и продажа животного очищают фураж", () => {
    const returned = person();
    returned.money.gold = 20;
    const horseId = buyItem(returned, "warhorse");
    const returnedFood = buyItem(returned, "fodder", 4);
    assignFeed(returned, returnedFood, returned.companions[0].id);
    returnPurchase(returned, horseId);
    expect(returned.items.find((x) => x.id === returnedFood)?.feedFor).toBeUndefined();
    reopenPair(returned);

    const partial = person();
    partial.money.gold = 30;
    const pairId = buyItem(partial, "warhorse", 2);
    const [first, second] = partial.companions;
    const firstFood = buyItem(partial, "fodder", 2);
    assignFeed(partial, firstFood, first.id);
    const secondFood = buyItem(partial, "fodder", 2);
    assignFeed(partial, secondFood, second.id);
    undoPurchasePack(partial, pairId);
    const remaining = partial.companions[0];
    const removedId = [first.id, second.id].find((id) => id !== remaining.id);
    expect(partial.items.find((x) => x.id === firstFood)?.feedFor).toBe(
      first.id === removedId ? undefined : first.id,
    );
    expect(partial.items.find((x) => x.id === secondFood)?.feedFor).toBe(
      second.id === removedId ? undefined : second.id,
    );
    expect(
      partial.items
        .filter((x) => x.feedFor)
        .every((x) => x.feedFor === remaining.id),
    ).toBe(true);
    reopenPair(partial);

    const sold = person();
    sold.mode = "campaign";
    sold.money.gold = 20;
    const soldHorse = buyItem(sold, "warhorse");
    const soldFood = buyItem(sold, "fodder", 4);
    assignFeed(sold, soldFood, sold.companions[0].id);
    sellItem(sold, soldHorse, 500);
    expect(sold.items.find((x) => x.id === soldFood)?.feedFor).toBeUndefined();
    reopenPair(sold);
  });

  it("старое сохранение с потерянной связью восстанавливается с предупреждением", () => {
    const c = person();
    c.money.gold = 20;
    buyItem(c, "warhorse");
    const fodderId = buyItem(c, "fodder", 4, c.companions[0].id);
    assignFeed(c, fodderId, c.companions[0].id);
    const broken = JSON.parse(JSON.stringify(c));
    broken.companions = [];
    const brokenFood = broken.items.find(
      (x: { id: string }) => x.id === fodderId,
    );
    brokenFood.location = "self";
    brokenFood.feedFor = "missing-animal";
    const store = memory();
    const other = person();
    store.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        revision: 1,
        activeId: broken.id,
        characters: [broken, other],
      }),
    );
    const loaded = loadRepository(store);
    expect(loaded.error).toBe("");
    expect(loaded.repository.characters).toHaveLength(2);
    expect(loaded.warnings).toHaveLength(1);
    expect(loaded.warnings[0]).toMatch(/Потеряна связь корма/);
    const repaired = loaded.repository.characters[0];
    const food = repaired.items.find((x) => x.id === fodderId)!;
    expect(food.feedFor).toBeUndefined();
    expect(food.quantity).toBe(4);
    expect(food.status).toBe("owned");
    expect(food.location).toBe("self");
    const imported = importJson(
      JSON.stringify({
        format: "psiu-character",
        schemaVersion: 3,
        rulesVersion: c.rulesVersion,
        character: broken,
      }),
    );
    expect(imported.warnings).toHaveLength(1);
    expect(imported.characters[0].items.find((x) => x.id === fodderId)?.feedFor).toBeUndefined();
    expect(importJson(exportCharacter(repaired)).warnings).toEqual([]);
  });
  it("восстановление предыдущей копии сохраняет предупреждение о потерянной связи", () => {
    const c = person();
    c.money.gold = 20;
    const fodderId = buyItem(c, "fodder", 4);
    const broken = JSON.parse(JSON.stringify(c));
    broken.items.find((x: { id: string }) => x.id === fodderId).feedFor =
      "missing-animal";
    const store = memory();
    store.setItem(
      BACKUP_KEY,
      JSON.stringify({
        version: 1,
        revision: 1,
        activeId: broken.id,
        characters: [broken],
      }),
    );
    const session = new RepositorySession(store, async (work) => {
      work();
    });
    const previous = session.previousWithWarnings();
    expect(previous.warnings).toHaveLength(1);
    expect(previous.warnings[0]).toMatch(/Потеряна связь корма/);
    expect(
      previous.repository.characters[0].items.find(
        (x) => x.id === fodderId,
      )?.feedFor,
    ).toBeUndefined();
    expect(session.previous().characters[0].id).toBe(broken.id);
  });
});

describe("повторное ревью 3.3.22 XVIII: RR02 старое Управление мёртвыми", () => {
  function legacyControl(c: Character, animationId: string) {
    const control = controlCast(c, [animationId], "Труп А")!;
    delete control.undeadTargets;
    delete control.targetCount;
    delete control.timingVersion;
    control.maintenance = {
      cost: 1,
      intervalHours: 24,
      failure: "end",
      choice: "ask",
    };
    control.animationEffectId = animationId;
    return control;
  }
  it("явный выбор записи оживления сохраняет одно обязательство и прежний срок", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const control = legacyControl(c, a.id);
    const d = roundtrip(c);
    const importedControl = d.magic.effects.find((x) => x.id === control.id)!;
    expect(importedControl.reviewRequired?.length).toBeGreaterThan(0);
    expect(importedControl.animationEffectId).toBe(a.id);
    expect(advanceTime(d, 24).blocked).toBe(true);
    reviewLegacyEffect(d, control.id, "Рефери подтвердил связь с А", {
      kind: "condition",
      onsetHour: 0,
      nextDueHour: 24,
      animationIds: [a.id],
    });
    expect(importedControl.undeadTargets).toHaveLength(1);
    expect(importedControl.undeadTargets![0].animationEffectId).toBe(a.id);
    expect(importedControl.nextDueHour).toBe(24);
    expect(importedControl.maintenance).toMatchObject({
      cost: 1,
      intervalHours: 24,
    });
    expect(importedControl.animationEffectId).toBeUndefined();
    const reopened = roundtrip(d);
    const reopenedControl = reopened.magic.effects.find(
      (x) => x.id === control.id,
    )!;
    expect(reopenedControl.undeadTargets).toHaveLength(1);
    expect(reopenedControl.undeadTargets![0]).toMatchObject({
      animationEffectId: a.id,
      nextDueHour: 24,
    });
    expect(reopenedControl.nextDueHour).toBe(24);
    const f = formula("Управление мёртвыми", "dark");
    if (!reopened.magic.known.includes(f.id)) reopened.magic.known.push(f.id);
    const effectsBefore = reopened.magic.effects.length;
    startCast(reopened, f.id, f.modes[0].cost, "", "А", undefined, "", 1, [
      a.id,
    ]);
    finish(reopened);
    expect(reopened.magic.effects).toHaveLength(effectsBefore);
    planMaintenance(reopened, control.id, "continue");
    const before = reopened.magic.strain;
    advanceTime(reopened, 24);
    expect(reopened.magic.strain).toBe(before + 1);
    endMagicEffect(reopened, a.id, "Рассеивание магии");
    expect(reopenedControl.active).toBe(false);
    expect(reopenedControl.result).toBe("Прекращено оживление");
  });
  it("прежняя подсказка может быть ошибочной; выбирается подтверждённая запись", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const b = animation(c, "Труп Б");
    const control = legacyControl(c, b.id);
    const d = roundtrip(c);
    reviewLegacyEffect(d, control.id, "Связь с А подтверждена отдельно", {
      kind: "condition",
      onsetHour: 0,
      nextDueHour: 24,
      animationIds: [a.id],
    });
    const reviewed = d.magic.effects.find((x) => x.id === control.id)!;
    expect(reviewed.undeadTargets).toHaveLength(1);
    expect(reviewed.undeadTargets![0].animationEffectId).toBe(a.id);
    endMagicEffect(d, b.id, "Рассеивание магии");
    expect(reviewed.active).toBe(true);
    endMagicEffect(d, a.id, "Рассеивание магии");
    expect(reviewed.active).toBe(false);
  });
  it("уточнение целей не подтверждает успех ожидающего результата", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const f = formula("Управление мёртвыми", "dark");
    c.magic.known.push(f.id);
    startCast(c, f.id, f.modes[0].cost, "", "А", undefined, "", 1, [a.id]);
    finish(c);
    const pending = c.magic.effects.at(-1)!;
    expect(pending.status).toBe("pending");
    delete pending.undeadTargets;
    delete pending.targetCount;
    delete pending.timingVersion;
    pending.animationEffectId = a.id;
    const d = roundtrip(c);
    const control = d.magic.effects.find((x) => x.id === pending.id)!;
    reviewLegacyEffect(d, pending.id, "Цели уточнены, успех ещё не подтверждён", {
      kind: "condition",
      onsetHour: 0,
      nextDueHour: 24,
      animationIds: [a.id],
    });
    expect(control.status).toBe("pending");
    expect(control.active).toBe(false);
    expect(control.undeadTargets).toHaveLength(1);
    resolveMagicEffect(d, control.id, true, "Подтверждено Рефери");
    expect(control.status).toBe("active");
    expect(control.active).toBe(true);
  });
  it("завершение записи-подсказки до уточнения не завершает контроль", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const b = animation(c, "Труп Б");
    const hintControl = legacyControl(c, b.id);
    const d = roundtrip(c);
    const control = d.magic.effects.find((x) => x.id === hintControl.id)!;
    expect(control.reviewRequired?.length).toBeGreaterThan(0);
    endMagicEffect(d, b.id, "Рассеивание магии");
    expect(control.active).toBe(true);
    expect(control.status).toBe("active");
    expect(control.reviewRequired?.length).toBeGreaterThan(0);
    expect(control.animationEffectId).toBe(b.id);
    endMagicEffect(d, a.id, "Рассеивание магии");
    expect(control.active).toBe(true);
  });
  it("импорт не допускает живой контроль над неразрешённым оживлением, а провал снимает связь", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const control = controlCast(c, [a.id], "А")!;
    const raw = JSON.parse(exportCharacter(c));
    const rawAnimation = raw.character.magic.effects.find(
      (x: { id: string }) => x.id === a.id,
    );
    rawAnimation.status = "pending";
    rawAnimation.active = false;
    expect(() => validateCharacter(raw.character)).toThrow(
      /завершённое или неразрешённое/,
    );
    a.status = "pending";
    a.active = false;
    resolveMagicEffect(c, a.id, false, "Спасбросок успешен");
    expect(a.status).toBe("resisted");
    expect(control.active).toBe(false);
    expect(control.status).toBe("ended");
    expect(control.undeadTargets).toEqual([]);
  });
  it("провал ожидающего контроля очищает цели, а pending не становится активным при импорте", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const f = formula("Управление мёртвыми", "dark");
    c.magic.known.push(f.id);
    startCast(c, f.id, f.modes[0].cost, "", "А", undefined, "", 1, [a.id]);
    finish(c);
    const failed = c.magic.effects.at(-1)!;
    expect(failed.status).toBe("pending");
    expect(failed.undeadTargets).toHaveLength(1);
    resolveMagicEffect(c, failed.id, false, "Не подействовало");
    expect(failed.status).toBe("resisted");
    expect(failed.active).toBe(false);
    expect(failed.undeadTargets).toEqual([]);
    expect(failed.targetCount).toBeUndefined();
    expect(failed.maintenance?.cost).toBe(0);

    const c2 = darkCaster();
    const a2 = animation(c2, "Труп А");
    const f2 = formula("Управление мёртвыми", "dark");
    c2.magic.known.push(f2.id);
    startCast(c2, f2.id, f2.modes[0].cost, "", "А", undefined, "", 1, [a2.id]);
    finish(c2);
    const pending = c2.magic.effects.at(-1)!;
    const raw = JSON.parse(exportCharacter(c2));
    const rawControl = raw.character.magic.effects.find(
      (x: { id: string }) => x.id === pending.id,
    );
    rawControl.maintenance.pending = true;
    const imported = validateCharacter(raw.character);
    const importedControl = imported.magic.effects.find(
      (x) => x.id === pending.id,
    )!;
    expect(importedControl.status).toBe("pending");
    expect(importedControl.active).toBe(false);
    expect(importedControl.maintenance?.pending).toBe(false);
  });
  it("отклоняет дублирующиеся, завершённые и уже подчинённые записи оживления", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const b = animation(c, "Труп Б");
    const hintControl = legacyControl(c, a.id);
    const d = roundtrip(c);
    expect(() =>
      reviewLegacyEffect(d, hintControl.id, "Дубль", {
        kind: "condition",
        onsetHour: 0,
        nextDueHour: 24,
        animationIds: [a.id, a.id],
      }),
    ).toThrow(/повторно/);
    endMagicEffect(d, b.id, "Рассеивание магии");
    expect(() =>
      reviewLegacyEffect(d, hintControl.id, "Завершено", {
        kind: "condition",
        onsetHour: 0,
        nextDueHour: 24,
        animationIds: [b.id],
      }),
    ).toThrow(/завершено/);

    const c2 = darkCaster();
    const a2 = animation(c2, "Труп А");
    const legacy = legacyControl(c2, a2.id);
    controlCast(c2, [a2.id], "Другой контроль");
    const d2 = roundtrip(c2);
    expect(() =>
      reviewLegacyEffect(d2, legacy.id, "Уже подчинено", {
        kind: "condition",
        onsetHour: 0,
        nextDueHour: 24,
        animationIds: [a2.id],
      }),
    ).toThrow(/другим контролем/);
  });
  it("форма уточнения показывает записи оживления и подсказку прежней связи", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const control = legacyControl(c, a.id);
    const d = roundtrip(c);
    const html = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c: d,
        change: () => {},
        notice: () => {},
      }),
    );
    expect(html).toContain("прежняя подсказка");
    expect(html).toContain("Труп А");
    expect(html).toContain("Уточнить старое воздействие");
    expect(html).toContain("Выберите конкретные записи «Оживления мёртвых»");
    expect(control.id).toBeTruthy();
  });
});

describe("повторное ревью 3.3.22 XVIII: RR03 цели с отдельными сроками", () => {
  function twoTargetsDue() {
    const c = darkCaster();
    const control = controlCast(c, [], "Мертвец", 1)!;
    advanceTime(c, 12);
    setUndeadControlCount(c, control.id, 2);
    expect(
      control.undeadTargets!.map((x) => x.nextDueHour).sort((a, b) => a - b),
    ).toEqual([24, 36]);
    advanceTime(c, 12);
    expect(c.magic.timeHours).toBe(24);
    return { c, control };
  }
  it("показывает стоимость ближайшего платежа и не снимает вторую цель при оплате", () => {
    const { c, control } = twoTargetsDue();
    expect(control.status).toBe("due");
    expect(maintenanceCost(c, control)).toBe(2);
    expect(maintenanceDueCost(c, control)).toBe(1);
    expect(maintenanceNextCost(c, control)).toBe(1);
    const html = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c,
        change: () => {},
        notice: () => {},
      }),
    );
    expect(html).toContain("Сумма ближайшего платежа: 1 Напряжение");
    const before = c.magic.strain;
    expect(payMaintenance(c, control.id)).toBe(true);
    expect(c.magic.strain).toBe(before + 1);
    expect(control.active).toBe(true);
    expect(control.status).toBe("active");
    expect(
      control.undeadTargets!.map((x) => x.nextDueHour).sort((a, b) => a - b),
    ).toEqual([36, 48]);
    expect(control.nextDueHour).toBe(36);
  });
  it("отказ в час 24 снимает только цель со сроком 24, сохраняя срок 36", () => {
    const { c, control } = twoTargetsDue();
    const reopened = roundtrip(c);
    const reopenedControl = reopened.magic.effects.find(
      (x) => x.id === control.id,
    )!;
    expect(reopenedControl.status).toBe("due");
    declineMaintenance(reopened, reopenedControl.id);
    expect(reopenedControl.active).toBe(true);
    expect(reopenedControl.status).toBe("active");
    expect(reopenedControl.maintenance?.pending).toBe(false);
    expect(reopenedControl.undeadTargets).toHaveLength(1);
    expect(reopenedControl.undeadTargets![0].nextDueHour).toBe(36);
    expect(reopenedControl.nextDueHour).toBe(36);
  });
  it("нехватка Напряжения снимает только просроченную цель, а не весь контроль", () => {
    const { c, control } = twoTargetsDue();
    c.magic.strain = strainLimit(c);
    expect(payMaintenance(c, control.id)).toBe(false);
    expect(control.active).toBe(true);
    expect(control.status).toBe("active");
    expect(control.maintenance?.pending).toBe(false);
    expect(control.undeadTargets).toHaveLength(1);
    expect(control.undeadTargets![0].nextDueHour).toBe(36);
    expect(control.nextDueHour).toBe(36);
    expect(control.maintenance?.cost).toBe(1);
  });
  it("отказ при единственной цели и полное прекращение Чар завершают контроль", () => {
    const c = darkCaster();
    const single = controlCast(c, [], "Мертвец", 1)!;
    advanceTime(c, 24);
    expect(single.status).toBe("due");
    declineMaintenance(c, single.id);
    expect(single.active).toBe(false);
    expect(single.status).toBe("ended");
    expect(single.targetCount).toBeUndefined();
    expect(single.maintenance?.cost).toBe(0);
    const c2 = darkCaster();
    const both = controlCast(c2, [], "Кладбище", 2)!;
    endMagicEffect(c2, both.id, "Рассеивание магии");
    expect(both.active).toBe(false);
    expect(both.status).toBe("ended");
    expect(both.undeadTargets).toEqual([]);
  });
  it("уменьшение числа целей в срок оплаты снимает ложное ожидание", () => {
    const c = darkCaster();
    const control = controlCast(c, [], "Мертвец", 1)!;
    advanceTime(c, 12);
    setUndeadControlCount(c, control.id, 2);
    advanceTime(c, 12);
    expect(c.magic.timeHours).toBe(24);
    expect(control.status).toBe("due");
    expect(payMaintenance(c, control.id)).toBe(true);
    advanceTime(c, 12);
    expect(c.magic.timeHours).toBe(36);
    expect(control.status).toBe("due");
    setUndeadControlCount(c, control.id, 1);
    expect(control.undeadTargets).toHaveLength(1);
    expect(control.undeadTargets![0].nextDueHour).toBe(48);
    expect(control.status).toBe("active");
    expect(control.active).toBe(true);
    expect(control.maintenance?.pending).toBe(false);
    expect(control.nextDueHour).toBe(48);
    expect(advanceTime(c, 1).blocked).toBe(false);
  });
  it("снятие последней цели очищает завершённый контроль и переживает roundtrip", () => {
    const c = darkCaster();
    const control = controlCast(c, [], "Мертвец", 1)!;
    releaseUndeadTarget(c, control.id, control.undeadTargets![0].id);
    expect(control.undeadTargets).toEqual([]);
    expect(control.targetCount).toBeUndefined();
    expect(control.maintenance?.cost).toBe(0);
    const restored = roundtrip(c).magic.effects.find(
      (x) => x.id === control.id,
    )!;
    expect(restored.undeadTargets).toEqual([]);
    expect(restored.targetCount).toBeUndefined();
    expect(restored.maintenance?.cost).toBe(0);
    const c2 = darkCaster();
    const cleared = controlCast(c2, [], "Двое", 2)!;
    setUndeadControlCount(c2, cleared.id, 0);
    expect(cleared.undeadTargets).toEqual([]);
    expect(cleared.targetCount).toBeUndefined();
    expect(cleared.maintenance?.cost).toBe(0);
  });
  it("UI: традиционный множитель не создаёт противоречивой суммы поддержания", () => {
    const c = caster(100);
    c.magic.path = "light";
    const f = formula("Ветер", "special");
    c.magic.known.push(f.id);
    startCast(c, f.id, f.modes[0].cost, "", "Паруса", "sails");
    finish(c);
    const effect = c.magic.effects.at(-1)!;
    resolveMagicEffect(c, effect.id, true);
    expect(maintenanceCost(c, effect)).toBe(2);
    const html = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c,
        change: () => {},
        notice: () => {},
      }),
    );
    expect(html).toContain("Поддержание: 2 Напряжения за каждый последующий час");
    expect(html).not.toContain("Сумма ближайшего платежа");
  });
});

describe("повторное ревью 3.3.22 XVIII: RR04–RR05 материалы и импорт", () => {
  it("RR04: обычные самоцветы одного носильщика считаются вместе", () => {
    const c = person();
    const turquoise = makeNaturalMaterialItem("бирюза", 6);
    const lazurite = makeNaturalMaterialItem("лазурит", 6);
    c.items.push(turquoise, lazurite);
    expect(inventoryLoad(c).load).toBe(1);
    const more = structuredClone(c);
    more.items.find((x) => x.naturalMaterialId === "лазурит")!.quantity = 7;
    expect(inventoryLoad(more).load).toBe(2);
    const split = structuredClone(c);
    const secondTurquoise = makeNaturalMaterialItem("бирюза", 6);
    split.items = [makeNaturalMaterialItem("бирюза", 6), secondTurquoise];
    expect(inventoryLoad(split).load).toBe(1);
    const differentCarrier = structuredClone(c);
    differentCarrier.companions.push({
      id: "mule",
      name: "Мул",
      kind: "animal",
      capacity: 10,
      speed: 2,
      roundSpeed: 18,
      feed: 2,
      water: 2,
      rider: false,
      passengers: 0,
      coins: { gold: 0, silver: 0, bronze: 0 },
      notes: "",
    });
    differentCarrier.items[1].location = "mule";
    expect(inventoryLoad(differentCarrier, "self").load).toBe(1);
    expect(inventoryLoad(differentCarrier, "mule").load).toBe(1);
    const large = makeNaturalMaterialItem("бирюза", 12);
    large.loadOverride = 2;
    const withLarge = person();
    withLarge.items.push(makeNaturalMaterialItem("бирюза", 12), large);
    expect(inventoryLoad(withLarge).load).toBe(3);
    const restored = roundtrip(withLarge);
    expect(inventoryLoad(restored).load).toBe(3);
  });
  it("RR05: импорт отклоняет иной интервал поддержания Управления мёртвыми", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const control = controlCast(c, [a.id], "А")!;
    expect(control.nextDueHour).toBe(24);
    const valid = JSON.parse(exportCharacter(c));
    expect(validateCharacter(valid.character).magic.effects.at(-1)!.nextDueHour).toBe(24);
    const broken = JSON.parse(exportCharacter(c));
    broken.character.magic.effects.find(
      (e: { id: string }) => e.id === control.id,
    ).maintenance.intervalHours = 1;
    expect(() => validateCharacter(broken.character)).toThrow(/24 часа/);
    expect(() => importJson(JSON.stringify(broken))).toThrow(/24 часа/);
  });
});

describe("повторное ревью 3.3.22 XVIII: RR06 и RR08 источники защиты", () => {
  function patronCaster() {
    const c = caster();
    c.magic.animalPatron = {
      species: "Волк",
      active: true,
      activity: "",
      obligations: "",
      abilities: "",
      call: "",
      loss: "",
      notes: "",
      refereeException: "",
    };
    return c;
  }
  it("RR06: защита от Чар применяется к «Молнии» и «Безумию» по источнику", () => {
    const c = patronCaster();
    expect(savingBonus(c, "lightning")).toEqual({ bonus: 0, immune: false });
    expect(savingBonus(c, "lightning", "other")).toEqual({
      bonus: 0,
      immune: false,
    });
    expect(savingBonus(c, "lightning", "charm")).toEqual({
      bonus: 1,
      immune: false,
    });
    expect(saveContextSources(c, "lightning", "charm").join(" ")).toContain(
      "Покровитель: Волк",
    );
    expect(savingBonus(c, "madness", "other").bonus).toBe(0);
    expect(savingBonus(c, "madness", "charm").bonus).toBe(1);
    expect(specificSavingBonus(c, "lightning").bonus).toBe(0);
    const beetle = makeNaturalMaterialItem("беитириус", 1, true);
    c.items.push(beetle);
    setNaturalMaterialActive(c, beetle.id, true);
    expect(savingBonus(c, "lightning", "charm")).toEqual({
      bonus: 3,
      immune: false,
    });
    expect(saveContextSources(c, "lightning", "charm")).toEqual(
      expect.arrayContaining(["Беитириус", "Покровитель: Волк"]),
    );
    expect(savingBonus(c, "lightning", "other").bonus).toBe(3);
    expect(saveContextSources(c, "lightning", "other")).not.toContain(
      "Покровитель: Волк",
    );
  });
  it("RR08: бирюза остаётся источником невосприимчивости, союз — источником +1", () => {
    const c = patronCaster();
    const turquoise = makeNaturalMaterialItem("бирюза", 1, true);
    c.items.push(turquoise);
    setNaturalMaterialActive(c, turquoise.id, true);
    expect(savingBonus(c, "hatred")).toEqual({ bonus: 1, immune: true });
    expect(saveContextSources(c, "hatred")).toEqual(
      expect.arrayContaining(["Бирюза", "Покровитель: Волк"]),
    );
    expect(activeSaveBonuses(c)).toContainEqual(
      expect.objectContaining({
        context: "hatred",
        bonus: 1,
        immune: true,
        source: expect.stringContaining("Бирюза"),
      }),
    );
    setNaturalMaterialActive(c, turquoise.id, false);
    expect(savingBonus(c, "hatred")).toEqual({ bonus: 1, immune: false });
    expect(saveContextSources(c, "hatred")).not.toContain("Бирюза");
    setNaturalMaterialActive(c, turquoise.id, true);
    c.magic.animalPatron!.active = false;
    expect(savingBonus(c, "hatred")).toEqual({ bonus: 0, immune: true });
    expect(saveContextSources(c, "hatred")).toEqual(["Бирюза"]);
  });
  it("RR06 UI: доступен выбор источника, отдельная частная защита сохраняется", () => {
    const c = patronCaster();
    const html = renderToStaticMarkup(
      createElement(Checks, { c }),
    );
    expect(html).toContain("Источник воздействия");
    expect(html).toContain("Чары");
    expect(html).toContain("Иной источник");
  });
});
