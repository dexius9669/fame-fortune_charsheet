import { describe, expect, it } from "vitest";
import { person, trained } from "./helpers";
import { catalogs, gearById, courseById } from "../src/data";
import {
  educationResult,
  makeStudy,
  completeStudy,
} from "../src/engine/education";
import { attackProfile } from "../src/engine/combat";
import { moneyValue } from "../src/engine/core";
import {
  buyItem,
  makeItem,
  undoPurchasePack,
  purchaseReturnReason,
  returnPurchase,
  recordReceivedStock,
  stockAdditionReason,
  transferItem,
  consumeSupply,
  containerCount,
  inventoryLoad,
  recoverAmmunition,
  splitItem,
  mergeItems,
  purchaseKey,
  sellItem,
  inventoryName,
} from "../src/engine/equipment";
import { shopGoods, purchaseReceipts } from "../src/presentation/shop";
import { studyTopic } from "../src/presentation/education";
import { exportCharacter, parseCharacterJson, validateCharacter } from "../src/storage";

const rich = () => {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  return c;
};
const weapons = (c: ReturnType<typeof person>) =>
  shopGoods(c, "", "weapon").map((x) => x.id);
const total = (c: ReturnType<typeof person>, id: string) =>
  c.items
    .filter((x) => x.catalogId === id && x.status === "owned")
    .reduce((n, x) => n + x.quantity, 0);

describe("POL-01/02: фактическая подготовка и предсказуемая сортировка", () => {
  it("без подготовки сохраняет исходный порядок", () => {
    expect(weapons(person())).toEqual(
      catalogs.gear.filter((x) => x.category === "weapon").map((x) => x.id),
    );
  });
  it.each(["dagger", "compositebow", "greatsword"])(
    "отдельный полный курс %s",
    (id) => {
      const c = person();
      trained(c, "weapon:" + id);
      expect(weapons(c)[0]).toBe(id);
    },
  );
  it("Егерь и отдельные курсы имеют равный приоритет, в порядке каталога", () => {
    const c = person();
    trained(c, "ranger");
    trained(c, "weapon:compositebow");
    trained(c, "weapon:dagger");
    expect(weapons(c).slice(0, 3)).toEqual([
      "dagger",
      "compositebow",
      "handaxe",
    ]);
  });
  it.each([
    ["soldier-spear", "spear"],
    ["soldier-crossbow", "crossbow"],
    ["sailor", "dagger"],
    ["soldier-bow", "longbow"],
  ])("профессия %s", (id, weapon) => {
    const c = person();
    trained(c, id, id === "soldier-bow" ? "longbow" : "Общий");
    expect(educationResult(c).weaponModifiers[weapon]).toBe(1);
    expect(weapons(c).indexOf(weapon)).toBeLessThan(weapons(c).indexOf("mace"));
  });
  it("сокращённый полный курс; промежуточный 0 после половины его срока", () => {
    const c = person();
    trained(c, "ranger");
    const e = makeStudy(c, "weapon:dagger");
    c.education.push(e);
    expect(e.assignedDays).toBe(90);
    e.completed = false;
    e.studiedDays = 45;
    expect(educationResult(c).weaponModifiers.dagger).toBe(0);
    expect(weapons(c).slice(0, 2)).toEqual(["handaxe", "dagger"]);
    e.studiedDays = 90;
    e.requirementsConfirmed = true;
    completeStudy(c, e.id);
    expect(weapons(c).slice(0, 2)).toEqual(["dagger", "handaxe"]);
  });
  it("родственные знания без курса не предоставляют владение", () => {
    const c = person();
    trained(c, "ranger");
    expect(educationResult(c).weaponModifiers.compositebow).toBeUndefined();
    expect(weapons(c)[0]).toBe("handaxe");
  });
  it("незавершённая профессия не выдаёт свои оружейные умения", () => {
    const c = person(),
      e = trained(c, "soldier-spear");
    e.completed = false;
    e.studiedDays = 600;
    expect(weapons(c)).toEqual(weapons(person()));
    e.weaponProgress.dagger = 90;
    expect(educationResult(c).weaponModifiers.dagger).toBe(0);
    expect(weapons(c)[0]).toBe("dagger");
  });
  it("Сила, ранения и магия не влияют на сортировку по владению", () => {
    const c = person();
    trained(c, "weapon:greatsword");
    c.traits.base.strength = 2;
    c.vitals.wounds = 1;
    const item = makeItem("greatsword");
    item.magic.enchanted = true;
    item.magic.B = 3;
    c.items.push(item);
    const before = structuredClone(c),
      attack = attackProfile(c, item);
    expect(weapons(c)[0]).toBe("greatsword");
    expect(attackProfile(c, item)).toEqual(attack);
    expect(c).toEqual(before);
  });
  it("изменение образования немедленно меняет порядок, в том числе в кампании", () => {
    const c = person();
    c.mode = "campaign";
    const e = makeStudy(c, "weapon:flail");
    c.education.push(e);
    expect(weapons(c)[0]).toBe("crossbow");
    e.studiedDays = e.assignedDays;
    e.requirementsConfirmed = true;
    completeStudy(c, e.id);
    expect(weapons(c)[0]).toBe("flail");
    c.education = [];
    expect(weapons(c)[0]).toBe("crossbow");
  });
  it("поиск, фильтр, общий каталог и доступность сохраняют приоритет", () => {
    const c = rich();
    trained(c, "weapon:compositebow");
    expect(shopGoods(c, "Лук").map((g) => g.id)).toEqual([
      "compositebow",
      "longbow",
      "shortbow",
    ]);
    expect(shopGoods(c, "", "", true).map((g) => g.id)).toEqual([
      "compositebow",
    ]);
    const original = catalogs.gear.filter((x) => x.category !== "weapon" && x.category !== "service");
    expect(shopGoods(c).filter((x) => x.category !== "weapon")).toEqual(
      original,
    );
    c.money = { gold: 0, silver: 0, bronze: 0 };
    expect(shopGoods(c, "", "weapon", false, true)).toHaveLength(0);
  });
});

