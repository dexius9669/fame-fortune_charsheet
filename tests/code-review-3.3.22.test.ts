import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { person, formula } from "./helpers";
import { caster, cast, charm, finish } from "./viii-1-helpers";
import {
  advanceTime,
  endMagicEffect,
  interruptCast,
  planMaintenance,
  reconcilePreparation,
  releaseUndeadTarget,
  resolveMagicEffect,
  reviewLegacyEffect,
  startCast,
} from "../src/engine/magic";
import {
  assignFeed,
  buyItem,
  consumeSupply,
  equip,
  inventoryLoad,
  makeItem,
  returnPurchase,
  transferItem,
} from "../src/engine/equipment";
import { logistics } from "../src/engine/logistics";
import { weaponUse } from "../src/engine/combat";
import {
  activeNaturalMaterialEffects,
  makeNaturalMaterialItem,
  setNaturalMaterialActive,
} from "../src/engine/natural-materials";
import {
  saveContextSources,
  savingBonus,
  specificSavingBonus,
} from "../src/engine/magic-items";
import { exportCharacter, validateCharacter } from "../src/storage";
import { Armament } from "../src/ui/Armament";
import { Magic } from "../src/ui/Magic";

function controlCast(
  c: ReturnType<typeof caster>,
  animationIds: string[],
  target = "Мертвец",
  targetCount = 1,
) {
  const f = formula("Управление мёртвыми", "dark");
  if (!c.magic.known.includes(f.id)) c.magic.known.push(f.id);
  const before = new Set(c.magic.effects.map((x) => x.id));
  startCast(c, f.id, f.modes[0].cost, "", target, undefined, "", targetCount, animationIds);
  finish(c);
  const created = c.magic.effects.find((x) => !before.has(x.id));
  if (created) resolveMagicEffect(c, created.id, true);
  return created;
}
function darkCaster() {
  const c = caster(100);
  c.magic.path = "dark";
  return c;
}
function animation(c: ReturnType<typeof caster>, target = "Труп") {
  return cast(c, "Оживление мёртвых", "dark", target);
}

