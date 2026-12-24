import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { person } from "./helpers";
import type { Character, Companion } from "../src/model/character";
import {
  buyItem,
  carrierHasCargo,
  carrierLoads,
  equipmentWarnings,
  inventoryLoad,
  logistics,
  logisticsWarnings,
  makeItem,
  moveCoins,
  mountCarrier,
  partyMovement,
  personCarrier,
  removeCarrier,
  sellCarrier,
  transferItem,
} from "../src/engine/equipment";
import {
  exportCharacter,
  parseCharacterJson,
  validateCharacter,
} from "../src/storage";
import {
  inventoryLocations,
  porterLoadText,
} from "../src/ui/inventory/presentation";
import { InventoryPorters } from "../src/ui/inventory/InventoryPorters";
import { PorterRemovalDialog } from "../src/ui/inventory/PorterRemovalDialog";
import { LoadSummary } from "../src/ui/LoadSummary";
import { TransferItemDialog } from "../src/ui/inventory/TransferItemDialog";
import { purchasePreview } from "../src/ui/Shop";
import { LoadComparison } from "../src/ui/ExpeditionControls";
import { InventoryCarriers } from "../src/ui/inventory/InventoryCarriers";
import { Companions } from "../src/ui/Campaign";

const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const props = (c: Character) => ({ c, change: () => {}, notice: () => {} });
const roundtrip = (c: Character) =>
  parseCharacterJson(exportCharacter(c)).character;
const loadSummary = (c: Character) =>
  plain(renderToStaticMarkup(createElement(LoadSummary, { c })));