describe("POL-04/05: оплаченные комплекты и безопасная отмена", () => {
  it.each([
    "dagger",
    "arrows",
    "bolts",
    "torches",
    "ration",
    "shirt-linen",
    "quiver",
    "mule",
  ])("счётчик %s: три комплекта и возврат по одному", (id) => {
    const c = rich(),
      budget = moneyValue(c.money),
      g = gearById[id];
    buyItem(c, id, 3);
    expect(total(c, id)).toBe(g.packSize * 3);
    expect(purchaseReceipts(c, id)[0].packs).toBe(3);
    for (let n = 2; n >= 0; n--) {
      const receipt = purchaseReceipts(c, id)[0];
      undoPurchasePack(c, receipt.id);
      expect(total(c, id)).toBe(g.packSize * n);
      expect(moneyValue(c.money)).toBe(budget - g.priceBronze! * n);
    }
    expect(purchaseReceipts(c, id)).toHaveLength(0);
  });
  it("унаследованные вещи не попадают в счётчик и не возвращаются", () => {
    const c = rich(),
      inherited = makeItem("dagger");
    inherited.name = "Кинжал деда";
    c.items.push(inherited);
    buyItem(c, "dagger");
    undoPurchasePack(c, purchaseReceipts(c, "dagger")[0].id);
    expect(c.items).toEqual([inherited]);
    expect(() => returnPurchase(c, inherited.id)).toThrow("вне начальной");
  });
  it("поштучная отмена после разделения между мулом, собой и хранилищем", () => {
    const c = rich();
    buyItem(c, "mule");
    const mule = c.companions[0];
    buyItem(c, "arrows", 3);
    const stock = c.items.find((x) => x.catalogId === "arrows")!;
    transferItem(c, stock.id, 11, mule.id);
    transferItem(c, stock.id, 12, "stashed");
    const paid = c.items.reduce((n, x) => n + x.paidBronze, 0),
      money = moneyValue(c.money);
    undoPurchasePack(c, stock.id);
    expect(total(c, "arrows")).toBe(40);
    expect(moneyValue(c.money)).toBe(money + 300);
    expect(c.items.reduce((n, x) => n + x.paidBronze, 0)).toBe(paid - 300);
    const key = purchaseKey(stock);
    const rest = c.items.find((x) => purchaseKey(x) === key)!;
    returnPurchase(c, rest.id);
    const after = moneyValue(c.money);
    returnPurchase(c, rest.id);
    expect(moneyValue(c.money)).toBe(after);
  });
  it.each(["consume", "given", "lost", "destroyed"])(
    "отмена запрещена после %s",
    (kind) => {
      const c = rich();
      buyItem(c, "arrows");
      const item = c.items[0];
      if (kind === "consume") consumeSupply(c, item.id);
      else item.status = kind as typeof item.status;
      const before = structuredClone(c);
      expect(purchaseReturnReason(c, item.id)).not.toBe("");
      expect(() => undoPurchasePack(c, item.id)).toThrow();
      expect(() => returnPurchase(c, item.id)).toThrow();
      expect(c).toEqual(before);
    },
  );
  it("загруженное животное нельзя отменить до распределения груза", () => {
    const c = rich();
    buyItem(c, "mule");
    buyItem(c, "rope");
    transferItem(c, c.items[1].id, 1, c.companions[0].id);
    expect(() => undoPurchasePack(c, c.items[0].id)).toThrow("груз");
  });
  it("покупка освоенного оружия не заменяет основное", () => {
    const c = rich();
    buyItem(c, "dagger");
    const primary = c.items[0].id;
    trained(c, "weapon:compositebow");
    buyItem(c, "compositebow");
    expect(c.items.find((x) => x.primary)!.id).toBe(primary);
  });
  it("кампанийная покупка и продажа не являются отменой", () => {
    const c = rich();
    c.mode = "campaign";
    const before = moneyValue(c.money);
    buyItem(c, "dagger");
    expect(() => returnPurchase(c, c.items[0].id)).toThrow("цену продажи");
    sellItem(c, c.items[0].id, 75);
    expect(moneyValue(c.money)).toBe(before - 200 + 75);
  });
});

