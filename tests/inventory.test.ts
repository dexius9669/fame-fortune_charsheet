import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { person, trained, randomDice } from "./helpers";
import { type Character } from "../src/model/character";
import {
  ammunitionType,
  buyItem,
  carrierLoads,
  compatibleItems,
  consumeSupply,
  containerCount,
  defense,
  encumbrance,
  equip,
  fillContainer,
  inventoryLoad,
  isAccessible,
  itemDefinition,
  logistics,
  logisticsWarnings,
  makeItem,
  makePrimary,
  mergeItems,
  mountCarrier,
  moveCoins,
  movement,
  owned,
  partyMovement,
  purchaseKey,
  recoverAmmunition,
  removeCarrier,
  returnPurchase,
  sellItem,
  setWater,
  spendAmmunition,
  transferItem,
  useWeapon,
  changePurchasePacks,
} from "../src/engine/equipment";
import { moneyValue, woundLimit } from "../src/engine/core";
import { importJson, exportCharacter, validateCharacter } from "../src/storage";
import { rollInheritance } from "../src/engine/inheritance";
import { PrintSheet } from "../src/print/PrintSheet";
import { LoadSummary } from "../src/ui/Inventory";
const original = readFileSync(
  new URL("./fixtures/erzhan-v2.json", import.meta.url),
  "utf8",
);
const erzhan = () => importJson(original).characters[0];
const rich = () => {
  const c = person();
  c.money.gold = 100;
  return c;
};
const total = (c: Character, kind: string) =>
  owned(c)
    .filter((x) => ammunitionType(x) === kind)
    .reduce((n, x) => n + x.quantity, 0);
const stock = (c: Character, id: string) =>
  owned(c).filter((x) => itemDefinition(x).id === id);
const mule = (c: Character) => {
  const id = buyItem(c, "mule")!;
  return c.companions.find((x) => x.id === id)!;
};

