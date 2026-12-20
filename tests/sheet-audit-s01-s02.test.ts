import { describe, expect, it } from "vitest";
import type { Character } from "../src/model/character";
import {
  assignFeed,
  buyItem,
  carrierLoads,
  consumeSupply,
  equip,
  inventoryLoad,
  makeItem,
  makePrimary,
  movement,
  transferItem,
  waterAmount,
} from "../src/engine/equipment";
import { logistics, logisticsRecommendations } from "../src/engine/logistics";
import { loadView, setWaterStock, waterStock } from "../src/engine/expedition";
import { fatigueState, modifiers } from "../src/engine/core";
import { makeNaturalMaterialItem } from "../src/engine/natural-materials";
import { exportCharacter, validateCharacter } from "../src/storage";
import { person } from "./helpers";

const roundtrip = (c: Character) =>
  validateCharacter(JSON.parse(exportCharacter(c)).character);
const rich = () => {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  return c;
};
/** Strength 7 gives capacity 11 and the equipment table row from source-rules.md:1342. */
const strong = () => {
  const c = rich();
  c.traits.base.strength = 7;
  return c;
};
/** Coins weigh one item per started 200: load checks run with an empty purse. */
const paid = (c: Character) => {
  c.money = { gold: 0, silver: 0, bronze: 0 };
  return c;
};
const arrows = (c: Character, quantity: number, location = "self") => {
  const row = makeItem("arrows");
  row.quantity = quantity;
  row.location = location;
  c.items.push(row);
  return row;
};
const rations = (c: Character, quantity: number) => {
  const row = makeItem("ration");
  row.quantity = quantity;
  c.items.push(row);
  return row;
};
const skins = (c: Character, quantity: number, level: number) => {
  const row = makeItem("waterskin");
  row.quantity = quantity;
  row.waterLevel = level;
  row.full = level > 0;
  c.items.push(row);
  return row;
};
/** Person, warhorse, six daily rations, twelve full waterskins, four units of fodder. */
const camp = () => {
  const c = rich();
  buyItem(c, "warhorse");
  const horse = c.companions.find((x) => x.kind === "animal")!;
  rations(c, 6);
  skins(c, 12, 1);
  assignFeed(c, buyItem(c, "fodder", 4), horse.id, 4);
  return { c, horse };
};
const halfNorm = (c: Character) => {
  c.vitals.foodRate = "half";
  c.vitals.waterRate = "half";
  c.vitals.foodFactor = 2;
  c.vitals.waterFactor = 2;
};

describe("S01: половинная норма не удваивает суточные потребности", () => {
  it.each(["full", "half"] as const)(
    "%s норма: запас отряда остаётся 6 дней пищи и 2 дня воды",
    (rate) => {
      const { c, horse } = camp();
      c.vitals.foodRate = rate;
      c.vitals.waterRate = rate;
      c.vitals.foodFactor = rate === "half" ? 2 : 1;
      c.vitals.waterFactor = rate === "half" ? 2 : 1;
      const l = logistics(c);
      expect(l.consumers[0]).toMatchObject({
        foodRate: 1,
        waterRate: 1,
        foodDays: 6,
      });
      expect(l.consumers[1].waterRate).toBe(horse.water);
      expect(l.consumers[1].waterRate).toBe(5);
      expect(l.food).toBe(6);
      expect(l.water).toBe(12);
      expect(l.waterRate).toBe(6);
      expect(l.waterDays).toBe(2);
      const restored = roundtrip(c);
      expect(logistics(restored).consumers[0].foodDays).toBe(6);
      expect(logistics(restored).waterRate).toBe(6);
      expect(logistics(restored).waterDays).toBe(2);
      expect(restored.vitals.waterFactor).toBe(c.vitals.waterFactor);
    },
  );
  it("вода коня считается по его потребности, а не по норме Персонажа", () => {
    const { c } = camp();
    halfNorm(c);
    const l = logistics(c);
    expect(l.consumers.map((x) => x.waterRate)).toEqual([1, 5]);
    c.vitals.waterFactor = 1;
    expect(logistics(c).waterRate).toBe(l.waterRate);
  });
  it("четыре единицы фуража дают коню два полных дня", () => {
    const { c, horse } = camp();
    halfNorm(c);
    expect(logistics(c).consumers[1]).toMatchObject({
      id: horse.id,
      foodRate: 2,
      foodDays: 2,
    });
  });
  it("Утомление от жажды: 48 ч при половинной норме и 24 ч без воды", () => {
    const c = person();
    c.vitals.waterRate = "half";
    c.vitals.waterFactor = 2;
    c.vitals.waterLackHours = 47;
    expect(fatigueState(c)).toBe(0);
    c.vitals.waterLackHours = 48;
    expect(fatigueState(c)).toBe(1);
    expect(fatigueState(roundtrip(c))).toBe(1);
    c.vitals.waterLackHours = 96;
    expect(fatigueState(c)).toBe(2);
    c.vitals.waterRate = "none";
    c.vitals.waterFactor = 1;
    c.vitals.waterLackHours = 23;
    expect(fatigueState(c)).toBe(0);
    c.vitals.waterLackHours = 24;
    expect(fatigueState(c)).toBe(1);
    c.vitals.waterLackHours = 48;
    expect(fatigueState(c)).toBe(2);
  });
});