describe("POL-08/09: конкретные запасы и специальные свойства", () => {
  it("восстановление по шаблону сохраняет адрес, а отсутствующий шаблон отклоняется", () => {
    const c = rich();
    buyItem(c, "arrows");
    c.mode = "campaign";
    const item = c.items[0];
    item.location = "stashed";
    recoverAmmunition(c, "arrows", 1, item.id);
    expect(item.quantity).toBe(21);
    expect(item.location).toBe("stashed");
    expect(() => recoverAmmunition(c, "arrows", 1, "missing")).toThrow();
    expect(c.items).toHaveLength(1);
  });
  it.each(["self", "stashed", "mule", "porter"])(
    "получение в запас %s сохраняет адрес и стоимость",
    (location) => {
      const c = rich();
      buyItem(c, "mule");
      c.mode = "campaign";
      if (location === "porter")
        c.companions.push({
          ...structuredClone(c.companions[0]),
          id: "porter",
          name: "Носильщик",
        });
      const stock = makeItem("arrows");
      stock.quantity = 19;
      stock.location = location === "mule" ? c.companions[0].id : location;
      c.items.push(stock);
      const before = inventoryLoad(c, stock.location).load;
      recordReceivedStock(c, stock.id);
      expect(stock.quantity).toBe(20);
      expect(stock.location).toBe(
        location === "mule" ? c.companions[0].id : location,
      );
      expect(inventoryLoad(c, stock.location).load).toBe(before);
      expect(c.items.filter((x) => x.catalogId === "arrows")).toHaveLength(1);
    },
  );
  it.each([
    ["arrows", "quiver", 20],
    ["bolts", "boltcase", 30],
  ] as const)("%s в %s: вместимость %i", (kind, containerId, capacity) => {
    const c = rich();
    buyItem(c, containerId);
    buyItem(c, kind);
    c.mode = "campaign";
    const container = c.items.find((x) => x.catalogId === containerId)!,
      stock = c.items.find((x) => x.catalogId === kind)!;
    consumeSupply(c, stock.id);
    recordReceivedStock(c, stock.id);
    expect(containerCount(c, container.id)).toBe(capacity);
    const before = structuredClone(c);
    expect(stockAdditionReason(c, stock.id)).toMatch("заполнена");
    expect(() => recordReceivedStock(c, stock.id)).toThrow();
    expect(c).toEqual(before);
  });
  it("серебряные зачарованные стрелы не превращаются в обычные", () => {
    const c = rich();
    buyItem(c, "arrows");
    c.mode = "campaign";
    const item = c.items[0];
    item.name = "Серебряные стрелы Гуннара";
    item.material = "silver";
    item.magic.enchanted = true;
    item.magic.B = 2;
    item.magic.M = 1;
    item.magic.gift = "Светятся";
    item.custom = {
      ...gearById.arrows,
      id: "silver-arrows",
      name: item.name,
      ammunitionType: "arrows",
    };
    const before = structuredClone(item),
      paid = item.paidBronze;
    recordReceivedStock(c, item.id);
    expect(item.quantity).toBe(before.quantity + 1);
    expect(item.paidBronze).toBe(paid);
    expect(item.magic).toEqual(before.magic);
    expect(item.custom).toEqual(before.custom);
    expect(item.material).toBe("silver");
    expect(c.items).toHaveLength(1);
    const other = makeItem("arrows");
    c.items.push(other);
    mergeItems(c, item.id);
    expect(c.items).toHaveLength(2);
    const part = splitItem(c, item.id, 1);
    mergeItems(c, part.id);
    expect(total(c, "arrows")).toBe(41);
    expect(
      parseCharacterJson(exportCharacter(c))
        .character.items.filter((x) => x.magic.enchanted)
        .every((x) => x.material === "silver"),
    ).toBe(true);
  });
  it("израсходованная запись возобновляется по своему адресу без новой покупки", () => {
    const c = rich();
    buyItem(c, "arrows");
    c.mode = "campaign";
    const item = c.items[0];
    item.quantity = 1;
    consumeSupply(c, item.id);
    const paid = item.paidBronze;
    recordReceivedStock(c, item.id);
    expect(item.quantity).toBe(1);
    expect(item.status).toBe("owned");
    expect(item.paidBronze).toBe(paid);
  });
  it("вне отряда запас не пополняется скрытно", () => {
    const c = rich();
    buyItem(c, "mule");
    c.mode = "campaign";
    c.companions[0].presence = "camp";
    const item = makeItem("arrows");
    item.location = c.companions[0].id;
    c.items.push(item);
    expect(() => recordReceivedStock(c, item.id)).toThrow("недоступен");
  });
  it("новый обычный запас не попадает в полный колчан", () => {
    const c = rich();
    buyItem(c, "quiver");
    buyItem(c, "arrows");
    c.mode = "campaign";
    recoverAmmunition(c, "arrows", 1);
    expect(containerCount(c, c.items[0].id)).toBe(20);
    expect(total(c, "arrows")).toBe(21);
    expect(
      c.items.find((x) => x.catalogId === "arrows" && !x.containerId)!
        .paidBronze,
    ).toBe(0);
  });
});