describe("INV-01/02/03 автоматическая экипировка только новой покупки", () => {
  it.each([
    "shirt-linen",
    "boots",
    "gloves",
    "armor-medium",
    "backpack",
    "quiver",
    "boltcase",
  ])("первая и вторая вещь %s", (id) => {
    const c = rich();
    buyItem(c, id);
    expect(stock(c, id).filter((x) => x.equipped)).toHaveLength(1);
    buyItem(c, id);
    const rows = stock(c, id);
    if (!["quiver", "boltcase"].includes(id))
      expect(rows.filter((x) => x.equipped)).toHaveLength(1);
    expect(rows.reduce((n, x) => n + x.quantity, 0)).toBe(2);
    expect(inventoryLoad(c).load).toBeGreaterThanOrEqual(1);
  });
  it.each(["shirt-linen", "armor-medium", "backpack"])(
    "несколько экземпляров %s разделены",
    (id) => {
      const c = rich();
      buyItem(c, id, 3);
      const rows = stock(c, id);
      expect(
        rows.filter((x) => x.equipped).reduce((n, x) => n + x.quantity, 0),
      ).toBe(1);
      expect(
        rows.filter((x) => !x.equipped).reduce((n, x) => n + x.quantity, 0),
      ).toBe(2);
      expect(rows.reduce((n, x) => n + x.paidBronze, 0)).toBe(
        itemDefinition(rows[0]).priceBronze! * 3,
      );
    },
  );
  it.each([
    ["backpack", "sack"],
    ["sack", "backpack"],
  ])("одна сумка: %s затем %s", (first, second) => {
    const c = rich();
    buyItem(c, first);
    buyItem(c, second);
    expect(owned(c).filter((x) => x.equipped)).toHaveLength(1);
    expect(stock(c, first)[0].equipped).toBe(true);
    equip(c, stock(c, second)[0].id, true);
    expect(stock(c, first)[0].equipped).toBe(false);
  });
  it.each(["shirt-linen", "armor-medium"])(
    "ручное снятие %s сохраняется при другой покупке и импорте",
    (id) => {
      const c = rich();
      buyItem(c, id);
      const x = stock(c, id)[0];
      equip(c, x.id, false);
      buyItem(c, "rope");
      expect(x.equipped).toBe(false);
      expect(
        importJson(exportCharacter(c)).characters[0].items.find(
          (v) => v.id === x.id,
        )!.equipped,
      ).toBe(false);
    },
  );
  it("куртка, рубашка и доспех совместимы; обувь и сапоги нет", () => {
    const c = rich();
    for (const id of [
      "jacket",
      "shirt-linen",
      "armor-medium",
      "boots",
      "shoes",
    ])
      buyItem(c, id);
    expect(owned(c).filter((x) => x.equipped)).toHaveLength(4);
    equip(c, stock(c, "shoes")[0].id, true);
    expect(stock(c, "boots")[0].equipped).toBe(false);
  });
  it("надетая вещь снимается при переносе и не надевается обратно сама", () => {
    const c = rich(),
      m = mule(c);
    buyItem(c, "armor-medium");
    const armor = stock(c, "armor-medium")[0];
    transferItem(c, armor.id, 1, m.id);
    expect(armor.equipped).toBe(false);
    transferItem(c, armor.id, 1, "self");
    expect(armor.equipped).toBe(false);
  });
  it("бурдюк продаётся пустым, услуги не создают груза", () => {
    const c = rich();
    buyItem(c, "waterskin");
    c.mode = "campaign";
    buyItem(c, "bed-common");
    expect(stock(c, "waterskin")[0].full).toBe(false);
    expect(c.items.find((x) => x.catalogId === "bed-common")!.status).toBe(
      "used",
    );
  });
  it("покупка в кампании не меняет используемое снаряжение", () => {
    const c = rich();
    buyItem(c, "armor-light");
    c.mode = "campaign";
    buyItem(c, "armor-medium");
    expect(stock(c, "armor-medium")[0].equipped).toBe(false);
    expect(stock(c, "armor-light")[0].equipped).toBe(true);
  });
});
describe("INV-13/14 основное оружие и фактическое использование", () => {
  it("первое оружие основное; освоенное дополнительное не заменяет его", () => {
    const c = rich();
    trained(c, "weapon:compositebow");
    buyItem(c, "dagger");
    buyItem(c, "compositebow");
    expect(stock(c, "dagger")[0].primary).toBe(true);
    expect(stock(c, "compositebow")[0].primary).toBe(false);
    makePrimary(c, stock(c, "compositebow")[0].id);
    expect(owned(c).filter((x) => x.primary)).toHaveLength(1);
  });
  it("основное оружие на другом носильщике не освобождается от Нагрузки", () => {
    const c = rich(),
      m = mule(c);
    buyItem(c, "dagger");
    const x = stock(c, "dagger")[0];
    transferItem(c, x.id, 1, m.id);
    expect(x.primary).toBe(false);
    expect(inventoryLoad(c, m.id).load).toBe(1);
    transferItem(c, x.id, 1, "self");
    expect(x.primary).toBe(false);
    expect(() =>
      makePrimary(c, c.items.find((v) => v.catalogId === "mule")!.id),
    ).toThrow();
  });
  it("дротики остаются комплектом и не могут стать основным оружием", () => {
    const c = rich();
    c.money = { gold: 0, silver: 100, bronze: 0 };
    buyItem(c, "javelins");
    const x = stock(c, "javelins")[0];
    expect(x.primary).toBe(false);
    expect(() => makePrimary(c, x.id)).toThrow();
    expect(
      inventoryLoad(c).details.find((v) => v.ids.includes(x.id))!.load,
    ).toBe(1);
    x.primary = true;
    expect(
      inventoryLoad(c).details.find((v) => v.ids.includes(x.id))!.load,
    ).toBe(1);
  });
  it("щит проверяется по используемому оружию; льгота основного не переключается", () => {
    const c = rich();
    buyItem(c, "dagger");
    buyItem(c, "compositebow");
    buyItem(c, "shield");
    const dagger = stock(c, "dagger")[0],
      bow = stock(c, "compositebow")[0];
    useWeapon(c, dagger.id);
    expect(defense(c).modifier).toBe(1);
    const before = inventoryLoad(c).load;
    useWeapon(c, bow.id);
    expect(defense(c).modifier).toBe(0);
    expect(dagger.primary).toBe(true);
    expect(inventoryLoad(c).load).toBe(before);
  });
  it("ровно одна льгота при повреждённых ручных флагах двух основных", () => {
    const c = person();
    const a = makeItem("dagger"),
      b = makeItem("shortsword");
    a.primary = b.primary = true;
    c.items.push(a, b);
    expect(inventoryLoad(c).load).toBe(1);
  });
});
describe("INV-04/05/06 боеприпасы поштучно и явные ёмкости", () => {
  it.each([20, 40, 60])("покупка %i стрел", (q) => {
    const c = rich();
    buyItem(c, "arrows", q / 20);
    expect(total(c, "arrows")).toBe(q);
    expect(stock(c, "arrows").reduce((n, x) => n + x.paidBronze, 0)).toBe(
      (q / 20) * 300,
    );
  });
  it.each([30, 60, 90])("покупка %i болтов", (q) => {
    const c = rich();
    buyItem(c, "bolts", q / 30);
    expect(total(c, "bolts")).toBe(q);
  });
  it.each([
    ["arrows", "quiver", 20],
    ["bolts", "boltcase", 30],
  ] as const)("автозаполнение %s в %s", (kind, holder, size) => {
    const c = rich();
    buyItem(c, holder);
    const container = stock(c, holder)[0];
    buyItem(c, kind, 3);
    expect(containerCount(c, container.id)).toBe(size);
    expect(stock(c, kind).filter((x) => !x.containerId)[0].quantity).toBe(
      size * 2,
    );
    spendAmmunition(c, kind);
    buyItem(c, kind);
    expect(containerCount(c, container.id)).toBe(size);
    expect(total(c, kind)).toBe(size * 4 - 1);
  });
  it("покупка колчана после стрел не создаёт стрел и не берёт деньги повторно за стрелы", () => {
    const c = rich();
    buyItem(c, "arrows", 3);
    const before = moneyValue(c.money);
    buyItem(c, "quiver");
    expect(total(c, "arrows")).toBe(60);
    expect(moneyValue(c.money)).toBe(before - 100);
    expect(containerCount(c, stock(c, "quiver")[0].id)).toBe(20);
  });
  it("покупка колчана не забирает стрелы с мула", () => {
    const c = rich(),
      m = mule(c);
    buyItem(c, "arrows", 2, m.id);
    buyItem(c, "quiver");
    expect(containerCount(c, stock(c, "quiver")[0].id)).toBe(0);
    expect(stock(c, "arrows")[0].location).toBe(m.id);
  });
  it.each([
    ["arrows", "quiver", 20],
    ["bolts", "boltcase", 30],
  ] as const)("границы %s и контейнера", (kind, holder, size) => {
    for (const q of [0, 1, size - 1, size, size + 1, size * 2, size * 2 + 1]) {
      const c = person();
      const x = makeItem(kind);
      x.quantity = q;
      c.items.push(x);
      expect(inventoryLoad(c).load).toBe(Math.ceil(q / size));
      const container = makeItem(holder);
      c.items.push(container);
      fillContainer(c, container.id);
      expect(containerCount(c, container.id)).toBe(Math.min(q, size));
      expect(inventoryLoad(c).load).toBe(
        1 + Math.ceil(Math.max(0, q - size) / size),
      );
    }
  });
  it("семь выстрелов, ручное пополнение, отсутствие авто-пополнения", () => {
    const c = rich();
    buyItem(c, "quiver");
    buyItem(c, "arrows", 2);
    const q = stock(c, "quiver")[0];
    const paid = c.items.reduce((n, x) => n + x.paidBronze, 0);
    for (let i = 0; i < 7; i++) spendAmmunition(c, "arrows");
    expect(containerCount(c, q.id)).toBe(13);
    fillContainer(c, q.id);
    expect(containerCount(c, q.id)).toBe(20);
    expect(
      stock(c, "arrows")
        .filter((x) => !x.containerId)
        .reduce((n, x) => n + x.quantity, 0),
    ).toBe(13);
    expect(total(c, "arrows")).toBe(33);
    expect(c.items.reduce((n, x) => n + x.paidBronze, 0)).toBe(paid);
  });
  it("не переполняет, допускает смешанные свойства, сохраняет магические стрелы", () => {
    const c = person(),
      q = makeItem("quiver"),
      normal = makeItem("arrows"),
      special = makeItem("arrows");
    normal.quantity = 8;
    special.quantity = 12;
    special.name = "Отравленные стрелы";
    special.notes = "Яд";
    special.magic.enchanted = true;
    special.magic.B = 2;
    c.items.push(q, normal, special);
    fillContainer(c, q.id);
    expect(containerCount(c, q.id)).toBe(20);
    expect(c.items).toHaveLength(3);
    expect(compatibleItems(normal, special)).toBe(false);
    expect(inventoryLoad(c).load).toBe(1);
    const extra = makeItem("arrows");
    extra.quantity = 1;
    c.items.push(extra);
    expect(() => transferItem(c, extra.id, 1, "self", q.id)).toThrow();
    expect(total(c, "arrows")).toBe(21);
    const copy = importJson(exportCharacter(c)).characters[0];
    expect(copy.items.find((x) => x.id === special.id)!.magic.B).toBe(2);
  });
  it("совместимые 8+12 дают один комплект; на разных носильщиках два", () => {
    const c = person(),
      a = makeItem("arrows"),
      b = makeItem("arrows");
    a.quantity = 8;
    b.quantity = 12;
    c.items.push(a, b);
    expect(inventoryLoad(c).load).toBe(1);
    b.location = "mule";
    expect(inventoryLoad(c).load + inventoryLoad(c, "mule").load).toBe(2);
  });
  it("особые россыпи с разными свойствами не сливаются", () => {
    const c = person(),
      a = makeItem("arrows"),
      b = makeItem("arrows");
    a.quantity = 8;
    b.quantity = 12;
    b.notes = "Серебряные";
    c.items.push(a, b);
    expect(inventoryLoad(c).load).toBe(2);
    mergeItems(c, a.id);
    expect(c.items).toHaveLength(2);
  });
  it("стрельба без колчана и расход последней стрелы не создают отрицательного запаса", () => {
    const c = person(),
      x = makeItem("arrows");
    x.quantity = 1;
    c.items.push(x);
    spendAmmunition(c, "arrows");
    expect(total(c, "arrows")).toBe(0);
    expect(() => spendAmmunition(c, "arrows")).toThrow();
    expect(inventoryLoad(c).load).toBe(0);
    recoverAmmunition(c, "arrows", 1);
    expect(total(c, "arrows")).toBe(1);
  });
  it("возврат колчана не удаляет отдельно купленные стрелы", () => {
    const c = rich();
    buyItem(c, "quiver");
    buyItem(c, "arrows");
    const q = stock(c, "quiver")[0];
    returnPurchase(c, q.id);
    expect(total(c, "arrows")).toBe(20);
    expect(stock(c, "arrows")[0].containerId).toBe("");
  });
});
describe("INV-07/08 разделение, стоимость и груз", () => {
  it.each([
    "arrows",
    "torches",
    "ration",
    "waterskin",
    "javelins",
    "spikes",
    "pitons",
  ])("перенос одной единицы %s", (id) => {
    const c = rich(),
      m = mule(c);
    buyItem(c, id, 2);
    const x = stock(c, id)[0],
      before = x.quantity,
      paid = x.paidBronze;
    transferItem(c, x.id, 1, m.id);
    expect(stock(c, id).reduce((n, v) => n + v.quantity, 0)).toBe(before);
    expect(stock(c, id).find((v) => v.location === m.id)!.quantity).toBe(1);
    expect(stock(c, id).reduce((n, v) => n + v.paidBronze, 0)).toBe(paid);
  });
  it("возврат после разделения нескольких комплектов ровно один раз", () => {
    const c = rich(),
      m = mule(c),
      budget = moneyValue(c.money);
    buyItem(c, "arrows", 3);
    const x = stock(c, "arrows")[0];
    const receipt = purchaseKey(x);
    transferItem(c, x.id, 20, m.id);
    transferItem(c, x.id, 1, "stashed");
    const fragment = stock(c, "arrows").find((v) => v.location === m.id)!;
    returnPurchase(c, fragment.id);
    expect(moneyValue(c.money)).toBe(budget);
    expect(c.items.some((v) => purchaseKey(v) === receipt)).toBe(false);
    returnPurchase(c, fragment.id);
    expect(moneyValue(c.money)).toBe(budget);
  });
  it("разные покупки не дают повторного возврата и не теряют историю", () => {
    const c = rich();
    buyItem(c, "arrows");
    buyItem(c, "arrows");
    const [a, b] = stock(c, "arrows");
    returnPurchase(c, a.id);
    expect(total(c, "arrows")).toBe(20);
    expect(b.paidBronze).toBe(300);
    returnPurchase(c, b.id);
    expect(total(c, "arrows")).toBe(0);
  });
  it("не выводит текущее наличие из исторических комплектов", () => {
    const c = rich();
    buyItem(c, "arrows", 3);
    consumeSupply(c, stock(c, "arrows")[0].id);
    expect(() => changePurchasePacks(c, stock(c, "arrows")[0].id, 2)).toThrow();
    expect(total(c, "arrows")).toBe(59);
  });
  it("состояния, заметки и магические свойства сохраняются при разделении", () => {
    const c = rich(),
      m = mule(c);
    const x = makeItem("waterskin");
    x.quantity = 3;
    x.full = true;
    x.notes = "Вода из источника";
    x.magic.enchanted = true;
    x.magic.notes = "Не портится";
    c.items.push(x);
    transferItem(c, x.id, 1, m.id);
    const part = stock(c, "waterskin").find((v) => v.location === m.id)!;
    expect(part.full).toBe(true);
    expect(part.notes).toBe(x.notes);
    expect(part.magic).toEqual(x.magic);
    expect(part.id).not.toBe(x.id);
  });
  it("перенос колчана переносит содержимое без дублирования", () => {
    const c = rich(),
      m = mule(c);
    buyItem(c, "quiver");
    buyItem(c, "arrows");
    const q = stock(c, "quiver")[0];
    transferItem(c, q.id, 1, m.id);
    expect(total(c, "arrows")).toBe(20);
    expect(stock(c, "arrows")[0].location).toBe(m.id);
    expect(inventoryLoad(c, m.id).load).toBe(1);
    validateCharacter(c);
  });
  it("возвращённые части объединяются с сохранением суммы оплаты", () => {
    const c = rich(),
      m = mule(c);
    buyItem(c, "arrows", 3);
    const a = stock(c, "arrows")[0];
    const id = transferItem(c, a.id, 20, m.id);
    transferItem(c, id, 20, "self");
    expect(stock(c, "arrows")).toHaveLength(1);
    expect(stock(c, "arrows")[0].paidBronze).toBe(900);
  });
});
describe("INV-09 животные и всадник", () => {
  it("покупка двух мулов даёт два ID и независимый груз без личной Нагрузки животного", () => {
    const c = rich();
    buyItem(c, "mule", 2);
    expect(c.companions).toHaveLength(2);
    expect(new Set(c.companions.map((x) => x.id)).size).toBe(2);
    const [a, b] = c.companions;
    buyItem(c, "rope", 2, a.id);
    buyItem(c, "rope", 1, b.id);
    expect(inventoryLoad(c, a.id).load).toBe(2);
    expect(inventoryLoad(c, b.id).load).toBe(1);
    expect(() => equip(c, c.items[0].id, true)).toThrow();
  });
  it("всадник учитывает оружие, доспех, щит и рюкзак, одежда уже включена", () => {
    const c = rich(),
      m = mule(c);
    for (const id of [
      "dagger",
      "armor-medium",
      "shield",
      "backpack",
      "shirt-linen",
    ])
      buyItem(c, id);
    const cargo = carrierLoads(c)[0].load;
    mountCarrier(c, m.id, true);
    const result = carrierLoads(c)[0];
    expect(result.load).toBe(cargo + 10 + inventoryLoad(c, "self", true).load);
    expect(result.riderLoad - inventoryLoad(c).load).toBe(12);
    expect(stock(c, "dagger")[0].location).toBe("self");
    mountCarrier(c, m.id, false);
    expect(carrierLoads(c)[0].load).toBe(cargo);
  });
  it.each([
    [17, 0, 1],
    [18, 0, 1],
    [19, 1, 0.5],
    [35, 1, 0.5],
    [36, 2, 0.25],
  ])("груз мула %i", (q, rank, factor) => {
    const c = rich(),
      m = mule(c),
      x = makeItem("rope");
    x.quantity = q;
    x.location = m.id;
    c.items.push(x);
    const result = carrierLoads(c)[0];
    expect(result.rank).toBe(rank);
    expect(result.factor).toBe(factor);
    expect(result.run === null).toBe(rank === 2);
  });
  it("лагерь исключает животное, его припасы и скорость из актуального отряда", () => {
    const c = rich(),
      m = mule(c);
    buyItem(c, "ration", 1, m.id);
    buyItem(c, "waterskin", 3, m.id);
    setWater(c, stock(c, "waterskin")[0].id, 1);
    m.speed = 0.1;
    expect(logistics(c).food).toBe(7);
    expect(partyMovement(c).day).toBeLessThan(1);
    m.presence = "camp";
    expect(logistics(c).food).toBe(0);
    expect(logistics(c).water).toBe(0);
    expect(isAccessible(c, m.id)).toBe(false);
    expect(partyMovement(c).day).toBeGreaterThan(1);
  });
  it("удаление с грузом предлагает явный адрес, не оставляет осиротевших записей", () => {
    const c = rich(),
      m = mule(c);
    buyItem(c, "rope", 2, m.id);
    const other = makeItem("pole");
    other.sharedWith = [m.id];
    c.items.push(other);
    removeCarrier(c, m.id, "stashed");
    expect(c.companions).toHaveLength(0);
    expect(stock(c, "rope")[0].location).toBe("stashed");
    expect(other.sharedWith).toEqual([]);
    validateCharacter(c);
  });
  it("отмена покупки животного с грузом блокируется до переноса", () => {
    const c = rich(),
      m = mule(c);
    buyItem(c, "rope", 1, m.id);
    expect(() => returnPurchase(c, m.id)).toThrow();
    transferItem(c, stock(c, "rope")[0].id, 1, "self");
    returnPurchase(c, m.id);
    expect(c.companions).toHaveLength(0);
    validateCharacter(c);
  });
  it("продажа животного не оставляет самостоятельного носильщика", () => {
    const c = rich(),
      m = mule(c);
    c.mode = "campaign";
    sellItem(c, m.id, 1000);
    expect(c.companions).toHaveLength(0);
    expect(c.items.find((x) => x.id === m.id)!.status).toBe("given");
    validateCharacter(c);
  });
  it("транспорт требует упряжку и сохраняет ограничение безопасности", () => {
    const c = rich(),
      m = mule(c);
    buyItem(c, "cart");
    const cart = c.companions.find((x) => x.kind === "transport")!;
    expect(partyMovement(c).restrictions.join(" ")).toContain("упряжка");
    m.draftFor = cart.id;
    expect(partyMovement(c).day).toBeGreaterThan(0);
    const rope = makeItem("rope");
    rope.quantity = 61;
    rope.location = cart.id;
    c.items.push(rope);
    expect(carrierLoads(c).find((x) => x.id === cart.id)!.unsafe).toBe(true);
  });
});
describe("INV-12 нагрузка и раздельная логистика", () => {
  it.each([0, 1, 199, 200, 201, 400, 401])("%i монет", (q) => {
    const c = person();
    c.money.bronze = q;
    expect(inventoryLoad(c).load).toBe(Math.ceil(q / 200));
  });
  it.each([0, 1, 6, 7, 8, 14, 15])("%i рационов", (q) => {
    const c = person(),
      x = makeItem("ration");
    x.quantity = q;
    c.items.push(x);
    expect(inventoryLoad(c).load).toBe(Math.ceil(q / 7));
  });
  it.each([1, 6, 7])("%i пустых бурдюков", (q) => {
    const c = person(),
      x = makeItem("waterskin");
    x.quantity = q;
    c.items.push(x);
    expect(inventoryLoad(c).load).toBe(Math.ceil(q / 6));
    setWater(c, x.id, 0.25);
    expect(inventoryLoad(c).load).toBe(q);
  });
  it.each([
    [10, 0],
    [11, 0],
    [12, 1],
    [21, 1],
    [22, 2],
    [23, 2],
  ])("личная граница %i", (load, rank) =>
    expect(encumbrance(load, 11).rank).toBe(rank),
  );
  it("совместно переносимый груз 5 на двоих: по 3", () => {
    const c = person(),
      x = makeItem("pole");
    x.loadOverride = 5;
    x.sharedWith = ["mule"];
    c.items.push(x);
    expect(inventoryLoad(c).load).toBe(3);
    expect(inventoryLoad(c, "mule").load).toBe(3);
  });
  it("человеческая пища не заменяет корм; вода отряда не дублируется", () => {
    const c = erzhan(),
      l = logistics(c);
    expect(l.food).toBe(7);
    expect(l.consumers[0].foodDays).toBe(7);
    expect(l.consumers[1].foodDays).toBe(0);
    expect(l.water).toBe(1);
    expect(l.waterRate).toBe(4);
    expect(l.waterDays).toBe(0);
    expect(logisticsWarnings(c).join(" ")).toContain("корм");
  });
});
describe("INV-11 Ержан и миграция", () => {
  it("исходный JSON: 40 стрел, 10/11, 7/18, деньги, предел и экипировка", () => {
    const c = erzhan();
    expect(c.schemaVersion).toBe(3);
    expect(c.rulesVersion).toBe("3.3.15");
    expect(c.traits.base.strength).toBe(7);
    expect(woundLimit(c)).toBe(3);
    expect(c.money).toEqual({ gold: 0, silver: 2, bronze: 60 });
    expect(movement(c).capacity).toBe(11);
    expect(movement(c).load).toBe(10);
    expect(carrierLoads(c)[0].load).toBe(7);
    expect(total(c, "arrows")).toBe(40);
    expect(stock(c, "arrows")[0].purchasePacks).toBe(3);
    expect(stock(c, "arrows")[0].paidBronze).toBe(900);
    expect(stock(c, "compositebow")[0].primary).toBe(true);
    expect(stock(c, "armor-medium")[0].equipped).toBe(true);
    expect(stock(c, "backpack")[0].equipped).toBe(true);
    expect(containerCount(c, stock(c, "quiver")[0].id)).toBe(0);
  });
  it("20 из 40 стрел в колчан: 10/11 и 6/18", () => {
    const c = erzhan(),
      q = stock(c, "quiver")[0];
    transferItem(c, stock(c, "arrows")[0].id, 20, "self", q.id);
    expect(containerCount(c, q.id)).toBe(20);
    expect(total(c, "arrows")).toBe(40);
    expect(inventoryLoad(c).load).toBe(10);
    expect(carrierLoads(c)[0].load).toBe(6);
    validateCharacter(c);
  });
  it("отдельная копия с 60: 11/11, 6/18, семь выстрелов и пополнение до 53", () => {
    const c = erzhan(),
      q = stock(c, "quiver")[0],
      a = stock(c, "arrows")[0];
    a.quantity = 60;
    transferItem(c, a.id, 20, "self", q.id);
    transferItem(c, a.id, 20, "self");
    expect(inventoryLoad(c).load).toBe(11);
    expect(carrierLoads(c)[0].load).toBe(6);
    for (let i = 0; i < 7; i++) spendAmmunition(c, "arrows");
    fillContainer(c, q.id);
    expect(containerCount(c, q.id)).toBe(20);
    expect(
      stock(c, "arrows").find((x) => x.location === "self" && !x.containerId)!
        .quantity,
    ).toBe(13);
    expect(total(c, "arrows")).toBe(53);
    const copy = importJson(exportCharacter(c)).characters[0];
    expect(total(copy, "arrows")).toBe(53);
    expect(inventoryLoad(copy).load).toBe(11);
    expect(carrierLoads(copy)[0].load).toBe(6);
    expect(copy.money).toEqual(c.money);
    expect(copy.items).toEqual(c.items);
    expect(total(erzhan(), "arrows")).toBe(40);
  });
  it("незавершённая закупка, ручное снятие и несколько животных сохраняются", () => {
    const c = rich();
    buyItem(c, "mule", 2);
    buyItem(c, "armor-medium");
    equip(c, stock(c, "armor-medium")[0].id, false);
    const copy = importJson(exportCharacter(c)).characters[0];
    expect(copy.mode).toBe("creation");
    expect(copy.companions).toHaveLength(2);
    expect(stock(copy, "armor-medium")[0].equipped).toBe(false);
  });
  it("печать и экран используют тот же расчёт, содержимое и основной лук", () => {
    const c = erzhan(),
      q = stock(c, "quiver")[0];
    transferItem(c, stock(c, "arrows")[0].id, 20, "self", q.id);
    const print = renderToStaticMarkup(PrintSheet({ c, compact: false })),
      screen = renderToStaticMarkup(LoadSummary({ c }));
    expect(screen).toContain("10/11");
    expect(print).toContain("20/20");
    expect(print).toContain("6/18");
    expect(print).toContain("Основное оружие");
  });
  it("меч заклинаний без колдовства выдаётся немедленно и даёт спасбросок +1", () => {
    const c = person();
    c.age = 40;
    c.generation.doubled = true;
    rollInheritance(c, randomDice(4, 4, 6, 6, 1, 1, 1, 1, 1));
    const sword = c.items.find((x) => x.magic.gift === "Меч заклинаний")!;
    expect(sword).toBeDefined();
    equip(c, sword.id, true);
    expect(defense(c).magicSave).toBe(1);
    expect(c.magic.arts).toHaveLength(0);
  });
});

