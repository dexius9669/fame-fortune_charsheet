import { describe, it, expect } from "vitest";
import { person, trained } from "./helpers";
import {
  buyItem,
  carrierLoads,
  changePurchasePacks,
  defense,
  equip,
  equipmentWarnings,
  inventoryLoad,
  fillContainer,
  transferItem,
  makeItem,
  makePrimary,
  movement,
  returnPurchase,
  scores,
} from "../src/engine/equipment";
import { attackProfile } from "../src/engine/combat";
import { creditMoney, moneyValue } from "../src/engine/core";
import { gearById } from "../src/data";
import {
  availabilityName,
  availabilityOf,
  availabilityThreshold,
  shopGoods,
  weaponOrderPrice,
} from "../src/presentation/shop";
import type { Gear } from "../src/data";

describe("Магазин и деньги", () => {
  it("покупает на точный остаток и возвращает точную цену", () => {
    const c = person();
    c.money.silver = 2;
    buyItem(c, "dagger");
    expect(moneyValue(c.money)).toBe(0);
    expect(c.items[0].name).toBe("Кинжал");
    expect(() => buyItem(c, "dagger")).toThrow();
    returnPurchase(c, c.items[0].id);
    expect(moneyValue(c.money)).toBe(200);
    expect(c.items).toHaveLength(0);
  });
  it("изменяет количество комплектов без отрицательного остатка", () => {
    const c = person();
    c.money.silver = 6;
    buyItem(c, "dagger");
    changePurchasePacks(c, c.items[0].id, 3);
    expect(c.items[0].quantity).toBe(3);
    expect(moneyValue(c.money)).toBe(0);
    expect(() => changePurchasePacks(c, c.items[0].id, 4)).toThrow();
    changePurchasePacks(c, c.items[0].id, 2);
    expect(moneyValue(c.money)).toBe(200);
  });
  it("учитывает бронзу, серебро и цену слона в золоте", () => {
    const c = person();
    creditMoney(c.money, 2000000);
    buyItem(c, "elephant");
    expect(c.items[0].paidBronze).toBe(1750000);
    buyItem(c, "beer");
    expect(c.items[1].paidBronze).toBe(10);
  });
  it("позволяет слабому человеку купить тяжёлое оружие, но ограничивает использование", () => {
    const c = person();
    c.traits.base.strength = 3;
    c.money.silver = 18;
    buyItem(c, "greatsword");
    makePrimary(c, c.items[0].id);
    const p = attackProfile(c, c.items[0]);
    expect(p.strengthPenalty).toBe(-2);
    expect(p.advantages).toBe(false);
    expect(equipmentWarnings(c).join(" ")).toContain("выше допустимой");
  });
  it("показывает доступность, пороги 2к6 и наценку заказа, не меняя покупку", () => {
    const noAvailability = { ...gearById.mace } as Gear;
    delete noAvailability.availability;
    expect(availabilityOf(noAvailability)).toBe("common");
    expect(availabilityName(gearById.mace)).toBe("Обычный");
    expect(availabilityName(gearById.longbow)).toBe("Редкий");
    expect(availabilityThreshold("common")).toBe("без броска");
    expect(availabilityThreshold("uncommon")).toBe("2к6: 7+");
    expect(availabilityThreshold("rare")).toBe("2к6: 9+");
    expect(availabilityThreshold("very-rare")).toBe("2к6: 10+");
    expect(availabilityThreshold("unavailable")).toBe("нет в продаже");
    expect(weaponOrderPrice(gearById.greatsword)).toBe(2700);
    expect(weaponOrderPrice(gearById["armor-heavy"])).toBeNull();
    const c = person();
    c.money.gold = 1;
    buyItem(c, "greatsword");
    expect(c.items[0].paidBronze).toBe(1800);
    expect(shopGoods(c).map((g) => g.id)).toContain("kaltrops");
    expect(shopGoods(c).map((g) => g.id)).toContain("fodder");
    expect(shopGoods(c).some((g) => g.id === "poleaxe")).toBe(false);
    expect(gearById["ration-tinned"].name).toBe("Сушёный паёк на 7 дней");
  });
});
describe("Нагрузка и скорости на границах", () => {
  it.each([
    [11, 1, "Обычное"],
    [12, 0.5, "Обременение"],
    [21, 0.5, "Обременение"],
    [22, 0.25, "Перегрузка"],
  ])("груз %s", (q, factor, name) => {
    const c = person();
    const rope = makeItem("rope");
    rope.quantity = Number(q);
    c.items.push(rope);
    expect(movement(c).factor).toBe(factor);
    expect(movement(c).name).toBe(name);
    expect(movement(c).capacity).toBe(11);
  });
  it.each([
    [0, 0],
    [199, 1],
    [200, 1],
    [201, 2],
  ])("%s монет", (coins, load) => {
    const c = person();
    c.money.bronze = coins;
    expect(inventoryLoad(c).load).toBe(load);
  });
  it("объединяет монеты разного металла одного носильщика", () => {
    const c = person();
    c.money = { gold: 100, silver: 99, bronze: 1 };
    expect(inventoryLoad(c).load).toBe(1);
    c.money.bronze++;
    expect(inventoryLoad(c).load).toBe(2);
  });
  it("объединяет остатки однотипных рационов", () => {
    const c = person();
    const a = makeItem("ration"),
      b = makeItem("ration-tinned");
    a.quantity = 4;
    b.quantity = 3;
    c.items.push(a, b);
    expect(inventoryLoad(c).load).toBe(1);
    b.quantity = 4;
    expect(inventoryLoad(c).load).toBe(2);
  });
  it("объединяет стрелы с колчанами и сохраняет запасные комплекты", () => {
    const c = person();
    const a = makeItem("arrows"),
      b = makeItem("arrows"),
      q = makeItem("quiver");
    a.quantity = 10;
    b.quantity = 10;
    c.items.push(a, b, q);
    // Container membership is explicit in schema 3. Preserve the same physical fixture.
    fillContainer(c, q.id);
    expect(inventoryLoad(c).load).toBe(1);
    b.quantity = 11;
    transferItem(c, b.id, 1, "self");
    expect(inventoryLoad(c).load).toBe(2);
  });
  it("считает полные бурдюки отдельно и пустые по шесть", () => {
    const c = person();
    const a = makeItem("waterskin"),
      b = makeItem("waterskin");
    a.quantity = 2;
    a.full = true;
    b.quantity = 7;
    c.items.push(a, b);
    expect(inventoryLoad(c).load).toBe(4);
  });
  it("исключает одно основное оружие, но не запасное и не доспех", () => {
    const c = person();
    c.items.push(
      makeItem("dagger"),
      makeItem("handaxe"),
      makeItem("armor-heavy"),
    );
    makePrimary(c, c.items[0].id);
    equip(c, c.items[2].id, true);
    expect(inventoryLoad(c).load).toBe(4);
    equip(c, c.items[2].id, false);
    expect(inventoryLoad(c).load).toBe(4);
  });
  it("исключает обычную надетую одежду и один используемый рюкзак", () => {
    const c = person();
    const coat = makeItem("coat"),
      bag = makeItem("backpack"),
      spare = makeItem("sack");
    coat.equipped = true;
    bag.equipped = true;
    spare.quantity = 6;
    c.items.push(coat, bag, spare);
    expect(inventoryLoad(c).load).toBe(1);
  });
  it("не перемножает скорость от Ослабления, Нагрузки и Усталости", () => {
    const c = person();
    c.vitals.initialWoundLimit = 4;
    c.vitals.wounds = 2;
    c.vitals.fatigue = "tired";
    const rope = makeItem("rope");
    rope.quantity = 12;
    c.items.push(rope);
    expect(movement(c).round).toBe(6);
    expect(movement(c).factor).toBe(0.5);
  });
  it("включает все снаряжение всадника в груз животного", () => {
    const c = person();
    c.items.push(
      makeItem("shortsword"),
      makeItem("armor-heavy"),
      makeItem("backpack"),
    );
    makePrimary(c, c.items[0].id);
    c.items[2].equipped = true;
    c.companions.push({
      id: "mule",
      name: "Серый",
      kind: "animal",
      capacity: 18,
      speed: 3,
      roundSpeed: 18,
      feed: 1,
      water: 3,
      rider: true,
      passengers: 0,
      coins: { gold: 0, silver: 0, bronze: 0 },
      notes: "",
    });
    expect(inventoryLoad(c).load).toBe(3);
    const x = carrierLoads(c)[0];
    expect(x.name).toBe("Серый");
    expect(x.riderLoad).toBe(15);
    expect(x.load).toBe(15);
  });
  it("не объединяет остатки комплектов разных носильщиков", () => {
    const c = person();
    const a = makeItem("ration"),
      b = makeItem("ration");
    a.quantity = 3;
    b.quantity = 4;
    b.location = "mule";
    c.items.push(a, b);
    expect(inventoryLoad(c).load).toBe(1);
    expect(inventoryLoad(c, "mule").load).toBe(1);
  });
  it.each(["firesteel", "flute"])(
    "мелочь с прочерком %s учитывается с четырёх штук",
    (id) => {
      const c = person();
      for (const load of [0, 0, 0, 2, 2, 3, 3]) {
        c.items.push(makeItem(id));
        expect(inventoryLoad(c).load).toBe(load);
        expect(inventoryLoad(c).unknown).toEqual([]);
      }
      expect(gearById.flute.body).toBe("Духовой инструмент.");
    },
  );
  it("покупки масла группируются по три заправки на носителя", () => {
    const c = person();
    c.money.silver = 10;
    for (const [i, expected] of [1, 1, 1, 2, 2, 2, 3].entries()) {
      buyItem(c, "oil");
      expect(moneyValue(c.money)).toBe(1000 - 30 * (i + 1));
      expect(
        inventoryLoad(c).details.find((x) => x.name.includes("масла"))?.load,
      ).toBe(expected);
    }
    expect(gearById.oil.packSize).toBe(1);
  });
  it("льгота цветного металла только у мечей, мешки группируются по шесть", () => {
    const c = person();
    for (const id of ["shortsword", "bastard", "mace", "mace"]) {
      const item = makeItem(id);
      item.magic.material = "Цветной металл";
      c.items.push(item);
    }
    expect(inventoryLoad(c).load).toBe(3);
    const sack = makeItem("sack");
    sack.quantity = 6;
    c.items.push(sack);
    expect(inventoryLoad(c).load).toBe(4);
    sack.quantity++;
    expect(inventoryLoad(c).load).toBe(5);
    expect(gearById["horse-armor"]).toMatchObject({ load: 4, defense: 3 });
  });
  it("прочерк считается по каждому наименованию отдельно и не отменяет новых значений", () => {
    const c = person();
    c.items.push(makeItem("beer"), makeItem("bread"), makeItem("meat"));
    expect(inventoryLoad(c).load).toBe(0);
    c.items.length = 0;
    const beer = makeItem("beer");
    beer.quantity = 2;
    c.items.push(beer, makeItem("bread"));
    expect(inventoryLoad(c).load).toBe(0);
    c.items.length = 0;
    c.items.push(makeItem("wine-diluted"));
    expect(inventoryLoad(c).load).toBe(1);
    c.items.length = 0;
    const javelins = makeItem("javelins");
    c.items.push(javelins, makeItem("tent"));
    expect(javelins.quantity).toBe(10);
    expect(inventoryLoad(c).load).toBe(4);
    javelins.quantity++;
    expect(inventoryLoad(c).load).toBe(5);
    transferItem(c, javelins.id, 1, "stashed");
    expect(inventoryLoad(c).load).toBe(4);
    expect(inventoryLoad(c, "stashed").load).toBe(1);
  });
});
describe("Применимость защиты и различие Б / М / БА", () => {
  it("сохраняет право на БЗ при отрицательном итоговом модификаторе", () => {
    const c = person();
    c.traits.base.strength = 12;
    c.items.push(makeItem("armor-medium"), makeItem("greataxe"));
    equip(c, c.items[0].id, true);
    makePrimary(c, c.items[1].id);
    expect(defense(c, "heavy").right).toBe(true);
    expect(defense(c, "heavy").modifier).toBe(0);
  });
  it("лёгкий доспех не защищает от тяжёлого или дальнего оружия", () => {
    const c = person();
    c.items.push(makeItem("armor-light"));
    equip(c, c.items[0].id, true);
    expect(defense(c, "melee").right).toBe(true);
    expect(defense(c, "heavy").right).toBe(false);
    expect(defense(c, "ranged").right).toBe(false);
  });
  it("щит сам даёт право на БЗ; баклер только в ближнем бою", () => {
    const c = person();
    c.items.push(makeItem("buckler"));
    equip(c, c.items[0].id, true);
    expect(defense(c, "melee").right).toBe(true);
    expect(defense(c, "ranged").right).toBe(false);
  });
  it("средняя броня не даёт БЗ против бронебойного оружия вблизи", () => {
    const c = person();
    c.items.push(makeItem("armor-medium"));
    equip(c, c.items[0].id, true);
    expect(defense(c, "piercing-close").right).toBe(false);
  });
  it("М 0 всё равно даёт защиту от особого пробития", () => {
    const c = person();
    c.items.push(makeItem("armor-medium"));
    c.items[0].magic.enchanted = true;
    equip(c, c.items[0].id, true);
    expect(defense(c, "special-piercing")).toMatchObject({
      right: true,
      modifier: 0,
    });
  });
  it("отсутствие шлема снижает тяжёлую броню; М не прибавляется к физическому БЗ", () => {
    const c = person();
    c.traits.base.strength = 12;
    c.items.push(makeItem("armor-heavy"));
    c.items[0].magic.enchanted = true;
    c.items[0].magic.M = 3;
    equip(c, c.items[0].id, true);
    c.combat.closedHelmet = false;
    expect(defense(c).modifier).toBe(2);
    expect(defense(c).magicSave).toBe(3);
  });
  it("Б не прибавляется к БА, а добавляется к ранениям", () => {
    const c = person();
    trained(c, "weapon:sword");
    const sword = makeItem("shortsword");
    sword.magic.enchanted = true;
    sword.magic.B = 2;
    c.items.push(sword);
    expect(attackProfile(c, sword).modifier).toBe(1);
    expect(attackProfile(c, sword).wounds).toBe(3);
  });
  it("два одинаковых магических усиления Силы не складываются", () => {
    const c = person();
    for (let i = 0; i < 2; i++) {
      const item = makeItem("dagger");
      item.name = "Пепел";
      item.magic.effectId = "Пепел";
      item.magic.enchanted = true;
      item.equipped = true;
      c.items.push(item);
    }
    expect(scores(c).strength).toBe(9);
  });
});