/** Свободный носильщик: такую запись создаёт «Добавить носильщика». */
function porter(
  c: Character,
  name = "Илья",
  overrides: Partial<Companion> = {},
) {
  const record: Companion = {
    id: `porter-${c.companions.length + 1}`,
    name,
    kind: "companion",
    capacity: 0,
    speed: 0,
    roundSpeed: 0,
    feed: 0,
    water: 0,
    rider: false,
    passengers: 0,
    coins: { gold: 0, silver: 0, bronze: 0 },
    notes: "",
    presence: "party",
    ...overrides,
  };
  c.companions.push(record);
  return record;
}
function rope(c: Character, quantity: number, location = "self") {
  const row = makeItem("rope");
  row.quantity = quantity;
  row.location = location;
  c.items.push(row);
  return row;
}
const coinTotals = (c: Character) => ({
  money: { ...c.money },
  piles: (c.coinPiles ?? [])
    .map((x) => ({ ...x.coins }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  own: c.companions.map((x) => ({ ...x.coins })),
  total:
    c.money.gold * 20000 +
    c.money.silver * 200 +
    c.money.bronze +
    (c.coinPiles ?? []).reduce(
      (n, x) =>
        n + x.coins.gold * 20000 + x.coins.silver * 200 + x.coins.bronze,
      0,
    ) +
    c.companions.reduce(
      (n, x) =>
        n + x.coins.gold * 20000 + x.coins.silver * 200 + x.coins.bronze,
      0,
    ),
});

describe("XVIII-09: человек — носильщик, а не животное и не транспорт", () => {
  it("вид записи делит носильщиков на людей и животных/транспорт", () => {
    expect(personCarrier("companion")).toBe(true);
    expect(personCarrier("mentor")).toBe(true);
    expect(personCarrier("animal")).toBe(false);
    expect(personCarrier("transport")).toBe(false);
  });
  it("новая запись с нулевыми параметрами не показывает «0/0 · Перегрузка»", () => {
    const c = person();
    const p = porter(c);
    const row = carrierLoads(c).find((x) => x.id === p.id)!;
    expect(row).toMatchObject({
      load: 0,
      capacity: 0,
      capacityKnown: false,
      riderLoad: 0,
      encumbranceName: "Обычное",
      rank: 0,
      factor: 1,
      unsafe: false,
      present: true,
    });
    expect(row.actualSpeed).toBe(0);
    expect(row.actualRoundSpeed).toBe(0);
    expect(row.run).toBeNull();
  });
  it("Илья не роняет скорость отряда с 2 гексов до 0", () => {
    const c = person();
    expect(partyMovement(c).day).toBe(2);
    porter(c);
    expect(partyMovement(c).day).toBe(2);
    expect(partyMovement(c).restrictions).toEqual([]);
  });
  it("прежний наставник с заметкой и отметкой всадника не получает транспортную Нагрузку", () => {
    const c = person();
    const mentor = porter(c, "Старый наставник", {
      kind: "mentor",
      notes: "Условия найма: доля добычи",
      rider: true,
      passengers: 2,
      speed: 0,
      roundSpeed: 0,
      feed: 5,
      water: 3,
    });
    rope(c, 2, mentor.id);
    const row = carrierLoads(c).find((x) => x.id === mentor.id)!;
    expect(row.load).toBe(2);
    expect(row.riderLoad).toBe(0);
    expect(row.rank).toBe(0);
    expect(row.encumbranceName).toBe("Обычное");
    expect(partyMovement(c).day).toBe(2);
    expect(logistics(c).consumers).toHaveLength(1);
    expect(logistics(c).consumers[0].id).toBe("self");
    const warnings = logisticsWarnings(c).join(" ");
    expect(warnings).not.toContain("скакун");
    expect(loadSummary(c)).not.toContain("Всадник со снаряжением");
    // Сохранённые значения JSON не переписываются молча.
    expect(mentor).toMatchObject({
      kind: "mentor",
      rider: true,
      passengers: 2,
      notes: "Условия найма: доля добычи",
    });
    const restored = roundtrip(c);
    expect(restored.companions[0]).toMatchObject({
      id: mentor.id,
      kind: "mentor",
      rider: true,
      passengers: 2,
      notes: "Условия найма: доля добычи",
    });
    expect(carrierLoads(restored)[0].load).toBe(2);
  });
  it("неподходящая Вместимость: неизвестная не даёт степени, известная даёт", () => {
    const c = person();
    const p = porter(c, "Илья", { capacity: 12 });
    rope(c, 4, p.id);
    expect(carrierLoads(c).find((x) => x.id === p.id)).toMatchObject({
      load: 4,
      capacityKnown: true,
      rank: 0,
      encumbranceName: "Обычное",
    });
    rope(c, 9, p.id);
    expect(carrierLoads(c).find((x) => x.id === p.id)).toMatchObject({
      load: 13,
      rank: 1,
      encumbranceName: "Обременение",
    });
    rope(c, 11, p.id);
    expect(carrierLoads(c).find((x) => x.id === p.id)).toMatchObject({
      load: 24,
      rank: 2,
      encumbranceName: "Перегрузка",
    });
  });
  it("201 монета у носильщика даёт 2 единицы Нагрузки", () => {
    const c = person();
    c.money.bronze = 201;
    const p = porter(c);
    moveCoins(c, "self", p.id, "bronze", 201);
    expect(c.money.bronze).toBe(0);
    expect(inventoryLoad(c, p.id).load).toBe(2);
    expect(carrierLoads(c).find((x) => x.id === p.id)!.load).toBe(2);
    expect(carrierLoads(c).find((x) => x.id === p.id)!.rank).toBe(0);
  });
});

describe("XVIII-09: посадка и продажа человека отклоняются без изменений", () => {
  it("посадка человека не меняет лист", () => {
    const c = person();
    const p = porter(c, "Илья", { rider: true, passengers: 2 });
    rope(c, 1, p.id);
    const before = structuredClone(c);
    expect(() => mountCarrier(c, p.id, true)).toThrow();
    expect(() => mountCarrier(c, p.id, false)).toThrow();
    expect(c).toEqual(before);
  });
  it("продажа человека не меняет лист и не начисляет деньги", () => {
    const c = person();
    c.mode = "campaign";
    c.money.bronze = 15;
    const p = porter(c, "Илья");
    rope(c, 1, p.id);
    const before = structuredClone(c);
    expect(() => sellCarrier(c, p.id, "stashed", false, 500)).toThrow();
    expect(c).toEqual(before);
    expect(c.money.bronze).toBe(15);
    expect(c.companions.some((x) => x.id === p.id)).toBe(true);
  });
  it("посадка на мула и продажа коня сохраняются", () => {
    const rider = person();
    rider.money.gold = 100;
    rider.generation.capitalRoll = [6, 6];
    buyItem(rider, "mule");
    rider.money = { gold: 0, silver: 0, bronze: 0 };
    const mule = rider.companions[0];
    const cargo = carrierLoads(rider)[0].load;
    mountCarrier(rider, mule.id, true);
    expect(carrierLoads(rider)[0].riderLoad).toBe(10);
    expect(carrierLoads(rider)[0].load).toBe(cargo + 10);
    mountCarrier(rider, mule.id, false);
    expect(carrierLoads(rider)[0].load).toBe(cargo);

    const seller = person();
    seller.mode = "campaign";
    seller.money.gold = 100;
    seller.generation.capitalRoll = [6, 6];
    buyItem(seller, "warhorse");
    const horse = seller.companions[0];
    seller.money = { gold: 0, silver: 0, bronze: 0 };
    sellCarrier(seller, horse.id, "stashed", false, 300);
    expect(seller.money.bronze).toBe(300);
    expect(seller.companions).toHaveLength(0);
  });
  it("удаление человека — единственное действие без выручки", () => {
    const c = person();
    c.mode = "campaign";
    c.money.bronze = 7;
    const p = porter(c, "Илья");
    const cargo = rope(c, 1, p.id);
    removeCarrier(c, p.id, "self");
    expect(c.money).toEqual({ gold: 0, silver: 0, bronze: 7 });
    expect(c.companions).toHaveLength(0);
    expect(cargo.location).toBe("self");
    expect(cargo.quantity).toBe(1);
  });
});

describe("XVIII-09: удаление носильщика сохраняет вещи и монеты", () => {
  it("carrierHasCargo видит вещи, общий груз, кошелёк, стопки и свои монеты", () => {
    const c = person();
    const p = porter(c, "Илья");
    expect(carrierHasCargo(c, p.id)).toBe(false);
    const r = rope(c, 1, p.id);
    expect(carrierHasCargo(c, p.id)).toBe(true);
    r.location = "self";
    expect(carrierHasCargo(c, p.id)).toBe(false);
    r.sharedWith = [p.id];
    expect(carrierHasCargo(c, p.id)).toBe(true);
    r.sharedWith = [];
    c.moneyLocation = p.id;
    expect(carrierHasCargo(c, p.id)).toBe(true);
    c.moneyLocation = "self";
    c.coinPiles = [
      { id: "pile", location: p.id, coins: { gold: 0, silver: 0, bronze: 5 } },
    ];
    expect(carrierHasCargo(c, p.id)).toBe(true);
    c.coinPiles = [];
    p.coins.bronze = 1;
    expect(carrierHasCargo(c, p.id)).toBe(true);
  });
  it("переносит вещи, доли, кошелёк, свои монеты и стопки без выручки", () => {
    const c = person();
    c.mode = "campaign";
    c.money = { gold: 0, silver: 0, bronze: 0 };
    c.moneyLocation = "self";
    const p = porter(c, "Илья");
    const own = rope(c, 2, p.id);
    const shared = rope(c, 2, "self");
    shared.sharedWith = [p.id];
    const pile = {
      id: "pile",
      location: p.id,
      coins: { gold: 0, silver: 0, bronze: 5 },
    };
    c.coinPiles = [pile];
    c.moneyLocation = p.id;
    c.money.silver = 0;
    p.coins.silver = 3;
    const before = coinTotals(c);
    removeCarrier(c, p.id, "stashed");
    expect(c.companions).toHaveLength(0);
    expect(own.location).toBe("stashed");
    expect(own.quantity).toBe(2);
    expect(shared.location).toBe("self");
    expect(shared.sharedWith).toEqual([]);
    expect(shared.quantity).toBe(2);
    expect(c.moneyLocation).toBe("stashed");
    expect(c.money).toEqual({ gold: 0, silver: 0, bronze: 0 });
    expect((c.coinPiles ?? []).every((x) => x.location === "stashed")).toBe(
      true,
    );
    expect((c.coinPiles ?? []).some((x) => x.coins.silver === 3)).toBe(true);
    expect((c.coinPiles ?? []).some((x) => x.coins.bronze === 5)).toBe(true);
    const after = coinTotals(c);
    expect(after.total).toBe(before.total);
    expect(after.money).toEqual({ gold: 0, silver: 0, bronze: 0 });
    expect(inventoryLoad(c, "stashed").load).toBe(2 + 1);
    validateCharacter(c);
  });
  it("экспорт и импорт после удаления сохраняют количества и номиналы", () => {
    const c = person();
    c.mode = "campaign";
    c.money = { gold: 0, silver: 0, bronze: 0 };
    const p = porter(c, "Илья");
    rope(c, 2, p.id);
    rope(c, 1, "self");
    p.coins.silver = 4;
    c.coinPiles = [
      { id: "pile", location: p.id, coins: { gold: 1, silver: 0, bronze: 7 } },
    ];
    const keep = porter(c, "Второй", { capacity: 12 });
    rope(c, 1, keep.id);
    removeCarrier(c, p.id, "self");
    const exported = exportCharacter(c);
    const restored = parseCharacterJson(exported).character;
    const quantities = (x: Character) =>
      x.items
        .map((i) => [i.catalogId, i.quantity, i.location] as const)
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(quantities(restored)).toEqual(quantities(c));
    expect(coinTotals(restored)).toEqual(coinTotals(c));
    expect(restored.companions.map((x) => [x.id, x.name, x.kind])).toEqual(
      c.companions.map((x) => [x.id, x.name, x.kind]),
    );
    expect(carrierLoads(restored).find((x) => x.id === keep.id)!.load).toBe(1);
    validateCharacter(restored);
  });
  it("старый JSON с наставником и всадником читается без новой миграции", () => {
    const c = person();
    porter(c, "Наставник", {
      kind: "mentor",
      notes: "Заметка о наставнике",
      rider: true,
      passengers: 2,
    });
    const raw = JSON.parse(exportCharacter(c));
    raw.character.schemaVersion = 2;
    for (const companion of raw.character.companions) {
      delete companion.presence;
      delete companion.assignment;
    }
    const restored = parseCharacterJson(JSON.stringify(raw)).character;
    expect(restored.schemaVersion).toBe(3);
    expect(restored.companions[0]).toMatchObject({
      kind: "mentor",
      notes: "Заметка о наставнике",
      rider: true,
      passengers: 2,
      presence: "party",
    });
    expect(carrierLoads(restored)[0].load).toBe(0);
    expect(partyMovement(restored).day).toBe(2);
  });
  it("посадка на мула не переписывает отметку всадника у прежнего человека", () => {
    const c = person();
    c.money.gold = 100;
    c.generation.capitalRoll = [6, 6];
    buyItem(c, "mule");
    c.money = { gold: 0, silver: 0, bronze: 0 };
    const mule = c.companions.find((x) => x.kind === "animal")!;
    const mentor = porter(c, "Наставник", {
      kind: "mentor",
      rider: true,
      notes: "Прежняя заметка",
    });
    mountCarrier(c, mule.id, true);
    expect(mule.rider).toBe(true);
    expect(mentor.rider).toBe(true);
    expect(mentor.notes).toBe("Прежняя заметка");
    // Один настоящий скакун: предупреждения о двух скакунах нет.
    expect(equipmentWarnings(c).join(" ")).not.toContain("скакун");
    // Две отметки у животных по-прежнему дают предупреждение.
    const both = person();
    both.money.gold = 100;
    both.generation.capitalRoll = [6, 6];
    buyItem(both, "mule", 2);
    for (const animal of both.companions) animal.rider = true;
    expect(equipmentWarnings(both).join(" ")).toContain(
      "Одновременно выбран более чем один скакун",
    );
    // Ошибочная отметка человека сама по себе предупреждения не создаёт.
    expect(equipmentWarnings(restoredMentor()).join(" ")).not.toContain(
      "скакун",
    );
  });
  it("подвисшая ссылка упряжки у человека снимается без потери прочих значений", () => {
    const c = person();
    c.mode = "campaign";
    porter(c, "Старый спутник", {
      kind: "mentor",
      draftFor: "no-such-transport",
      assignment: "draft",
      rider: true,
      passengers: 2,
      notes: "Заметка сохраняется",
    });
    const restored = roundtrip(c);
    const row = restored.companions[0];
    expect(row.draftFor).toBe("");
    expect(row.kind).toBe("mentor");
    expect(row.rider).toBe(true);
    expect(row.passengers).toBe(2);
    expect(row.notes).toBe("Заметка сохраняется");
    expect(row.assignment).toBe("pack");
    validateCharacter(restored);
  });
  it("удаление транспорта снимает его ссылку у человека и переживает импорт", () => {
    const c = person();
    c.mode = "campaign";
    c.money.gold = 100;
    c.generation.capitalRoll = [6, 6];
    buyItem(c, "cart");
    const cart = c.companions.find((x) => x.kind === "transport")!;
    const personRecord = porter(c, "Старый спутник", {
      kind: "companion",
      draftFor: cart.id,
      assignment: "draft",
      rider: true,
      passengers: 1,
      notes: "Как в старом сохранении",
    });
    removeCarrier(c, cart.id, "stashed");
    expect(personRecord.draftFor).toBe("");
    expect(personRecord.kind).toBe("companion");
    expect(personRecord.rider).toBe(true);
    expect(personRecord.passengers).toBe(1);
    expect(personRecord.notes).toBe("Как в старом сохранении");
    validateCharacter(c);
    const restored = roundtrip(c);
    expect(
      restored.companions.find((x) => x.id === personRecord.id),
    ).toMatchObject({
      kind: "companion",
      draftFor: "",
      rider: true,
      passengers: 1,
      notes: "Как в старом сохранении",
    });
    validateCharacter(restored);
  });
  it("нормализация упряжки при импорте не переписывает запись человека", () => {
    const c = person();
    c.money.gold = 100;
    c.generation.capitalRoll = [6, 6];
    buyItem(c, "cart");
    const cart = c.companions.find((x) => x.kind === "transport")!;
    const personRecord = porter(c, "Старый спутник", {
      kind: "mentor",
      draftFor: cart.id,
      assignment: "draft",
      rider: true,
      passengers: 1,
      notes: "Как в старом сохранении",
    });
    const restored = roundtrip(c);
    expect(
      restored.companions.find((x) => x.id === personRecord.id),
    ).toMatchObject({
      kind: "mentor",
      draftFor: cart.id,
      assignment: "draft",
      rider: true,
      passengers: 1,
      notes: "Как в старом сохранении",
    });
    validateCharacter(restored);
  });
});

function restoredMentor() {
  const c = person();
  porter(c, "Наставник", { kind: "mentor", rider: true, passengers: 2 });
  return roundtrip(c);
}

describe("XVIII-09: сводка, карточка и перенос показывают один результат", () => {
  it("porterLoadText: без Вместимости, с Вместимостью и при обременении", () => {
    expect(
      porterLoadText({
        load: 4,
        capacity: 0,
        capacityKnown: false,
        rank: 0,
        encumbranceName: "Обычное",
      }),
    ).toBe("Нагрузка 4");
    expect(
      porterLoadText({
        load: 4,
        capacity: 12,
        capacityKnown: true,
        rank: 0,
        encumbranceName: "Обычное",
      }),
    ).toBe("Нагрузка 4/12");
    expect(
      porterLoadText({
        load: 13,
        capacity: 12,
        capacityKnown: true,
        rank: 1,
        encumbranceName: "Обременение",
      }),
    ).toBe("Нагрузка 13/12 · Обременение");
  });
  it("строка носильщика: имя, Нагрузка, Груз, Изменить, Удалить; без кошелька и параметров животного", () => {
    const c = person();
    const p = porter(c, "Илья");
    rope(c, 4, p.id);
    const html = renderToStaticMarkup(
      createElement(InventoryPorters, {
        ...props(c),
        carriers: inventoryLocations(c),
        rows: c.items,
        renderStock: () => createElement("span", undefined, "сток"),
      }),
    );
    const text = plain(html);
    expect(text).toContain("Носильщики");
    expect(text).toContain("Илья");
    expect(text).toContain("Нагрузка 4");
    expect(text).not.toContain("4/0");
    expect(text).not.toContain("0/0");
    expect(text).not.toContain("Перегрузка");
    expect(text).toContain("Груз · 4");
    expect(text).toContain("Изменить");
    expect(text).toContain("Удалить носильщика");
    for (const forbidden of [
      "Походная скорость",
      "Корм",
      "Вода, бурдюков",
      "пассажир",
      "Всадник",
      "Назначение носильщика",
      "Верховое",
      "Вьючное",
      "Условия службы",
      "Лояльность",
    ])
      expect(text).not.toContain(forbidden);
    // Одна форма добавления: поле имени; кошелька в строке нет.
    expect(html.match(/<input/g) ?? []).toHaveLength(1);
    expect(html.match(/<select/g) ?? []).toHaveLength(0);
  });
  it("сводка и предпросмотр переноса читают тот же результат", () => {
    const c = person();
    c.mode = "campaign";
    const p = porter(c, "Илья");
    rope(c, 2, p.id);
    const own = rope(c, 1, "self");
    expect(loadSummary(c)).toContain("Илья: Нагрузка 2");
    expect(loadSummary(c)).not.toContain("0/0");
    const dialog = plain(
      renderToStaticMarkup(
        createElement(TransferItemDialog, {
          ...props(c),
          key: own.id,
          ids: [own.id],
          initialQuantity: 1,
          carriers: inventoryLocations(c),
          close: () => {},
        }),
      ),
    );
    // Перенос показывает состояние после перемещения: у Персонажа 0, у Ильи 3.
    expect(dialog).toContain("При себе: 0/11 · Обычное");
    expect(dialog).toContain("Илья: Нагрузка 3");
    expect(dialog).not.toContain("/0");
  });
  it("сводка с известной Вместимостью показывает 4/12 и степень", () => {
    const c = person();
    c.mode = "campaign";
    const p = porter(c, "Илья", { capacity: 12 });
    rope(c, 13, p.id);
    const text = loadSummary(c);
    expect(text).toContain("Илья: Нагрузка 13/12 · Обременение");
    const dialog = plain(
      renderToStaticMarkup(
        createElement(LoadComparison, {
          before: (() => {
            const before = structuredClone(c);
            before.items = before.items.filter((x) => x.location !== p.id);
            return before;
          })(),
          after: c,
        }),
      ),
    );
    expect(dialog).toContain("Илья 0/12 13/12 Обременение");
  });
  it("сравнение переноса не выводит 4/0 у человека без Вместимости", () => {
    const c = person();
    const p = porter(c, "Илья");
    const before = structuredClone(c);
    rope(c, 1, p.id);
    const html = plain(
      renderToStaticMarkup(createElement(LoadComparison, { before, after: c })),
    );
    expect(html).toContain("Илья 0 1");
    expect(html).not.toContain("/0");
    expect(html).not.toContain("Обычное");
  });
  it("предпросмотр покупки в магазине не подставляет 0 вместимости", () => {
    const c = person();
    c.money.gold = 10;
    c.generation.capitalRoll = [6, 6];
    const p = porter(c, "Илья");
    rope(c, 2, p.id);
    const text = purchasePreview(c, p.id, "torches", 1);
    expect(text).toContain("Илья Нагрузка 3");
    expect(text).not.toContain("/0");
    expect(text).not.toContain("Превышена безопасная вместимость");
  });
});

describe("XVIII-09: интерфейс без второго редактора и без людей среди транспорта", () => {
  it("животные и транспорт: только животные, пустой раздел не выводится", () => {
    const onlyPeople = person();
    const p = porter(onlyPeople, "Илья");
    rope(onlyPeople, 1, p.id);
    const emptyHtml = renderToStaticMarkup(
      createElement(InventoryCarriers, {
        ...props(onlyPeople),
        carriers: inventoryLocations(onlyPeople),
        rows: onlyPeople.items,
        renderStock: () => null,
      }),
    );
    expect(emptyHtml).not.toContain("Животные и транспорт");
    expect(emptyHtml).not.toContain("carrier-card");
    expect(emptyHtml).not.toContain("Илья");

    const withMule = person();
    withMule.money.gold = 10;
    withMule.generation.capitalRoll = [6, 6];
    buyItem(withMule, "mule");
    porter(withMule, "Илья");
    const html = renderToStaticMarkup(
      createElement(InventoryCarriers, {
        ...props(withMule),
        carriers: inventoryLocations(withMule),
        rows: withMule.items,
        renderStock: () => null,
      }),
    );
    expect(html).toContain("Животные и транспорт");
    expect(html).toContain("carrier-card");
    expect(html).not.toContain("Илья");
  });
  it("ручная форма добавляет только животное или транспорт", () => {
    const c = person();
    porter(c, "Илья");
    const html = renderToStaticMarkup(createElement(Companions, props(c)));
    const text = plain(html);
    expect(text).toContain("Животное");
    expect(text).toContain("Транспорт");
    expect(text).toContain("Добавить спутника");
    expect(text).not.toContain("Соратник / наёмник");
    expect(text).not.toContain("Наставник");
    expect(html.match(/<option/g) ?? []).toHaveLength(2);
    // Второго редактора с параметрами носильщика больше нет.
    expect(html).not.toContain("companion");
    expect(text).not.toContain("Удалить запись");
    expect(text).not.toContain("Походная скорость");
    expect(text).not.toContain("Монеты спутника");
    expect(text).not.toContain("Персонаж едет");
  });
  it("диалог удаления носильщика: без продажи и отмены покупки", () => {
    const c = person();
    const p = porter(c, "Илья");
    rope(c, 1, p.id);
    const withCargo = plain(
      renderToStaticMarkup(
        createElement(PorterRemovalDialog, {
          ...props(c),
          key: p.id,
          id: p.id,
          carriers: inventoryLocations(c),
          close: () => {},
        }),
      ),
    );
    expect(withCargo).toContain("Судьба груза носильщика");
    expect(withCargo).toContain("Куда переместить груз");
    expect(withCargo).toContain("Отметить вещи утраченными");
    expect(withCargo).toContain("Переместить груз и удалить носильщика");
    expect(withCargo).not.toContain("Фактически получено бронзовых");
    expect(withCargo).not.toContain("отменить исходную покупку");
    expect(withCargo).not.toContain("прибыль");

    const empty = person();
    const idle = porter(empty, "Пустой");
    const emptyHtml = plain(
      renderToStaticMarkup(
        createElement(PorterRemovalDialog, {
          ...props(empty),
          key: idle.id,
          id: idle.id,
          carriers: inventoryLocations(empty),
          close: () => {},
        }),
      ),
    );
    expect(emptyHtml).toContain("Удалить носильщика?");
    expect(emptyHtml).toContain("Удалить носильщика");
    expect(emptyHtml).not.toContain("Куда переместить груз");
    expect(emptyHtml).not.toContain("Фактически получено бронзовых");
  });
});

it.each(["self", "stashed"])(
  "LOAD-01: совместный груз после удаления и импорта в %s",
  (destination) => {
    const c = person();
    c.mode = "campaign";
    c.money = { gold: 0, silver: 0, bronze: 0 };
    const p = porter(c);
    const item = rope(c, 6, p.id);
    item.sharedWith = ["self"];
    removeCarrier(c, p.id, destination);
    const restored = roundtrip(c);
    if (destination === "self") transferItem(restored, item.id, 2, "stashed");
    expect(inventoryLoad(restored, "self").load).toBe(
      destination === "self" ? 4 : 0,
    );
    expect(inventoryLoad(restored, "stashed").load).toBe(
      destination === "self" ? 2 : 6,
    );
  },
);

it("LOAD-01: передача помощнику сохраняет других участников переноски", () => {
  const c = person();
  const first = porter(c);
  const next = porter(c, "Борис");
  const item = rope(c, 6, first.id);
  item.sharedWith = [next.id, "self"];
  removeCarrier(c, first.id, next.id);
  expect(roundtrip(c).items[0]).toMatchObject({
    location: next.id,
    sharedWith: ["self"],
  });
});
