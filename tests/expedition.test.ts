import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseCharacterJson, exportCharacter } from "../src/storage";
import {
  inventoryLoad,
  movement,
  carrierLoads,
  owned,
  itemDefinition,
  buyItem,
  makeItem,
  waterAmount,
  containerCount,
  returnPurchase,
} from "../src/engine/equipment";
import {
  loadView,
  transferBatch,
  setWaterStock,
  waterStock,
  assignHarness,
  harnessOptions,
  recommendations,
} from "../src/engine/expedition";
import { moneyValue, woundLimit } from "../src/engine/core";
import { person } from "./helpers";
const albert = () =>
  parseCharacterJson(
    readFileSync(new URL("./fixtures/albert-v3.json", import.meta.url), "utf8"),
  ).character;
const maguss = () =>
  parseCharacterJson(
    readFileSync(new URL("./fixtures/maguss-v3.json", import.meta.url), "utf8"),
  ).character;
const rich = () => {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  return c;
};
it("Альберт: исходные данные и строки Нагрузки", () => {
  const c = albert();
  expect(movement(c).load).toBe(22);
  expect(carrierLoads(c)[0].load).toBe(9);
  expect(woundLimit(c)).toBe(3);
  expect(moneyValue(c.money)).toBe(1040);
  const skins = c.items.filter((x) => x.catalogId === "waterskin");
  expect(
    loadView(
      c,
      skins.map((x) => x.id),
    ).load,
  ).toBe(5);
  const arrows = c.items.filter(
    (x) => x.catalogId === "arrows" && !x.containerId,
  );
  expect(arrows).toHaveLength(4);
  for (const row of arrows) expect(loadView(c, [row.id]).load).toBe(1);
  expect(
    loadView(
      c,
      arrows.map((x) => x.id),
    ).load,
  ).toBe(4);
});
it("совместное округление 10+10 и ёмкость без двойного учёта", () => {
  const c = rich();
  c.money = { gold: 0, silver: 0, bronze: 0 };
  for (let i = 0; i < 2; i++) {
    const a = makeItem("arrows");
    a.quantity = 10;
    c.items.push(a);
  }
  expect(
    loadView(
      c,
      c.items.map((x) => x.id),
    ).load,
  ).toBe(1);
  expect(loadView(c, [c.items[0].id]).shared).toBe(true);
});
it("неопределённая Нагрузка оберегов не становится нулём", () => {
  const c = albert();
  for (const x of c.items.filter((x) => x.magic.enchanted))
    expect(loadView(c, [x.id]).unknown).toBe(true);
});
it("Альберт: единый перенос 22/11 → 8/11, 9/24 → 23/24 сохраняет деньги и квитанции", () => {
  const c = albert(),
    ids = owned(c)
      .filter(
        (x) =>
          x.location === "self" &&
          (["waterskin", "pole", "bedroll", "crowbar", "hammer"].includes(
            itemDefinition(x).id,
          ) ||
            (x.catalogId === "arrows" && !x.containerId)),
      )
      .map((x) => ({ id: x.id, quantity: x.quantity }));
  const before = structuredClone(c),
    horse = c.companions[0].id;
  transferBatch(c, ids, horse);
  expect(movement(c).load).toBe(8);
  expect(carrierLoads(c)[0].load).toBe(23);
  expect(c.money).toEqual(before.money);
  for (const x of before.items) {
    const next = c.items.find((y) => y.id === x.id)!;
    expect(next.quantity).toBe(x.quantity);
    expect(next.magic).toEqual(x.magic);
    expect(next.paidBronze).toBe(x.paidBronze);
    expect(next.purchasePacks).toBe(x.purchasePacks);
    expect(next.waterLevel).toBe(x.waterLevel);
  }
  expect(parseCharacterJson(exportCharacter(c)).character).toEqual(c);
});
it("массовый перенос атомарен при ошибке последней позиции", () => {
  const c = albert(),
    before = structuredClone(c);
  expect(() =>
    transferBatch(
      c,
      [
        { id: c.items[3].id, quantity: 1 },
        { id: "missing", quantity: 1 },
      ],
      c.companions[0].id,
    ),
  ).toThrow();
  expect(c).toEqual(before);
});
it("колчан переносится с содержимым без повторного переноса выбранных стрел", () => {
  const c = rich();
  buyItem(c, "quiver");
  buyItem(c, "arrows");
  buyItem(c, "mule");
  const box = c.items.find((x) => x.catalogId === "quiver")!,
    ammo = c.items.find((x) => x.containerId === box.id)!;
  transferBatch(
    c,
    [
      { id: box.id, quantity: 1 },
      { id: ammo.id, quantity: ammo.quantity },
    ],
    c.companions[0].id,
  );
  expect(containerCount(c, box.id)).toBe(20);
  expect(ammo.quantity).toBe(20);
  expect(c.items.find((x) => x.id === ammo.id)?.containerId).toBe(box.id);
});
it("начальная покупка на животное сохраняет собственную экипировку и квитанцию", () => {
  const c = rich();
  buyItem(c, "mule");
  const id = buyItem(c, "arrows", 4, c.companions[0].id);
  expect(c.items.find((x) => x.id === id)?.location).toBe(c.companions[0].id);
  expect(c.items.find((x) => x.id === id)?.equipped).toBe(false);
  const balance = moneyValue(c.money);
  returnPurchase(c, id);
  expect(moneyValue(c.money)).toBe(balance + 1200);
});
it("пять бурдюков: массовое и частичное наполнение без новой покупки", () => {
  const c = rich();
  buyItem(c, "waterskin", 5);
  const ids = c.items
      .filter((x) => x.catalogId === "waterskin")
      .map((x) => x.id),
    money = moneyValue(c.money);
  setWaterStock(c, ids, 3, 1);
  setWaterStock(
    c,
    c.items
      .filter((x) => x.catalogId === "waterskin" && !waterAmount(x))
      .map((x) => x.id),
    1,
    0.5,
  );
  expect(
    waterStock(
      c,
      c.items.filter((x) => x.catalogId === "waterskin").map((x) => x.id),
    ),
  ).toMatchObject({ quantity: 5, full: 3, partial: 1, empty: 1, water: 3.5 });
  expect(moneyValue(c.money)).toBe(money);
  expect(
    c.items.reduce(
      (n, x) => n + (x.catalogId === "waterskin" ? x.quantity : 0),
      0,
    ),
  ).toBe(5);
});
it("нельзя наполнить бурдюки отсутствующего носильщика", () => {
  const c = maguss();
  for (const a of c.companions) a.presence = "away";
  const ids = c.items
      .filter((x) => x.catalogId === "waterskin")
      .map((x) => x.id),
    before = structuredClone(c);
  expect(() => setWaterStock(c, ids, 5, 1)).toThrow();
  expect(c).toEqual(before);
});
it("магусс: мул запрягается в телегу; лодка исключена", () => {
  const c = maguss(),
    mule = c.companions.find((x) => x.kind === "animal")!,
    cart = c.companions.find((x) => x.kind === "transport")!;
  expect(harnessOptions(c, cart.id).some((x) => x.id === mule.id)).toBe(true);
  assignHarness(c, cart.id, [mule.id]);
  expect(c.companions.find((x) => x.id === mule.id)?.draftFor).toBe(cart.id);
  c.money.gold = 100;
  buyItem(c, "boat");
  const boat = c.companions.at(-1)!;
  expect(() => assignHarness(c, boat.id, [mule.id])).toThrow();
});
it("рекомендации используют припасы экспедиции и устойчивые идентификаторы", () => {
  const c = albert(),
    r = recommendations(c);
  expect(new Set(r.map((x) => x.id)).size).toBe(r.length);
  expect(r.find((x) => x.id === "light")).toBeUndefined();
  expect(r.filter((x) => x.id.startsWith("ammo:arrows"))).toHaveLength(0);
});
describe.each([
  [1, 1],
  [19, 1],
  [20, 1],
  [21, 2],
  [80, 4],
])("стрелы %s", (quantity, load) => {
  it("движок и представление", () => {
    const c = person();
    c.money = { gold: 0, silver: 0, bronze: 0 };
    const x = makeItem("arrows");
    x.quantity = quantity;
    c.items.push(x);
    expect(inventoryLoad(c).load).toBe(load);
    expect(loadView(c, [x.id]).load).toBe(load);
  });
});