describe("S02: Нагрузка не зависит от порядка одинаковых остатков", () => {
  const sheet = (order: number[]) => {
    const c = paid(strong());
    skins(c, 10, 1);
    for (const quantity of order) arrows(c, quantity);
    return c;
  };
  it.each([
    [4, 8, 6, 2],
    [2, 6, 8, 4],
    [8, 2, 4, 6],
    [6, 4, 2, 8],
  ])("стрелы %j: 11/11, 12 м за раунд и 2 гекса в день", (...order) => {
    const c = sheet(order);
    const pace = movement(c);
    expect(pace.load).toBe(11);
    expect(pace.capacity).toBe(11);
    expect(pace.rank).toBe(0);
    expect(pace.name).toBe("Обычное");
    expect(pace.factor).toBe(1);
    expect(pace.round).toBe(12);
    expect(pace.day).toBe(2);
    const restored = roundtrip(c);
    expect(movement(restored).load).toBe(11);
    expect(movement(restored).round).toBe(12);
    expect(movement(restored).day).toBe(2);
  });
  it("двадцать стрел в четырёх строках — одна единица Нагрузки", () => {
    const c = sheet([4, 8, 6, 2]);
    expect(inventoryLoad(c).details.filter((x) => x.load)).toEqual([
      expect.objectContaining({ load: 10 }),
      expect.objectContaining({ name: "Стрелы, 20 шт. (запас)", load: 1 }),
    ]);
  });
  it.each([
    ["стрелы", 19, 1],
    ["стрелы", 20, 1],
    ["стрелы", 21, 2],
    ["болты", 29, 1],
    ["болты", 30, 1],
    ["болты", 31, 2],
  ] as const)("%s: граница %i → %i", (kind, quantity, load) => {
    const c = paid(strong());
    const row = makeItem(kind === "болты" ? "bolts" : "arrows");
    row.quantity = quantity;
    c.items.push(row);
    expect(inventoryLoad(c).load).toBe(load);
  });
  it.each([
    [11, 1],
    [12, 1],
    [13, 2],
    [24, 2],
  ])("обычные самоцветы: %i камней → %i", (quantity, load) => {
    const c = paid(strong());
    const stones = makeNaturalMaterialItem("бирюза", quantity);
    c.items.push(stones);
    expect(inventoryLoad(c).load).toBe(load);
  });
  it("бирюза 6, лазурит 7, белый кремень 7 и беитириус 4 дают 2 единицы в любом порядке", () => {
    const stones = [
      ["бирюза", 6],
      ["лазурит", 7],
      ["белый-кремень", 7],
      ["беитириус", 4],
    ] as const;
    const orders = [
      [0, 1, 2, 3],
      [3, 2, 1, 0],
      [1, 3, 0, 2],
      [2, 0, 3, 1],
    ];
    for (const order of orders) {
      const c = paid(strong());
      for (const index of order) {
        const [id, quantity] = stones[index];
        c.items.push(makeNaturalMaterialItem(id, quantity));
      }
      expect(inventoryLoad(c).load).toBe(2);
      expect(movement(roundtrip(c)).load).toBe(2);
    }
  });
  it("перенос между носильщиками считает целые остатки у каждого отдельно", () => {
    const c = strong();
    buyItem(c, "mule");
    const mule = c.companions[0];
    paid(c);
    const self = arrows(c, 12);
    const pack = arrows(c, 12, mule.id);
    expect(inventoryLoad(c).load).toBe(1);
    expect(inventoryLoad(c, mule.id).load).toBe(1);
    expect(pack.location).toBe(mule.id);
    const moved = transferItem(c, self.id, 12, mule.id);
    expect(inventoryLoad(c).load).toBe(0);
    expect(inventoryLoad(c, mule.id).load).toBe(2);
    transferItem(c, moved, 20, "self");
    expect(inventoryLoad(c).load).toBe(1);
    expect(inventoryLoad(c, mule.id).load).toBe(1);
  });
  it("содержимое колчана по-прежнему считается вместе с колчаном", () => {
    const c = strong();
    buyItem(c, "quiver");
    const quiver = c.items.find((x) => x.catalogId === "quiver")!;
    paid(c);
    const reserve = arrows(c, 20);
    transferItem(c, reserve.id, 20, "self", quiver.id);
    expect(inventoryLoad(c).load).toBe(1);
    const loaded = arrows(c, 20);
    expect(inventoryLoad(c).load).toBe(2);
    expect(loadView(c, [quiver.id]).load).toBe(1);
    expect(loadView(c, [loaded.id]).load).toBe(1);
  });
  it("дробная доля строки сохраняется для loadView", () => {
    const c = paid(strong());
    const first = arrows(c, 10);
    const second = arrows(c, 10);
    expect(loadView(c, [first.id]).shared).toBe(true);
    expect(loadView(c, [first.id]).load).toBeNull();
    expect(loadView(c, [first.id, second.id]).load).toBe(1);
    expect(inventoryLoad(c).load).toBe(1);
  });
});