describe("код-ревью 3.3.22: управление мёртвыми", () => {
  it("R02: контроль связывается с выбранной записью оживления, а не с последней", () => {
    const c = darkCaster();
    const a = animation(c, "Труп");
    advanceTime(c, 5);
    const b = animation(c, "Труп");
    const control = controlCast(c, [a.id], "Труп")!;
    expect(control.undeadTargets).toHaveLength(1);
    expect(control.undeadTargets![0].animationEffectId).toBe(a.id);
    endMagicEffect(c, b.id, "Рассеивание магии");
    expect(control.active).toBe(true);
    endMagicEffect(c, a.id, "Рассеивание магии");
    expect(control.active).toBe(false);
    expect(control.result).toBe("Прекращено оживление");
  });
  it("R02: прекращение одного оживления убирает только его цель", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    advanceTime(c, 5);
    const b = animation(c, "Труп Б");
    const control = controlCast(c, [a.id, b.id], "Кладбище")!;
    expect(control.undeadTargets).toHaveLength(2);
    planMaintenance(c, control.id, "continue");
    advanceTime(c, 43);
    expect(a.active).toBe(false);
    expect(control.active).toBe(true);
    expect(control.undeadTargets).toHaveLength(1);
    expect(control.undeadTargets![0].animationEffectId).toBe(b.id);
    expect(control.targetCount).toBe(1);
    expect(control.maintenance?.cost).toBe(1);
    advanceTime(c, 5);
    expect(control.active).toBe(false);
    expect(control.result).toBe("Прекращено оживление");
  });
  it("R02: отпускание одной цели не завершает контроль над остальными", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const b = animation(c, "Труп Б");
    const control = controlCast(c, [a.id, b.id], "Кладбище")!;
    const first = control.undeadTargets![0];
    releaseUndeadTarget(c, control.id, first.id);
    expect(control.active).toBe(true);
    expect(control.undeadTargets).toHaveLength(1);
    expect(control.targetCount).toBe(1);
    releaseUndeadTarget(c, control.id, control.undeadTargets![0].id);
    expect(control.active).toBe(false);
    expect(control.result).toBe("Контроль над мертвецами прекращён");
  });
  it("R03: повторное сотворение для той же цели не создаёт второе обязательство", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const control = controlCast(c, [a.id], "А")!;
    planMaintenance(c, control.id, "continue");
    advanceTime(c, 12);
    const beforeStrain = c.magic.strain;
    const duplicate = controlCast(c, [a.id], "А");
    expect(duplicate).toBeUndefined();
    expect(c.magic.strain).toBe(beforeStrain + 3);
    expect(control.undeadTargets).toHaveLength(1);
    expect(control.nextDueHour).toBe(24);
    advanceTime(c, 12);
    expect(c.magic.strain).toBe(beforeStrain + 4);
    advanceTime(c, 12);
    expect(c.magic.strain).toBe(beforeStrain + 4);
    expect(control.nextDueHour).toBe(48);
  });
  it("R03: новая цель в час 12 оплачивается в час 36, прежняя — в час 24", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const controlA = controlCast(c, [a.id], "А")!;
    planMaintenance(c, controlA.id, "continue");
    advanceTime(c, 12);
    const b = animation(c, "Труп Б");
    const controlB = controlCast(c, [a.id, b.id], "А и Б")!;
    expect(controlB).toBeDefined();
    expect(controlB.undeadTargets).toHaveLength(1);
    expect(controlB.undeadTargets![0].animationEffectId).toBe(b.id);
    expect(controlB.nextDueHour).toBe(36);
    planMaintenance(c, controlB.id, "continue");
    const before = c.magic.strain;
    advanceTime(c, 12);
    expect(c.magic.strain).toBe(before + 1);
    expect(controlA.nextDueHour).toBe(48);
    expect(controlB.nextDueHour).toBe(36);
    advanceTime(c, 12);
    expect(c.magic.strain).toBe(before + 2);
    expect(controlB.nextDueHour).toBe(60);
  });
  it("R09: стоимость выводится из подтверждённых целей; противоречивая старая запись требует уточнения", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const control = controlCast(c, [a.id], "А")!;
    const raw = JSON.parse(exportCharacter(c));
    const rawControl = raw.character.magic.effects.find(
      (e: { id: string }) => e.id === control.id,
    );
    rawControl.targetCount = 3;
    rawControl.maintenance.cost = 1;
    const tampered = validateCharacter(raw.character);
    const fixed = tampered.magic.effects.find((e) => e.id === control.id)!;
    expect(fixed.targetCount).toBe(1);
    expect(fixed.maintenance?.cost).toBe(1);
    planMaintenance(tampered, fixed.id, "continue");
    const strain = tampered.magic.strain;
    advanceTime(tampered, 24);
    expect(tampered.magic.strain).toBe(strain + 1);

    const legacyRaw = JSON.parse(exportCharacter(c));
    const legacyControl = legacyRaw.character.magic.effects.find(
      (e: { id: string }) => e.id === control.id,
    );
    delete legacyControl.undeadTargets;
    legacyControl.targetCount = 3;
    legacyControl.maintenance.cost = 1;
    const legacy = validateCharacter(legacyRaw.character);
    const le = legacy.magic.effects.find((e) => e.id === control.id)!;
    expect(le.reviewRequired?.length).toBeGreaterThan(0);
    const before = legacy.magic.strain;
    const advanced = advanceTime(legacy, 24);
    expect(advanced.blocked).toBe(true);
    expect(legacy.magic.strain).toBe(before);
    reviewLegacyEffect(legacy, le.id, "Уточнено Рефери", {
      kind: "condition",
      onsetHour: 0,
      nextDueHour: 24,
      undeadCount: 2,
    });
    expect(le.undeadTargets).toHaveLength(2);
    expect(le.maintenance?.cost).toBe(2);
    expect(le.reviewRequired).toEqual([]);
  });
  it("M1/M6: живой контроль без поддержания, с завершённым оживлением или дублем отклоняется", () => {
    const c = darkCaster();
    const a = animation(c, "Труп А");
    const control = controlCast(c, [a.id], "А")!;
    const raw = () => JSON.parse(exportCharacter(c)).character;
    const withoutMaintenance = raw();
    delete withoutMaintenance.magic.effects.find(
      (e: { id: string }) => e.id === control.id,
    ).maintenance;
    expect(() => validateCharacter(withoutMaintenance)).toThrow(/поддержание/);

    const endedAnimation = raw();
    const animationRaw = endedAnimation.magic.effects.find(
      (e: { id: string }) => e.id === a.id,
    );
    animationRaw.active = false;
    animationRaw.status = "ended";
    expect(() => validateCharacter(endedAnimation)).toThrow(/завершённое/);

    const duplicated = raw();
    const controlRaw = duplicated.magic.effects.find(
      (e: { id: string }) => e.id === control.id,
    );
    duplicated.magic.effects.push({
      ...structuredClone(controlRaw),
      id: "second-control",
    });
    expect(() => validateCharacter(duplicated)).toThrow(/несколькими/);
  });
});

