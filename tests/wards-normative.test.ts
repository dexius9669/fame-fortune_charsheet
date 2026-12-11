import { describe, expect, it } from "vitest";
import { amuletOracle, talismanOracle } from "./fixtures/ward-oracle";
import { charm, caster, finish } from "./viii-1-helpers";
import { person, formula } from "./helpers";
import {
  equip,
  defense,
  makeItem,
  transferItem,
} from "../src/engine/equipment";
import {
  amuletActions,
  itemProperties,
  linkedItemDescription,
  savingBonus,
  type SaveContext,
} from "../src/engine/magic-items";
import {
  activateTalisman,
  resolveMagicEffect,
  recordEmeraldProfit,
  advanceTime,
  startCast,
  interruptCast,
  itemPool,
  assistanceAvailable,
  rest,
  beginEncounter,
  endEncounter,
  applyAmuletProperty,
  strainLimit,
} from "../src/engine/magic";
import { effectiveScores } from "../src/engine/core";
import { exportCharacter, importJson } from "../src/storage";
const contexts: SaveContext[] = [
  "general",
  "magic",
  "dark-disaster",
  "lightning",
  "weather",
  "poison",
  "curse",
  "soul",
  "fear",
  "madness",
  "illusion",
];
describe.each(amuletOracle)("независимый оракул амулета $name", (row) => {
  it("правильные действия, числовые бонусы, иммунитеты и полные ручные условия", () => {
    const c = person(),
      item = charm(row.name);
    c.mode = "campaign";
    c.items.push(item);
    equip(c, item.id, true);
    expect(amuletActions(c, item).map((x) => x.id)).toEqual(row.actions);
    expect(amuletActions(caster(), item).map((x) => x.id)).toEqual(row.caster);
    for (const text of row.text)
      expect(linkedItemDescription(item).toLocaleLowerCase("ru")).toContain(
        text.toLocaleLowerCase("ru"),
      );
    const expected = row.saves as Record<string, number>;
    for (const context of contexts) {
      expect(savingBonus(c, context).bonus, context).toBe(
        expected[context] ?? expected.general ?? 0,
      );
      expect(savingBonus(c, context).immune, context).toBe(
        "immune" in row && row.immune === context,
      );
    }
    equip(c, item.id, false);
    for (const context of contexts)
      expect(savingBonus(c, context)).toEqual({ bonus: 0, immune: false });
    // Merely carrying one never applies bonuses, even on a different carrier.
    transferItem(c, item.id, 1, "stashed");
    expect(effectiveScores(c)).toEqual(c.traits.base);
  });
});
describe.each(talismanOracle)("независимый оракул талисмана $name", (row) => {
  it("обычный носитель и Заклинатель получают точный набор альтернатив", () => {
    expect(itemProperties(person(), charm(row.name)).map((x) => x.id)).toEqual(
      row.ordinary,
    );
    expect(itemProperties(caster(), charm(row.name)).map((x) => x.id)).toEqual(
      row.caster,
    );
    for (const text of row.text)
      expect(
        linkedItemDescription(charm(row.name)).toLocaleLowerCase("ru"),
      ).toContain(text.toLocaleLowerCase("ru"));
  });
  for (const mode of row.modes)
    it(`${mode.id}: стоимость, подготовка, независимый срок и действительное истечение`, () => {
      const c = caster(),
        item = charm(row.name);
      c.items.push(item);
      const before = effectiveScores(c);
      activateTalisman(c, item.id, mode.id, false, "Проверяемая цель");
      expect(c.magic.preparation?.rounds).toBe(3);
      expect(c.magic.strain).toBe(0);
      finish(c);
      const e = c.magic.effects.at(-1)!;
      expect(e.status).toBe(mode.pending ? "pending" : "active");
      expect(e.durationKind).toBe(mode.kind);
      expect(e.remaining).toBe("amount" in mode ? mode.amount : undefined);
      if (mode.pending) {
        expect(e.active).toBe(false);
        if (mode.id === "profit")
          recordEmeraldProfit(c, e.id, 0, "Результат разрешён Рефери");
        else resolveMagicEffect(c, e.id, true, "Результат разрешён Рефери");
      }
      if ("amount" in mode) {
        const hours =
          mode.amount *
          (mode.kind === "rounds"
            ? 1 / 600
            : mode.kind === "minutes"
              ? 1 / 60
              : 1);
        advanceTime(c, hours - 1 / 600);
        expect(e.active).toBe(true);
        advanceTime(c, 1 / 600);
        expect(e.active).toBe(false);
        expect(item.magic.activeMode).toBe("");
        expect(effectiveScores(c)).toEqual(before);
      } else if (mode.kind === "instant") expect(e.active).toBe(false);
      expect(importJson(exportCharacter(c)).characters[0]).toEqual(c);
    });
});
it("Колокольчики: +2 БЗ только против физических атак владеющего магией, бонус снимается", () => {
  const c = person(),
    item = charm("Колокольчики"),
    armor = makeItem("armor-medium");
  c.items.push(item, armor);
  equip(c, item.id, true);
  equip(c, armor.id, true);
  expect(defense(c, "melee", "", false).modifier).toBe(2);
  expect(defense(c, "melee", "", true).modifier).toBe(4);
  expect(defense(c, "special-piercing", "", true).right).toBe(false);
  expect(savingBonus(c, "poison").bonus).toBe(0);
  equip(c, item.id, false);
  expect(defense(c, "melee", "", true).modifier).toBe(2);
  expect(savingBonus(c, "magic").bonus).toBe(0);
});
it.each([
  ["Пепел", 7, 9],
  ["Пепел", 11, 14],
  ["Ворон", 7, 9],
  ["Ворон", 11, 14],
] as const)("%s: %s → %s независимо от каталога", (name, base, expected) => {
  const c = person(),
    item = charm(name);
  c.traits.base.strength = base;
  c.traits.base.mind = base;
  c.items.push(item);
  equip(c, item.id, true);
  expect(effectiveScores(c)[name === "Пепел" ? "strength" : "mind"]).toBe(
    expected,
  );
  equip(c, item.id, false);
  expect(effectiveScores(c)[name === "Пепел" ? "strength" : "mind"]).toBe(base);
});
it("Жёлудь: БЗ без доспеха, точная прибавка +1, после снятия нет права", () => {
  const c = person(),
    item = charm("Жёлудь");
  c.items.push(item);
  equip(c, item.id, true);
  expect(defense(c).right).toBe(true);
  expect(defense(c).modifier).toBe(1);
  equip(c, item.id, false);
  expect(defense(c).right).toBe(false);
});
it("Бык: +1 только против бурь и только три раунда", () => {
  const c = person(),
    item = charm("Бык");
  c.items.push(item);
  equip(c, item.id, true);
  expect(savingBonus(c, "weather").bonus).toBe(0);
  activateTalisman(c, item.id, "strength");
  finish(c);
  expect(effectiveScores(c).strength).toBe(14);
  expect(savingBonus(c, "weather").bonus).toBe(1);
  expect(savingBonus(c, "general").bonus).toBe(0);
  advanceTime(c, 3 / 600);
  expect(savingBonus(c, "weather").bonus).toBe(0);
  expect(effectiveScores(c).strength).toBe(7);
});
it.each(["Алмаз", "Аметист"])(
  "%s: старый неопределённый контекст, затем две схватки",
  (name) => {
    const c = person(),
      item = charm(name);
    c.items.push(item);
    delete c.combat.inEncounter;
    const mode = name === "Алмаз" ? "protection" : "reaction";
    expect(() => activateTalisman(c, item.id, mode)).toThrow(/контекст/);
    c.combat.inEncounter = false;
    for (let turn = 0; turn < 3; turn++) {
      if (turn) beginEncounter(c);
      activateTalisman(c, item.id, mode);
      finish(c);
      const e = c.magic.effects.at(-1)!;
      if (e.status === "pending") resolveMagicEffect(c, e.id, true);
      if (!turn) {
        advanceTime(c, 1 / 60);
        expect(e.active).toBe(false);
      } else {
        advanceTime(c, 1 / 60);
        expect(e.active).toBe(true);
        endEncounter(c);
        expect(e.active).toBe(false);
      }
    }
    expect(
      importJson(exportCharacter(c)).characters[0].combat.inEncounter,
    ).toBe(false);
  },
);
it("Жёлтый: собственный срок не становится универсальной минутой; ранения и Напряжение сохраняются", () => {
  const c = caster(3),
    item = charm("Жёлтый");
  c.items.push(item);
  activateTalisman(c, item.id, "yellow");
  finish(c);
  expect(strainLimit(c)).toBe(5);
  expect(itemPool(c, item)).toBe(3);
  advanceTime(c, 1 / 60);
  expect(effectiveScores(c).strength).toBe(12);
  c.magic.strain = 4;
  c.vitals.wounds = 1;
  endEncounter(c);
  expect(effectiveScores(c).strength).toBe(7);
  expect(c.magic.strain).toBe(4);
  expect(c.vitals.wounds).toBe(1);
});
it.each([
  [3, 1, 8, 1, 2],
  [6, 2, 9, 1, 3],
  [11, 3, 10, 2, 6],
] as const)(
  "отдельные запасы при Пределе %s: Волосы %s, Лотос %s, Жемчужина %s, меч %s",
  (limit, hair, lotus, pearl, sword) => {
    const c = caster(limit);
    for (const [name, value] of [
      ["Волосы", hair],
      ["Лотос", lotus],
      ["Жемчужина", pearl],
    ] as const) {
      const item = charm(name);
      c.items.push(item);
      equip(c, item.id, true);
      expect(itemPool(c, item)).toBe(value);
    }
    const item = makeItem("shortsword");
    item.magic.gift = "Меч заклинаний";
    c.items.push(item);
    expect(itemPool(c, item)).toBe(sword);
  },
);
for (const name of [
  "Волосы",
  "Лотос",
  "Жемчужина",
  "Жёлтый",
  "Меч заклинаний",
] as const)
  it(`${name}: расход не сбрасывается повторным ношением, владельцем и пробуждением; только полноценным отдыхом`, () => {
    const c = caster(11),
      item = name === "Меч заклинаний" ? makeItem("shortsword") : charm(name);
    if (name === "Меч заклинаний") item.magic.gift = "Меч заклинаний";
    c.items.push(item);
    equip(c, item.id, true);
    const wake = () => {
      if (name === "Жемчужина" || name === "Жёлтый") {
        activateTalisman(
          c,
          item.id,
          name === "Жемчужина" ? "reserve" : "yellow",
        );
        finish(c);
      }
    };
    wake();
    const f = formula("Создание плодов");
    startCast(c, f.id, 1, item.id);
    interruptCast(c);
    expect(item.magic.poolUsed).toBe(1);
    expect(c.magic.strain).toBe(0);
    equip(c, item.id, false);
    equip(c, item.id, true);
    wake();
    expect(item.magic.poolUsed).toBe(1);
    item.magic.owner = "Новый владелец";
    expect(
      importJson(exportCharacter(c)).characters[0].items.find(
        (x) => x.id === item.id,
      )!.magic.poolUsed,
    ).toBe(1);
    expect(rest(c, 8, false)).toBe(false);
    expect(item.magic.poolUsed).toBe(1);
    expect(rest(c, 8, true)).toBe(true);
    expect(item.magic.poolUsed).toBe(0);
    // Exhaust the reserve completely by actual independent casts, then reawaken.
    const total = itemPool(c, item);
    for (let n = 0; n < total; n++) {
      wake();
      startCast(c, f.id, 1, item.id);
      interruptCast(c);
    }
    expect(item.magic.poolUsed).toBe(total);
    wake();
    expect(assistanceAvailable(c, item)).toBe(0);
  });
