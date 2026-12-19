import { exportCharacter, importJson } from "../src/storage";
import { educationResult, makeStudy } from "../src/engine/education";
import { moneyValue } from "../src/engine/core";
import { describe, expect, it } from "vitest";
import { person, trained } from "./helpers";
import { catalogs, courseById } from "../src/data";
import {
  educationOffer,
  educationAvailability,
} from "../src/presentation/education";
import { shopGoods, purchaseReceipts } from "../src/presentation/shop";
import {
  ammunitionVariants,
  ammunitionSignature,
  buyItem,
  makeItem,
  spendAmmunition,
  splitItem,
  transferItem,
  containerCount,
  inventoryLoad,
  consumeSupply,
  recordReceivedStock,
  fillContainer,
  recoverAmmunition,
  purchasePackReturnReason,
  undoPurchasePack,
  returnPurchase,
  changePurchasePacks,
} from "../src/engine/equipment";
import { count } from "../src/ui/text";
import { fmtDays } from "../src/engine/core";
import { rest } from "../src/engine/magic";

const rich = () => {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  return c;
};

describe("POL-R01: область действия фильтра оружия", () => {
  it.each(["armor", "shield", "clothing", "provisions"])(
    "категория %s",
    (category) => {
      const c = rich();
      trained(c, "weapon:dagger");
      expect(shopGoods(c, "", category, true)).toEqual(
        shopGoods(c, "", category),
      );
    },
  );
});
describe("POL-R02: специализации", () => {
  it.each([
    "riding",
    "veterinary",
    "animal-training",
    "breeder",
    "ship-role",
    "sailor",
    "soldier-bow",
  ])("новая специализация %s", (id) => {
    const c = rich();
    trained(c, id, id === "soldier-bow" ? "shortbow" : "Первая область");
    c.mode = "campaign";
    const topic = id === "soldier-bow" ? "longbow" : "Другая область";
    expect(educationOffer(c, courseById[id], topic).available).toBe(true);
  });
});
it("POL-R03: неоднородный запас требует выбора и не меняется", () => {
  const c = rich();
  c.mode = "campaign";
  const ordinary = makeItem("arrows"),
    silver = makeItem("arrows");
  silver.material = "silver";
  c.items.push(ordinary, silver);
  const before = structuredClone(c);
  expect(() => spendAmmunition(c, "arrows")).toThrow("Выберите");
  expect(c).toEqual(before);
});
it("POL-R04: квитанция различает частичную и полную отмену", () => {
  const c = rich();
  buyItem(c, "arrows", 3);
  c.items[0].paidBronze = 1000;
  const receipt = purchaseReceipts(c)[0];
  expect(receipt.reason).toBe("");
  expect(receipt).toHaveProperty(
    "packReason",
    "Эту покупку можно отменить только целиком через историю закупки.",
  );
});
describe("POL-R05: услуги только в кампании", () => {
  it("исключены из всего начального каталога и поиска", () => {
    const c = rich();
    expect(shopGoods(c).some((g) => g.category === "service")).toBe(false);
    for (const service of catalogs.gear.filter((g) => g.category === "service"))
      expect(shopGoods(c, service.name)).not.toContainEqual(service);
  });
  it("движок не списывает деньги и не создаёт начальную услугу", () => {
    const c = rich(),
      before = structuredClone(c);
    const service = catalogs.gear.find(
      (g) => g.category === "service" && g.priceBronze !== null,
    )!;
    expect(() => buyItem(c, service.id)).toThrow("Услуги");
    expect(c).toEqual(before);
  });
});
describe("POL-R06: русское время и дробные значения", () => {
  it.each([
    [3600, "10 лет"],
    [1800, "5 лет"],
    [500, "1 год 4 месяца 20 дней"],
    [42, "1 месяц 12 дней"],
    [0, "0 дней"],
  ])("%s дней", (days, expected) => {
    expect(fmtDays(days as number)).toBe(expected);
  });
  it("дроби имеют запятую и родительный падеж единственного числа", () => {
    expect(count(1.5, "ранение", "ранения", "ранений")).toBe("1,5 ранения");
  });
});