describe("код-ревью 3.3.22: фураж и нагрузка", () => {
  it("R04: купленный фураж назначается животному без новой вещи и даёт дни", () => {
    const c = person();
    c.money.gold = 10;
    buyItem(c, "warhorse");
    const horse = c.companions[0];
    buyItem(c, "fodder", 4, horse.id);
    const fodder = c.items.find((x) => x.catalogId === "fodder")!;
    expect(fodder.quantity).toBe(4);
    expect(logistics(c).consumers.find((x) => x.id === horse.id)?.foodDays).toBe(0);
    const countBefore = c.items.length;
    assignFeed(c, fodder.id, horse.id);
    expect(c.items.length).toBe(countBefore);
    expect(fodder.feedFor).toBe(horse.id);
    expect(logistics(c).consumers.find((x) => x.id === horse.id)?.foodDays).toBe(2);
  });
  it("R04: один запас распределяется между двумя животными и считается один раз", () => {
    const c = person();
    c.money.gold = 20;
    buyItem(c, "warhorse", 2);
    const [horse1, horse2] = c.companions;
    buyItem(c, "fodder", 4, "self");
    const fodder = c.items.find((x) => x.catalogId === "fodder")!;
    const partId = assignFeed(c, fodder.id, horse1.id, 2);
    assignFeed(c, fodder.id, horse2.id);
    const part = c.items.find((x) => x.id === partId)!;
    expect(part.feedFor).toBe(horse1.id);
    expect(fodder.feedFor).toBe(horse2.id);
    const consumers = logistics(c).consumers;
    expect(consumers.find((x) => x.id === horse1.id)?.foodDays).toBe(1);
    expect(consumers.find((x) => x.id === horse2.id)?.foodDays).toBe(1);
    transferItem(c, part.id, 2, "stashed");
    expect(part.feedFor).toBe(horse1.id);
    expect(logistics(c).consumers.find((x) => x.id === horse1.id)?.foodDays).toBe(0);
    transferItem(c, part.id, 2, "self");
    expect(logistics(c).consumers.find((x) => x.id === horse1.id)?.foodDays).toBe(1);
    horse1.presence = "camp";
    expect(logistics(c).consumers.find((x) => x.id === horse1.id)).toBeUndefined();
    horse1.presence = "party";
    expect(logistics(c).consumers.find((x) => x.id === horse1.id)?.foodDays).toBe(1);
    consumeSupply(c, part.id);
    expect(part.quantity).toBe(1);
    expect(logistics(c).consumers.find((x) => x.id === horse1.id)?.foodDays).toBe(0);
  });
  it("R04: возврат покупки убирает назначенный фураж", () => {
    const c = person();
    c.money.gold = 10;
    buyItem(c, "warhorse");
    const horse = c.companions[0];
    const fodderId = buyItem(c, "fodder", 2, horse.id);
    assignFeed(c, fodderId, horse.id);
    returnPurchase(c, fodderId);
    expect(c.items.some((x) => x.id === fodderId)).toBe(false);
  });
  it("m2: назначение корма проверяется при импорте", () => {
    const c = person();
    c.money.gold = 10;
    buyItem(c, "warhorse");
    const horse = c.companions[0];
    const ration = makeItem("ration");
    ration.feedFor = horse.id;
    c.items.push(ration);
    expect(() =>
      validateCharacter(JSON.parse(exportCharacter(c)).character),
    ).toThrow(/фуража/);
    const c2 = person();
    c2.money.gold = 10;
    buyItem(c2, "warhorse");
    const horse2 = c2.companions[0];
    const fodderId = buyItem(c2, "fodder", 2, horse2.id);
    assignFeed(c2, fodderId, horse2.id);
    const broken = JSON.parse(exportCharacter(c2));
    broken.character.items.find(
      (x: { id: string }) => x.id === fodderId,
    ).feedFor = "missing-animal";
    const warnings: string[] = [];
    const repaired = validateCharacter(broken.character, warnings);
    expect(
      repaired.items.find((x) => x.id === fodderId)?.feedFor,
    ).toBeUndefined();
    expect(warnings.join(" ")).toMatch(/Потеряна связь корма/);
    expect(repaired.items.find((x) => x.id === fodderId)?.quantity).toBe(2);
  });
  it("R10: обычные самоцветы считают начатые 12, остальные материалы требуют оценки", () => {
    for (const [quantity, load] of [
      [1, 1],
      [12, 1],
      [13, 2],
    ] as const) {
      const c = person();
      c.items.push(makeNaturalMaterialItem("бирюза", quantity));
      const result = inventoryLoad(c);
      expect(result.load, String(quantity)).toBe(load);
      expect(result.unknown).toEqual([]);
    }
    const c = person();
    c.items.push(makeNaturalMaterialItem("белена", 13));
    expect(inventoryLoad(c).unknown.length).toBeGreaterThan(0);
    const large = makeNaturalMaterialItem("бирюза", 12);
    large.loadOverride = 2;
    c.items.push(large);
    expect(inventoryLoad(c).load).toBe(2);
  });
});