describe("монеты между носильщиками и хранилищем", () => {
  it("делит монеты с сохранением металлов и суммарной стоимости", () => {
    const c = rich(),
      m = mule(c);
    c.money = { gold: 0, silver: 0, bronze: 401 };
    moveCoins(c, "self", m.id, "bronze", 200);
    expect(c.money.bronze).toBe(201);
    expect(m.coins.bronze).toBe(200);
    expect(inventoryLoad(c).load).toBe(2);
    expect(inventoryLoad(c, m.id).load).toBe(1);
    moveCoins(c, "self", "stashed", "bronze", 1);
    expect(inventoryLoad(c).load).toBe(1);
    expect(inventoryLoad(c, "stashed").load).toBe(1);
    const copy = importJson(exportCharacter(c)).characters[0];
    expect(copy.coinPiles![0].coins.bronze).toBe(1);
    moveCoins(copy, "stashed", "self", "bronze", 1);
    expect(copy.money.bronze).toBe(201);
  });
});

describe("дополнительные проверки сохранности", () => {
  it("перенос группы разных покупок сохраняет обе оплаты и отдельную отмену", async () => {
    const { inventoryGroups, transferStock } = await import(
      "../src/engine/equipment"
    );
    const c = rich(),
      m = mule(c);
    buyItem(c, "arrows");
    buyItem(c, "arrows");
    const arrows = stock(c, "arrows"),
      receipts = arrows.map(purchaseKey);
    expect(inventoryGroups(arrows)).toHaveLength(1);
    transferStock(
      c,
      arrows.map((x) => x.id),
      30,
      m.id,
    );
    expect(total(c, "arrows")).toBe(40);
    expect(
      stock(c, "arrows")
        .filter((x) => x.location === m.id)
        .reduce((n, x) => n + x.quantity, 0),
    ).toBe(30);
    for (const receipt of receipts) {
      const row = c.items.find((x) => purchaseKey(x) === receipt)!;
      returnPurchase(c, row.id);
    }
    expect(total(c, "arrows")).toBe(0);
  });
  it("при удалении животного кошелёк и отдельные монеты сохраняются по адресу", () => {
    const c = rich(),
      m = mule(c);
    m.coins.silver = 201;
    c.coinPiles = [
      { id: "pile", location: m.id, coins: { gold: 1, silver: 0, bronze: 0 } },
    ];
    const sumBefore = moneyValue(c.money) + 20100 + 10000;
    removeCarrier(c, m.id, "stashed");
    expect(c.companions).toHaveLength(0);
    expect(c.coinPiles!.every((x) => x.location === "stashed")).toBe(true);
    expect(inventoryLoad(c, "stashed").load).toBe(2);
    expect(
      moneyValue(c.money) +
        c.coinPiles!.reduce((n, x) => n + moneyValue(x.coins), 0),
    ).toBe(sumBefore);
    validateCharacter(c);
  });
  it("невозможный перенос не меняет ни количество, ни деньги, ни расположение", async () => {
    const { transferStock } = await import("../src/engine/equipment");
    const c = rich();
    buyItem(c, "arrows", 2);
    buyItem(c, "quiver");
    const before = structuredClone(c);
    const a = stock(c, "arrows").filter((x) => !x.containerId);
    expect(() =>
      transferStock(
        c,
        a.map((x) => x.id),
        20,
        "self",
        stock(c, "quiver")[0].id,
      ),
    ).toThrow();
    expect(c).toEqual(before);
  });
  it("полностью израсходованные стрелы не возвращаются при повторном импорте", () => {
    const c = rich();
    buyItem(c, "arrows");
    for (let i = 0; i < 20; i++) spendAmmunition(c, "arrows");
    const copy = importJson(exportCharacter(c)).characters[0];
    expect(total(copy, "arrows")).toBe(0);
    expect(copy.items[0].purchasePacks).toBe(1);
    expect(copy.items[0].paidBronze).toBe(300);
  });
  it("использованный колчан в лагере не пополняется из доступного личного запаса", () => {
    const c = rich(),
      m = mule(c);
    buyItem(c, "quiver");
    const q = stock(c, "quiver")[0];
    transferItem(c, q.id, 1, m.id);
    buyItem(c, "arrows");
    m.presence = "camp";
    expect(() => fillContainer(c, q.id)).toThrow();
    expect(containerCount(c, q.id)).toBe(0);
  });
});