// Related paths are exercised through the same public commands as the UI.
describe("POL-R01: совместимость фильтров в обоих режимах", () => {
  it.each(["creation", "campaign"] as const)("режим %s", (mode) => {
    const c = rich();
    c.mode = mode;
    trained(c, "weapon:compositebow");
    expect(shopGoods(c, "Лук", "", true).map((g) => g.id)).toEqual([
      "compositebow",
    ]);
    expect(shopGoods(c, "Лук", "weapon", true).map((g) => g.id)).toEqual([
      "compositebow",
    ]);
    c.money = { gold: 0, silver: 0, bronze: 0 };
    expect(shopGoods(c, "", "weapon", true, true)).toEqual([]);
    c.education = [];
    expect(shopGoods(c, "", "weapon", true)).toEqual([]);
    expect(shopGoods(c, "", "armor", true).length).toBeGreaterThan(0);
  });
});

describe("POL-R02: конечные и открытые специализации", () => {
  const engineerTopics = [
    "Гражданская",
    "Военная",
    "Морская гражданская",
    "Морская военная",
  ];
  it.each(engineerTopics)("после %s инженерии", (first) => {
    const c = rich();
    c.mode = "campaign";
    const initial = educationAvailability(c, courseById.engineer);
    expect(initial.offers.map((x) => x.topic)).toEqual(engineerTopics);
    expect(initial.offers.every((x) => x.offer.time === 1800)).toBe(true);
    trained(c, "engineer", first);
    const other = engineerTopics.find((x) => x !== first)!;
    const next = educationAvailability(c, courseById.engineer);
    expect(next.available).toBe(true);
    expect(next.selected?.topic).toBe(other);
    expect(next.selected?.offer.time).toBe(1350);
    expect(educationOffer(c, courseById.engineer, first).available).toBe(false);
    for (const topic of engineerTopics.filter((x) => x !== first))
      trained(c, "engineer", topic);
    expect(educationAvailability(c, courseById.engineer).available).toBe(false);
  });
  it("незавершённая область не сокращает другую и не дублируется", () => {
    const c = rich();
    c.mode = "campaign";
    const partial = makeStudy(c, "engineer", "Гражданская");
    partial.studiedDays = 900;
    c.education.push(partial);
    expect(
      educationOffer(c, courseById.engineer, "Гражданская").available,
    ).toBe(false);
    expect(educationOffer(c, courseById.engineer, "Военная").time).toBe(1800);
    expect(educationResult(c).known.has("engineer:гражданская")).toBe(false);
  });
  it("бюджет проверяется отдельно для каждой специализации", () => {
    const c = rich();
    trained(c, "engineer", "Гражданская");
    expect(educationAvailability(c, courseById.engineer).available).toBe(false);
    expect(educationOffer(c, courseById.engineer, "Военная").budgetError).toBe(
      true,
    );
  });
  for (const first of ["shortbow", "longbow", "compositebow"])
    it.each(["shortbow", "longbow", "compositebow"].filter((x) => x !== first))(
      `${first} → %s: отдельный курс 6 месяцев`,
      (next) => {
        const c = rich();
        c.mode = "campaign";
        trained(c, "soldier-bow", first);
        const before = educationResult(c);
        expect(before.weaponModifiers[next]).toBeUndefined();
        const offer = educationOffer(c, courseById["soldier-bow"], next);
        expect(offer.available).toBe(true);
        expect(offer.entry.courseId).toBe("weapon:" + next);
        expect(offer.time).toBe(180);
        expect(
          educationAvailability(c, courseById["soldier-bow"]).available,
        ).toBe(true);
        offer.entry.requirementsConfirmed = true;
        offer.entry.studiedDays = 90;
        c.education.push(offer.entry);
        expect(educationResult(c).weaponModifiers[next]).toBe(0);
        expect(educationResult(c).known.has("weapon:" + next)).toBe(false);
        offer.entry.completed = true;
        expect(educationResult(c).weaponModifiers[next]).toBe(1);
        expect(educationResult(c).weaponModifiers.dagger).toBe(1);
        expect(
          c.education.filter((e) => e.courseId === "soldier-bow"),
        ).toHaveLength(1);
      },
    );
  it.each([
    "language",
    "lore",
    "riding",
    "veterinary",
    "animal-training",
    "breeder",
    "ship-role",
    "sailor",
    "craft:музыкант",
    "craft:художник",
    "craft:оценщик",
  ])("открытая область %s не исчерпывается", (id) => {
    const c = rich();
    c.mode = "campaign";
    trained(c, id, "Первая область");
    expect(educationAvailability(c, courseById[id]).available).toBe(true);
    expect(
      educationOffer(c, courseById[id], " первая область ").available,
    ).toBe(false);
    expect(educationOffer(c, courseById[id], "Вторая область").available).toBe(
      true,
    );
    expect(educationOffer(c, courseById[id], "").available).toBe(false);
    expect(c.education).toHaveLength(1);
  });
  it("грамотность выбирается среди известных устных языков", () => {
    const c = rich();
    c.mode = "campaign";
    trained(c, "literacy", "Общий");
    trained(c, "language", "Эльфийский");
    const offers = educationAvailability(c, courseById.literacy);
    expect(offers.available).toBe(true);
    expect(offers.selected?.topic.toLowerCase()).toBe("эльфийский");
    expect(
      educationOffer(c, courseById.literacy, "Неизвестный").available,
    ).toBe(false);
    trained(c, "literacy", "Эльфийский");
    expect(educationAvailability(c, courseById.literacy).available).toBe(false);
  });
});