describe("код-ревью 3.3.22: оружие и магия", () => {
  it("R05: посвящение каждого оружия считается отдельно по его предмету", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.strength = 7;
    const s1 = makeItem("shortsword"),
      s2 = makeItem("shortsword"),
      plain = makeItem("shortsword");
    for (const s of [s1, s2, plain]) {
      s.magic.enchanted = true;
      s.magic.B = 2;
      c.items.push(s);
    }
    s1.magic.dedicationTarget = "Тролли";
    s2.magic.dedicationTarget = "Гоблины";
    expect(weaponUse(c, s1, { dedication: "favored" }).profile.wounds).toBe(5);
    expect(weaponUse(c, s2, { dedication: "other" }).profile.wounds).toBe(2);
    expect(weaponUse(c, s2, { dedication: "favored" }).profile.wounds).toBe(5);
    expect(weaponUse(c, s1, { dedication: "other" }).profile.wounds).toBe(2);
    expect(weaponUse(c, plain, { dedication: "favored" }).profile.wounds).toBe(3);
  });
  it("UI: поля контекста не показываются для обычного кинжала", () => {
    const c = person();
    c.items.push(makeItem("dagger"));
    const html = renderToStaticMarkup(
      createElement(Armament, { c, change: () => {}, notice: () => {} }),
    );
    expect(html).not.toContain("Доспех цели для профиля атаки");
    expect(html).not.toContain("Контекст посвящения оружия");
    expect(html).not.toContain("Посвящение оружия для этой строки");
    expect(html).not.toContain("Доспех цели для условного тяжёлого пробития");
    expect(html).toContain("Ситуативные варианты защиты");
  });
  it("UI R08: персонаж с одним искусством фэйри может внести исключение Рефери", () => {
    const c = person();
    c.mode = "campaign";
    c.magic.arts = [
      { id: "fae", initialLimit: 10, acquiredMind: 10, at: "Тест" },
    ];
    const html = renderToStaticMarkup(
      createElement(Magic, { c, change: () => {}, notice: () => {} }),
    );
    expect(html).toContain("Покровители животных");
    expect(html).toContain("Исключение Рефери");
  });
  it("R06: лисья шкура запрещает Песни и словесные Чары, но не все Руны", () => {
    const c = caster(40);
    c.magic.path = "light";
    c.magic.arts.push({
      id: "fae",
      initialLimit: 40,
      acquiredMind: 12,
      at: "Тест",
    });
    const song = formula("Песня Щита", "song");
    const rune = formula("Руна Перехода", "rune");
    const common = formula("Зрение Мага", "common");
    c.magic.known.push(song.id, rune.id, common.id);
    const pelt = makeNaturalMaterialItem("лисья-шкура", 1, true);
    c.items.push(pelt);
    setNaturalMaterialActive(c, pelt.id, true);
    expect(() => startCast(c, song.id, song.modes[0].cost)).toThrow(
      /Лисья шкура/,
    );
    expect(() => startCast(c, common.id, common.modes[0].cost)).toThrow(
      /требующие слов/,
    );
    expect(c.magic.strain).toBe(0);
    expect(c.magic.preparation).toBeNull();
    expect(() => startCast(c, rune.id, rune.modes[0].cost)).not.toThrow();
    expect(c.magic.preparation?.state).toBe("preparing");
    interruptCast(c, "voluntary");
    setNaturalMaterialActive(c, pelt.id, false);
    expect(() => startCast(c, common.id, common.modes[0].cost)).not.toThrow();
    const spent = c.magic.strain;
    setNaturalMaterialActive(c, pelt.id, true);
    reconcilePreparation(c);
    expect(c.magic.preparation?.state).toBe("interrupted");
    expect(c.magic.preparation?.reason).toBe("blocked-condition");
    expect(c.magic.strain).toBe(spent);
    setNaturalMaterialActive(c, pelt.id, false);
    expect(() => startCast(c, common.id, common.modes[0].cost)).not.toThrow();
  });
  it("R07: белый кремень защищает от прикосновения/одержимости, а не от похищения души", () => {
    const c = person();
    c.mode = "campaign";
    const flint = makeNaturalMaterialItem("белый-кремень", 1, true);
    c.items.push(flint);
    setNaturalMaterialActive(c, flint.id, true);
    expect(savingBonus(c, "possession")).toEqual({ bonus: 0, immune: true });
    expect(savingBonus(c, "soul")).toEqual({ bonus: 0, immune: false });
    expect(activeNaturalMaterialEffects(c)[0].summary).toMatch(
      /астральных.*эдимму/,
    );
    expect(saveContextSources(c, "possession")).toContain("Белый кремень");
    expect(saveContextSources(c, "soul")).not.toContain("Белый кремень");
    const air = charm("Воздух");
    c.items.push(air);
    equip(c, air.id, true);
    expect(savingBonus(c, "soul")).toEqual({ bonus: 0, immune: true });
    expect(savingBonus(c, "possession").immune).toBe(true);
  });
  it("R11: ситуативный спасбросок против Очарования учитывает общую защиту от Чар", () => {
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
    expect(savingBonus(c, "magic").bonus).toBe(1);
    expect(savingBonus(c, "enchantment").bonus).toBe(1);
    expect(savingBonus(c, "hatred").bonus).toBe(1);
    expect(savingBonus(c, "poison").bonus).toBe(0);
    expect(savingBonus(c, "general").bonus).toBe(0);
    expect(specificSavingBonus(c, "enchantment").bonus).toBe(0);
    const pelt = makeNaturalMaterialItem("лисья-шкура", 1, true);
    c.items.push(pelt);
    setNaturalMaterialActive(c, pelt.id, true);
    expect(savingBonus(c, "enchantment").bonus).toBe(2);
  });
});