describe("явные действия кампании", () => {
  it("Купить и надеть заменяет старый доспех только по явной команде", () => {
    const c = rich();
    buyItem(c, "armor-light");
    c.mode = "campaign";
    buyItem(c, "armor-medium", 1, "self", true);
    expect(stock(c, "armor-medium")[0].equipped).toBe(true);
    expect(stock(c, "armor-light")[0].equipped).toBe(false);
  });
  it("Купить и использовать выбирает оружие для боя, сохраняя прежнее основное", () => {
    const c = rich();
    buyItem(c, "dagger");
    c.mode = "campaign";
    buyItem(c, "compositebow", 1, "self", true);
    expect(c.combat.activeWeaponId).toBe(stock(c, "compositebow")[0].id);
    expect(stock(c, "dagger")[0].primary).toBe(true);
  });
});

describe("печатная Нагрузка группы", () => {
  it("объединённые 8+12 стрел помечены одной группой в обеих строках", () => {
    const c = person(),
      a = makeItem("arrows"),
      b = makeItem("arrows");
    a.quantity = 8;
    b.quantity = 12;
    c.items.push(a, b);
    expect(inventoryLoad(c).load).toBe(1);
    const html = renderToStaticMarkup(PrintSheet({ c, compact: false }));
    expect(html.match(/Нагрузка группы: 1/g)).toHaveLength(2);
  });
});