describe("POL-R03: однородность, доступность и свойства боеприпасов", () => {
  it("стоимость и квитанции не разделяют обычные стрелы", () => {
    const c = rich();
    buyItem(c, "quiver");
    buyItem(c, "arrows");
    buyItem(c, "arrows");
    const [inside, outside] = c.items.filter((x) => x.catalogId === "arrows");
    outside.paidBronze = 123;
    expect(ammunitionVariants(c, "arrows")).toHaveLength(1);
    const paid = c.items.map((x) => x.paidBronze);
    spendAmmunition(c, "arrows");
    expect(inside.quantity).toBe(19);
    expect(outside.quantity).toBe(20);
    expect(containerCount(c, c.items[0].id)).toBe(19);
    expect(c.items.map((x) => x.paidBronze)).toEqual(paid);
  });
  it.each(["material", "enchantment", "magic-extension", "poison", "custom"])(
    "существенное свойство %s",
    (kind) => {
      const c = rich();
      c.mode = "campaign";
      const a = makeItem("arrows"),
        b = makeItem("arrows");
      if (kind === "material") b.material = "silver";
      if (kind === "enchantment") {
        b.magic.enchanted = true;
        b.magic.B = 2;
      }
      if (kind === "magic-extension") b.magic.element = "Пламя";
      if (kind === "poison") b.poison = { name: "Яд", potency: 2 };
      if (kind === "custom")
        b.custom = {
          ...catalogs.gear.find((g) => g.id === "arrows")!,
          material: "Кость",
        };
      c.items.push(a, b);
      expect(a.name).toBe(b.name);
      expect(ammunitionVariants(c, "arrows")).toHaveLength(2);
      const original = structuredClone(b);
      spendAmmunition(c, "arrows", b.id);
      expect(a.quantity).toBe(20);
      expect(b).toEqual({ ...original, quantity: 19 });
      expect(importJson(exportCharacter(c)).characters[0].items).toEqual(
        c.items,
      );
    },
  );
  it("порядок свойств расширения не создаёт разновидность", () => {
    const a = makeItem("arrows"),
      b = makeItem("arrows");
    a.poison = { strength: 2, name: "Яд" };
    b.poison = { name: "Яд", strength: 2 };
    expect(ammunitionSignature(a)).toBe(ammunitionSignature(b));
  });
  it.each([
    ["arrows", "quiver", 20],
    ["bolts", "boltcase", 30],
  ] as const)("%s: разные разновидности в %s", (kind, container, cap) => {
    const c = rich();
    buyItem(c, container);
    buyItem(c, kind);
    const box = c.items[0],
      ordinary = c.items[1];
    const special = splitItem(c, ordinary.id, 5);
    special.material = "silver";
    c.mode = "campaign";
    expect(ammunitionVariants(c, kind).map((v) => v.quantity)).toEqual([
      cap - 5,
      5,
    ]);
    const original = structuredClone(c);
    expect(() => spendAmmunition(c, kind)).toThrow("Выберите");
    expect(c).toEqual(original);
    for (let i = 0; i < 5; i++) spendAmmunition(c, kind, special.id);
    expect(containerCount(c, box.id)).toBe(cap - 5);
    expect(ammunitionVariants(c, kind)).toHaveLength(1);
    spendAmmunition(c, kind);
    expect(ordinary.quantity).toBe(cap - 6);
    recordReceivedStock(c, special.id);
    expect(special.material).toBe("silver");
    expect(containerCount(c, box.id)).toBe(cap - 5);
  });
  it("мул и хранилище не являются личным боезапасом", () => {
    const c = rich();
    buyItem(c, "mule");
    buyItem(c, "arrows");
    const item = c.items[1];
    item.material = "silver";
    transferItem(c, item.id, 20, c.companions[0].id);
    c.items.push({ ...makeItem("arrows"), location: "stashed" });
    expect(ammunitionVariants(c, "arrows")).toEqual([]);
    const before = structuredClone(c);
    expect(() => spendAmmunition(c, "arrows", item.id)).toThrow(
      "Нет доступных",
    );
    expect(c).toEqual(before);
  });
  it("граница нагрузки 21 → 20 и последний боеприпас", () => {
    const c = rich();
    c.money = { gold: 0, silver: 0, bronze: 0 };
    const item = makeItem("arrows");
    item.quantity = 21;
    c.items.push(item);
    expect(inventoryLoad(c, "self").load).toBe(2);
    spendAmmunition(c, "arrows");
    expect(inventoryLoad(c, "self").load).toBe(1);
    for (let i = 0; i < 20; i++) spendAmmunition(c, "arrows");
    expect(inventoryLoad(c, "self").load).toBe(0);
    expect(ammunitionVariants(c, "arrows")).toEqual([]);
    expect(() => spendAmmunition(c, "arrows")).toThrow();
  });
  it("пополнение, заполнение и перенос сохраняют свойства конкретного запаса", () => {
    const c = rich();
    buyItem(c, "quiver");
    const item = makeItem("arrows");
    item.quantity = 5;
    item.material = "silver";
    item.poison = "Яд";
    c.items.push(item);
    c.mode = "campaign";
    recoverAmmunition(c, "arrows", 1, item.id);
    fillContainer(c, c.items[0].id, "self");
    const stock = c.items.find((x) => x.material === "silver")!;
    expect(stock.quantity).toBe(6);
    expect(stock.poison).toBe("Яд");
    expect(stock.containerId).toBe(c.items[0].id);
    expect(stock.paidBronze).toBe(0);
  });
});