describe("S06: причина ограничения скорости видна в данных движения", () => {
  const armored = () => {
    const c = strong();
    buyItem(c, "armor-heavy");
    const armor = c.items.find((x) => x.catalogId === "armor-heavy")!;
    equip(c, armor.id, true);
    buyItem(c, "compositebow");
    const bow = c.items.find((x) => x.catalogId === "compositebow")!;
    makePrimary(c, bow.id);
    buyItem(c, "mace");
    return paid(c);
  };
  it("тяжёлый доспех при Силе 7: 4/11 · Обременён из-за доспеха, 6 м за раунд", () => {
    const c = armored();
    const pace = movement(c);
    // Один писатель состояния: rank/name — действующая степень и подпись,
    // степень по одному грузу остаётся в burdenRank/burdenName.
    expect(pace).toMatchObject({
      load: 4,
      capacity: 11,
      rank: 1,
      name: "Обременён из-за доспеха",
      burdenRank: 0,
      burdenName: "Обычное",
      factor: 0.5,
      round: 6,
      day: 1,
      run: 12,
      tooHeavyArmor: true,
    });
    expect(pace.speedLimit).toEqual({
      factor: 0.5,
      rank: 1,
      name: "Обременён из-за доспеха",
      cause: "armor",
    });
    expect(modifiers(c).action).toBe(0);
    expect(modifiers(c).physical).toBe(0);
    const restored = movement(roundtrip(c));
    expect(restored.speedLimit).toEqual(pace.speedLimit);
    expect(restored).toMatchObject({
      rank: pace.rank,
      name: pace.name,
      burdenRank: pace.burdenRank,
      burdenName: pace.burdenName,
    });
  });
  it("рекомендация о собственной Нагрузке срабатывает и при одном доспехе", () => {
    const c = armored();
    expect(
      logisticsRecommendations(c).find((x) => x.id === "burden:self")?.text,
    ).toBe("Персонаж обременён из-за доспеха: скорость не выше половины.");
    skins(c, 20, 1);
    expect(
      logisticsRecommendations(c).find((x) => x.id === "burden:self")?.text,
    ).toBe("Персонаж перегружен: перераспределите груз.");
    const burdened = paid(strong());
    skins(burdened, 12, 1);
    expect(
      logisticsRecommendations(burdened).find((x) => x.id === "burden:self")
        ?.text,
    ).toBe("Персонаж обременён: можно перераспределить груз.");
    const normal = paid(strong());
    skins(normal, 5, 1);
    expect(
      logisticsRecommendations(normal).some((x) => x.id === "burden:self"),
    ).toBe(false);
  });
  it("перегрузка строже половины и остаётся «Перегрузка»", () => {
    const c = armored();
    skins(c, 20, 1);
    const pace = movement(c);
    expect(pace).toMatchObject({
      load: 24,
      rank: 2,
      name: "Перегрузка",
      burdenRank: 2,
      burdenName: "Перегрузка",
      factor: 0.25,
      round: 3,
      run: null,
    });
    expect(pace.speedLimit).toEqual({
      factor: 0.25,
      rank: 2,
      name: "Перегрузка",
      cause: "burden",
    });
  });
  it("обременение грузом и обычная Нагрузка", () => {
    const burdened = paid(strong());
    skins(burdened, 12, 1);
    expect(movement(burdened).speedLimit).toEqual({
      factor: 0.5,
      rank: 1,
      name: "Обременение",
      cause: "burden",
    });
    expect(movement(burdened)).toMatchObject({
      rank: 1,
      name: "Обременение",
      burdenRank: 1,
      burdenName: "Обременение",
    });
    const normal = paid(strong());
    skins(normal, 5, 1);
    expect(movement(normal)).toMatchObject({
      load: 5,
      rank: 0,
      name: "Обычное",
      factor: 1,
      round: 12,
      day: 2,
    });
    expect(movement(normal).speedLimit).toEqual({
      factor: 1,
      rank: 0,
      name: "Обычное",
      cause: "none",
    });
  });
  it("carrierLoads не меняется: степень носильщика считается по его грузу", () => {
    const c = strong();
    buyItem(c, "mule");
    const mule = c.companions[0];
    paid(c);
    skins(c, 12, 1).location = mule.id;
    const loads = carrierLoads(c);
    expect(loads[0]).toMatchObject({
      load: 12,
      encumbranceName: "Обычное",
      rank: 0,
      actualRoundSpeed: 18,
    });
    expect(loads[0]).not.toHaveProperty("speedLimit");
  });
});