describe("Дротик, дистанция и пеший переход", () => {
  it("дротик обучается метанию, а не ближнему бою", () => {
    const c = person();
    const javelin = makeItem("javelins");
    expect(attackProfile(c, javelin).modifier).toBe(-1);
    expect(attackProfile(c, javelin, true).modifier).toBe(-1);
    trained(c, "weapon:javelin");
    expect(attackProfile(c, javelin).modifier).toBe(-1);
    expect(attackProfile(c, javelin, true).modifier).toBe(1);
  });
  it("штраф за среднюю и предельную дистанцию", () => {
    const c = person();
    trained(c, "weapon:shortbow");
    const bow = makeItem("shortbow");
    expect(attackProfile(c, bow, false, "close").modifier).toBe(1);
    expect(attackProfile(c, bow, false, "medium").modifier).toBe(0);
    expect(attackProfile(c, bow, false, "far").modifier).toBe(-1);
    expect(attackProfile(c, bow, false, "medium").rangePenalty).toBe(-1);
    expect(attackProfile(c, bow, false, "far").rangePenalty).toBe(-2);
  });
  it("дистанция не влияет на ближний бой", () => {
    const c = person();
    trained(c, "weapon:sword");
    const sword = makeItem("shortsword");
    expect(attackProfile(c, sword, false, "far").modifier).toBe(1);
    expect(attackProfile(c, sword, false, "far").rangePenalty).toBe(0);
  });
  it("пеший переход — 2 гекса, обременение и перегрузка уменьшают", () => {
    const c = person();
    expect(movement(c).day).toBe(2);
    c.items.push({ ...makeItem("rope"), quantity: 12 });
    expect(movement(c).day).toBe(1);
    c.items[0].quantity = 22;
    expect(movement(c).day).toBe(0.5);
  });
});

it("основной меч не отменяет группировку остальных мечей из цветного металла", () => {
  const c = person();
  const sword = makeItem("bastard");
  sword.magic.material = "Цветной металл";
  sword.quantity = 3;
  c.items.push(sword);
  makePrimary(c, sword.id);
  expect(inventoryLoad(c).load).toBe(1);
  sword.quantity = 2;
  c.items.push({ ...sword, id: "spare", quantity: 1, primary: false });
  expect(inventoryLoad(c).load).toBe(1);
});