describe("POL-10/11 и разделы 23/24: номенклатура и совместимость", () => {
  it("названия предметов и уникальных вещей сохраняются дословно", () => {
    for (const g of catalogs.gear)
      expect(inventoryName(makeItem(g.id))).toBe(g.name);
    const item = makeItem("compositebow");
    item.name = "Песнь весны";
    expect(inventoryName(item)).toBe("Песнь весны");
  });
  it("специализации используют каталог, без технических идентификаторов", () => {
    const c = person();
    for (const id of ["longbow", "shortbow", "compositebow"])
      expect(studyTopic(makeStudy(c, "soldier-bow", id))).toBe(
        gearById[id].name,
      );
  });
  it("старое Владение Щитом: прежний ID, срок, метод и все преимущества", () => {
    const c = person();
    trained(c, "shield-training");
    const imported = validateCharacter(
      JSON.parse(exportCharacter(c)).character,
    );
    const e = educationResult(imported);
    expect(e.known.has("shield-training")).toBe(true);
    expect(e.entries[0].course.name).toBe("Владение Щитом");
    expect(courseById["shield-training"].days).toBe(180);
    expect(courseById["shield-training"].method).toContain("неформальное");
    expect(e.weaponModifiers).toEqual({});
    expect(e.entries[0].course.body).toContain("товарища");
    expect(e.entries[0].course.body).toContain("дополнительного БЗ");
  });
  it("отдельные реальные преимущества незавершённой профессии отделены от полной программы", () => {
    const c = person(),
      e = trained(c, "soldier-spear");
    e.completed = false;
    e.studiedDays = 200;
    e.weaponProgress.dagger = 90;
    const row = educationResult(c).entries[0];
    expect(row.complete).toBe(false);
    expect(row.grants).toEqual([]);
    expect(row.weaponModifiers).toEqual({ dagger: 0 });
  });
});