describe("S08: вода читается по фактическому остатку", () => {
  const fills = (quantity: number, level: number) => {
    const c = rich();
    c.money = { gold: 0, silver: 0, bronze: 0 };
    const row = skins(c, quantity, level);
    return { c, id: row.id };
  };
  const ids = (c: Character) => c.items.map((x) => x.id);
  it("наполнение и расход строки из пяти бурдюков идут по одному", () => {
    const { c, id } = fills(5, 0);
    expect(waterStock(c, [id])).toMatchObject({
      quantity: 5,
      full: 0,
      partial: 0,
      empty: 5,
      water: 0,
      capacity: 5,
    });
    setWaterStock(c, [id], 1, 1);
    expect(waterStock(c, ids(c))).toMatchObject({
      quantity: 5,
      full: 1,
      partial: 0,
      empty: 4,
      water: 1,
      capacity: 5,
    });
    expect(c.items.map(waterAmount).sort()).toEqual([0, 1]);
    setWaterStock(
      c,
      c.items.filter((x) => waterAmount(x) === 0).map((x) => x.id),
      1,
      0.5,
    );
    expect(waterStock(c, ids(c))).toMatchObject({
      quantity: 5,
      full: 1,
      partial: 1,
      empty: 3,
      water: 1.5,
      capacity: 5,
    });
    const restored = roundtrip(c);
    expect(waterStock(restored, ids(restored))).toEqual(waterStock(c, ids(c)));
    expect(restored.items.map(waterAmount).sort()).toEqual([0, 0.5, 1]);
    expect(restored.items.map((x) => x.quantity).sort()).toEqual([1, 1, 3]);
    const full = c.items.find((x) => waterAmount(x) === 1)!;
    consumeSupply(c, full.id);
    expect(waterStock(c, ids(c))).toMatchObject({
      quantity: 5,
      full: 0,
      partial: 1,
      empty: 4,
      water: 0.5,
    });
  });
  it("половина бурдюка — не полный: признак остаётся «не пуст», остаток читается отдельно", () => {
    const { c, id } = fills(1, 0.5);
    const row = c.items.find((x) => x.id === id)!;
    expect(row.full).toBe(true);
    expect(waterAmount(row)).toBe(0.5);
    expect(waterStock(c, [id])).toMatchObject({
      quantity: 1,
      full: 0,
      partial: 1,
      empty: 0,
      water: 0.5,
      capacity: 1,
    });
  });
  it("ёмкость зачарованного бурдюка считается отдельно от остатка", () => {
    const { c, id } = fills(1, 0.5);
    const row = c.items.find((x) => x.id === id)!;
    row.magic.householdWater = true;
    expect(waterStock(c, [id])).toMatchObject({
      quantity: 1,
      partial: 1,
      water: 1,
      capacity: 2,
    });
  });
  it("недопустимое количество и наполненность не меняют лист", () => {
    const { c, id } = fills(5, 0);
    const before = structuredClone(c);
    expect(() => setWaterStock(c, [id], 6, 1)).toThrow();
    expect(() => setWaterStock(c, [id], 1, 1.5)).toThrow();
    expect(() => setWaterStock(c, [id], 0, 1)).toThrow();
    expect(() => setWaterStock(c, [id], 1.5, 1)).toThrow();
    expect(c).toEqual(before);
  });
});