describe("LOG-07: параметры, совместимость и целостность упряжки", () => {
  it.each([
    ["mule", 18, 3, 1, 3],
    ["draft-horse", 24, 4, 2, 5],
    ["warhorse", 20, 4, 2, 5],
    ["camel", 24, 4, 2, 4],
    ["elephant", 100, 2, 6, 20],
    ["elephant-armored", 100, 2, 6, 20],
    ["cart", 60, 3, 0, 0],
    ["wagon", 120, 3, 0, 0],
    ["boat", 40, 3, 0, 0],
  ] as const)(
    "%s: исходные параметры извлекаются из правил",
    (id, capacity, speed, feed, water) => {
      const c = rich();
      c.money.gold = 10000;
      buyItem(c, id);
      expect(c.companions[0]).toMatchObject({ capacity, speed, feed, water });
    },
  );
  it("повозка: одна или две лошади; мул и верблюд исключены, третье животное отклоняется атомарно", () => {
    const c = rich();
    buyItem(c, "wagon");
    buyItem(c, "draft-horse", 3);
    buyItem(c, "mule");
    buyItem(c, "camel");
    const wagon = c.companions[0].id,
      horses = c.companions
        .filter((x) => x.name.startsWith("Лошадь"))
        .map((x) => x.id);
    expect(harnessOptions(c, wagon).map((x) => x.id)).toEqual(horses);
    assignHarness(c, wagon, [horses[0]]);
    assignHarness(c, wagon, horses.slice(0, 2));
    const before = structuredClone(c);
    expect(() => assignHarness(c, wagon, horses)).toThrow();
    expect(c).toEqual(before);
  });
  it("одно животное не тянет два транспорта и не движет телегу в отсутствие", () => {
    const c = rich();
    buyItem(c, "cart", 2);
    buyItem(c, "mule");
    const carts = c.companions.filter((x) => x.kind === "transport"),
      mule = c.companions.find((x) => x.kind === "animal")!;
    assignHarness(c, carts[0].id, [mule.id]);
    expect(() => assignHarness(c, carts[1].id, [mule.id])).toThrow();
    mule.presence = "away";
    expect(carrierLoads(c).find((x) => x.id === carts[0].id)?.actualSpeed).toBe(
      0,
    );
  });
  it("телега не получает скорость от несовместимой старой записи; лодка не требует упряжки", () => {
    const c = rich();
    buyItem(c, "cart");
    buyItem(c, "camel");
    buyItem(c, "boat");
    c.companions[1].draftFor = c.companions[0].id;
    expect(carrierLoads(c)[0].actualSpeed).toBe(0);
    expect(carrierLoads(c)[2].actualSpeed).toBe(3);
    c.companions[2].speed = 4;
    expect(carrierLoads(c)[2].actualSpeed).toBe(4);
    c.companions[2].upstream = true;
    expect(carrierLoads(c)[2].actualSpeed).toBe(2);
  });
});
describe.each([
  [5, 0, 1],
  [6, 0, 1],
  [7, 0, 2],
  [5, 1, 5],
  [1, 1, 1],
])("бурдюки %s, доля воды %s", (quantity, level, load) => {
  it("строки совпадают с движком", () => {
    const c = person();
    const x = makeItem("waterskin");
    x.quantity = quantity;
    x.waterLevel = level;
    c.items.push(x);
    expect(loadView(c, [x.id]).load).toBe(load);
  });
});
it("разделение воды сохраняет общую стоимость, а отмена возвращает исходную квитанцию один раз", () => {
  const c = rich();
  buyItem(c, "waterskin", 5);
  const id = c.items[0].id,
    paid = c.items[0].paidBronze;
  setWaterStock(c, [id], 2, 0.5);
  expect(c.items.reduce((n, x) => n + x.paidBronze, 0)).toBe(paid);
  expect(c.items.reduce((n, x) => n + x.purchasePacks, 0)).toBe(5);
  const money = moneyValue(c.money);
  returnPurchase(c, id);
  expect(moneyValue(c.money)).toBe(money + paid);
});