describe("POL-R04: единый контракт отмены", () => {
  it("нецелая цена: частичная блокируется, полная возвращает точную оплату один раз", () => {
    const c = rich();
    buyItem(c, "arrows", 3);
    const item = c.items[0];
    item.paidBronze = 1000;
    transferItem(c, item.id, 7, "stashed");
    const money = moneyValue(c.money),
      before = structuredClone(c);
    expect(purchasePackReturnReason(c, item.id)).toContain("только целиком");
    expect(() => undoPurchasePack(c, item.id)).toThrow("только целиком");
    expect(c).toEqual(before);
    returnPurchase(c, item.id);
    expect(moneyValue(c.money)).toBe(money + 1000);
    returnPurchase(c, item.id);
    expect(moneyValue(c.money)).toBe(money + 1000);
  });
  it("выбирает сохранную делимую квитанцию среди других покупок", () => {
    const c = rich();
    buyItem(c, "arrows");
    buyItem(c, "arrows", 3);
    c.items[1].paidBronze = 1000;
    const receipts = purchaseReceipts(c, "arrows"),
      valid = [...receipts].reverse().find((r) => !r.packReason)!;
    expect(valid.id).toBe(c.items[0].id);
    const money = moneyValue(c.money);
    undoPurchasePack(c, valid.id);
    expect(moneyValue(c.money)).toBe(money + 300);
    expect(c.items).toHaveLength(1);
    expect(c.items[0].paidBronze).toBe(1000);
  });
  it("израсходованная и наследованная вещь не возвращает деньги", () => {
    const c = rich();
    buyItem(c, "arrows");
    consumeSupply(c, c.items[0].id);
    const found = makeItem("arrows");
    c.items.push(found);
    const before = structuredClone(c);
    for (const item of c.items) {
      expect(purchasePackReturnReason(c, item.id)).not.toBe("");
      expect(() => undoPurchasePack(c, item.id)).toThrow();
    }
    expect(c).toEqual(before);
  });
  it("отмена ёмкости оставляет отдельно купленное содержимое и его оплату", () => {
    const c = rich();
    buyItem(c, "quiver");
    buyItem(c, "arrows");
    const box = c.items[0],
      item = structuredClone(c.items[1]);
    undoPurchasePack(c, box.id);
    expect(c.items[0]).toEqual({ ...item, containerId: "" });
  });
});
describe("POL-R05: история и кампанийные услуги", () => {
  it.each(
    catalogs.gear
      .filter((g) => g.category === "service" && g.priceBronze !== null)
      .map((g) => g.id),
  )("%s: цена и история сохраняются", (id) => {
    const c = rich();
    c.mode = "campaign";
    const money = moneyValue(c.money);
    expect(shopGoods(c, "", "service").some((g) => g.id === id)).toBe(true);
    buyItem(c, id);
    const historical = structuredClone(c.items[0]);
    expect(historical.status).toBe("used");
    expect(moneyValue(c.money)).toBe(money - historical.paidBronze);
    c.mode = "creation";
    const before = structuredClone(c);
    expect(() => buyItem(c, id)).toThrow("Услуги");
    expect(() => changePurchasePacks(c, historical.id, 2)).toThrow("Услуги");
    expect(c).toEqual(before);
    expect(importJson(exportCharacter(c)).characters[0].items[0]).toEqual(
      historical,
    );
  });
});

it("3.3.22: уход лекаря и «Спаситель жизни» не дают удвоение заживления ×4", () => {
  const c = person();
  c.vitals.initialWoundLimit = 4;
  c.vitals.wounds = 3;
  const sword = makeItem("shortsword");
  sword.equipped = true;
  sword.magic.gift = "Спаситель жизни";
  c.items.push(sword);
  rest(c, 24, true, true);
  expect(c.vitals.wounds).toBe(1);
});

it("POL-R04: прежняя команда изменения комплектов использует общую проверку и фактическую оплату", () => {
  const c = rich();
  buyItem(c, "arrows", 3);
  const item = c.items[0];
  item.paidBronze = 1000;
  const before = structuredClone(c);
  expect(() => changePurchasePacks(c, item.id, 2)).toThrow("только целиком");
  expect(c).toEqual(before);
  item.paidBronze = 600;
  const money = moneyValue(c.money);
  changePurchasePacks(c, item.id, 2);
  expect(moneyValue(c.money)).toBe(money + 200);
  expect(item.paidBronze).toBe(400);
  item.status = "used";
  const spent = structuredClone(c);
  expect(() => changePurchasePacks(c, item.id, 1)).toThrow("израсходована");
  expect(c).toEqual(spent);
});