it("Луна и Жемчужина: выбор одного свойства, ускоренное пробуждение, прерывание без возврата", () => {
  const c = caster(),
    item = charm("Жемчужина");
  c.items.push(item);
  activateTalisman(c, item.id, "reserve", true);
  expect(c.magic.preparation?.remaining).toBe(1);
  expect(c.magic.strain).toBe(2);
  interruptCast(c);
  finish(c);
  expect(c.magic.effects).toHaveLength(0);
  expect(c.magic.strain).toBe(2);
  activateTalisman(c, item.id, "trance");
  finish(c);
  expect(c.magic.effects.at(-1)!.property).toBe("trance");
  expect(assistanceAvailable(c, item)).toBe(0);
});
it("при одном активном талисмане постоянный амулет продолжает давать защиту", () => {
  const c = caster(),
    bell = charm("Колокольчики"),
    first = charm("Бык"),
    second = charm("Турмалин");
  c.items.push(bell, first, second);
  equip(c, bell.id, true);
  activateTalisman(c, first.id, "strength");
  finish(c);
  activateTalisman(c, second.id, "darkness");
  finish(c);
  expect(first.magic.activeMode).toBe("");
  expect(savingBonus(c, "magic").bonus).toBe(1);
  expect(second.magic.activeMode).toBe("darkness");
});
it("Мандрагора: утрата контакта гасит свет, отпирание остаётся в истории", () => {
  const c = person(),
    item = charm("Мандрагора");
  c.items.push(item);
  equip(c, item.id, true);
  const a = applyAmuletProperty(c, item.id, "light", "Комната");
  resolveMagicEffect(c, a, true);
  equip(c, item.id, false);
  expect(c.magic.effects.find((x) => x.id === a)!.active).toBe(false);
  equip(c, item.id, true);
  const b = applyAmuletProperty(c, item.id, "unlock", "Замок");
  resolveMagicEffect(c, b, true, "Открыт");
  equip(c, item.id, false);
  expect(c.magic.effects.find((x) => x.id === b)!.result).toBe("Открыт");
});
it("Воздух: перелёт раз в 168 часов, снятие не восстанавливает применение", () => {
  const c = caster(),
    item = charm("Воздух");
  c.items.push(item);
  equip(c, item.id, true);
  const a = applyAmuletProperty(c, item.id, "flight", "Башня");
  resolveMagicEffect(c, a, true);
  equip(c, item.id, false);
  equip(c, item.id, true);
  expect(() => applyAmuletProperty(c, item.id, "flight", "Башня")).toThrow();
  advanceTime(c, 168);
  expect(() =>
    applyAmuletProperty(c, item.id, "flight", "Башня"),
  ).not.toThrow();
});
it.each([
  ["Ящерица", "heat"],
  ["Красный", "force"],
  ["Петух", "basilisk"],
  ["Железо", "iron"],
  ["Свинец", "death"],
  ["Кабан", "death"],
] as const)(
  "%s: сохранённый успешный спасбросок ограничивает повторное применение данного экземпляра",
  (name, mode) => {
    const c = caster(),
      item = charm(name);
    c.items.push(item);
    activateTalisman(c, item.id, mode, false, "Огр у ворот");
    finish(c);
    resolveMagicEffect(
      c,
      c.magic.effects.at(-1)!.id,
      false,
      "Успешный спасбросок",
    );
    expect(() =>
      activateTalisman(c, item.id, mode, false, "Огр у ворот"),
    ).toThrow(/невосприимчива/);
    expect(
      importJson(exportCharacter(c)).characters[0].items[0].magic
        .resistanceHistory?.[0].target,
    ).toBe("Огр у ворот");
    advanceTime(c, 24);
    if (name === "Кабан")
      expect(() =>
        activateTalisman(c, item.id, mode, false, "Огр у ворот"),
      ).toThrow();
    else
      expect(() =>
        activateTalisman(c, item.id, mode, false, "Огр у ворот"),
      ).not.toThrow();
  },
);
it("Чеснок: одно состязание на воздействие, снятие не даёт второй попытки", () => {
  const c = person(),
    item = charm("Чеснок");
  c.items.push(item);
  equip(c, item.id, true);
  const id = applyAmuletProperty(
    c,
    item.id,
    "dispel",
    "Враждебное проклятие #1",
  );
  resolveMagicEffect(c, id, false, "Проигран встречный бросок");
  equip(c, item.id, false);
  equip(c, item.id, true);
  expect(() =>
    applyAmuletProperty(c, item.id, "dispel", "Враждебное проклятие #1"),
  ).toThrow(/одно состязание/);
  expect(() =>
    applyAmuletProperty(c, item.id, "dispel", "Враждебное проклятие #2"),
  ).not.toThrow();
});
it("Изумруд: подтверждённая прибыль сохраняет ограничение 10 000 серебряных за скользящие 365 дней", async () => {
  const { recordEmeraldProfit } = await import("../src/engine/magic");
  const c = caster(),
    item = charm("Изумруд");
  c.items.push(item);
  const awaken = () => {
    activateTalisman(c, item.id, "profit");
    finish(c);
    return c.magic.effects.at(-1)!.id;
  };
  recordEmeraldProfit(c, awaken(), 9000, "20% сделки подтверждены Рефери");
  const id = awaken();
  expect(() => recordEmeraldProfit(c, id, 1001, "")).toThrow(/10 000/);
  recordEmeraldProfit(c, id, 1000, "");
  expect(item.magic.profitHistory?.reduce((n, x) => n + x.silver, 0)).toBe(
    10000,
  );
  expect(
    importJson(exportCharacter(c)).characters[0].items[0].magic.profitHistory,
  ).toEqual(item.magic.profitHistory);
  advanceTime(c, 365 * 24);
  expect(() => recordEmeraldProfit(c, awaken(), 10000, "")).not.toThrow();
});
it.each(["Волосы", "Лотос", "Жемчужина", "Жёлтый", "Меч заклинаний"] as const)(
  "%s: реальный перенос экземпляра к новому владельцу сохраняет накопленное в предмете",
  (name) => {
    const old = caster(11),
      next = caster(3),
      item = name === "Меч заклинаний" ? makeItem("shortsword") : charm(name);
    if (name === "Меч заклинаний") item.magic.gift = "Меч заклинаний";
    item.magic.poolUsed = 2;
    item.magic.owner = "Первый владелец";
    item.equipped = true;
    old.items.push(item);
    old.items = [];
    const transferred = structuredClone(item);
    transferred.magic.owner = "Новый владелец";
    next.items.push(transferred);
    expect(next.items[0].magic.poolUsed).toBe(2);
    expect(assistanceAvailable(next, transferred)).toBeLessThanOrEqual(
      Math.max(0, itemPool(next, transferred) - 2),
    );
    const restored = importJson(exportCharacter(next)).characters[0];
    expect(restored.items[0].magic.poolUsed).toBe(2);
  },
);
