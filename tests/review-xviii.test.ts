import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { person } from "./helpers";
import { caster } from "./viii-1-helpers";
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
  exportCharacter,
  parseCharacterJson,
  loadLocalSave,
  saveLocalSave,
} from "../src/storage";
import { Checks } from "../src/ui/Checks";
import type { Character } from "../src/model/character";

const roundtrip = (c: Character) =>
  parseCharacterJson(exportCharacter(c)).character;

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}
function reopenSingle(c: Character) {
  const store = memory();
  saveLocalSave(c, 0, store);
  const loaded = loadLocalSave(store);
  expect(loaded.kind).toBe("saved");
  if (loaded.kind !== "saved") throw new Error("ожидалось сохранение");
  expect(loaded.warnings).toEqual([]);
  const imported = parseCharacterJson(
    exportCharacter(loaded.save.character!),
  );
  expect(imported.warnings).toEqual([]);
  expect(imported.character).toEqual(loaded.save.character);
  return loaded.save.character!;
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
    reopenSingle(c);
    expect(c.companions.some((x) => x.id === horse.id)).toBe(false);
    expect(reopenSingle(c).companions.some((x) => x.id === horse.id)).toBe(false);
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
    reopenSingle(returned);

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
    reopenSingle(partial);

    const sold = person();
    sold.mode = "campaign";
    sold.money.gold = 20;
    const soldHorse = buyItem(sold, "warhorse");
    const soldFood = buyItem(sold, "fodder", 4);
    assignFeed(sold, soldFood, sold.companions[0].id);
    sellItem(sold, soldHorse, 500);
    expect(sold.items.find((x) => x.id === soldFood)?.feedFor).toBeUndefined();
    reopenSingle(sold);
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
    const loaded = loadLocalSave(store);
    expect(loaded.kind).toBe("legacy-select");
    if (loaded.kind !== "legacy-select") return;
    expect(loaded.legacy.characters).toHaveLength(2);
    expect(loaded.warnings).toHaveLength(1);
    expect(loaded.warnings[0]).toMatch(/Потеряна связь корма/);
    const repaired = loaded.legacy.characters.find(
      (x) => x.character.id === broken.id,
    )!.character;
    const food = repaired.items.find((x) => x.id === fodderId)!;
    expect(food.feedFor).toBeUndefined();
    expect(food.quantity).toBe(4);
    expect(food.status).toBe("owned");
    expect(food.location).toBe("self");
    const imported = parseCharacterJson(
      JSON.stringify({
        format: "psiu-character",
        schemaVersion: 3,
        rulesVersion: c.rulesVersion,
        character: broken,
      }),
    );
    expect(imported.warnings).toHaveLength(1);
    expect(imported.character.items.find((x) => x.id === fodderId)?.feedFor).toBeUndefined();
    expect(parseCharacterJson(exportCharacter(repaired)).warnings).toEqual([]);
  });
  it("старая резервная копия не становится листом после намеренной очистки", () => {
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
    store.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 2, revision: 5, character: null }),
    );
    const loaded = loadLocalSave(store);
    expect(loaded.kind).toBe("saved");
    if (loaded.kind !== "saved") return;
    expect(loaded.save.character).toBeNull();
    expect(loaded.warnings).toEqual([]);
  });
});

describe("повторное ревью 3.3.22 XVIII: RR04 материалы и импорт", () => {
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
    const rows = activeSaveBonuses(c);
    // Частная проверка показывает только собственную защиту, общая — один раз.
    expect(rows).toContainEqual({
      context: "hatred",
      label: "Против ненависти и злобы",
      bonus: 0,
      immune: true,
      source: "Бирюза",
    });
    expect(rows).toContainEqual({
      context: "magic",
      label: "Против Чар",
      bonus: 1,
      immune: false,
      source: "Покровитель: Волк",
    });
    expect(rows.filter((x) => x.bonus === 1)).toHaveLength(1);
    setNaturalMaterialActive(c, turquoise.id, false);
    expect(savingBonus(c, "hatred")).toEqual({ bonus: 1, immune: false });
    expect(saveContextSources(c, "hatred")).not.toContain("Бирюза");
    setNaturalMaterialActive(c, turquoise.id, true);
    c.magic.animalPatron!.active = false;
    expect(savingBonus(c, "hatred")).toEqual({ bonus: 0, immune: true });
    expect(saveContextSources(c, "hatred")).toEqual(["Бирюза"]);
  });
  it("RR06 UI: одна строка на проверку с источником, выбора обстоятельств нет", () => {
    const c = patronCaster();
    const html = renderToStaticMarkup(createElement(Checks, { c }));
    // Строки таблицы читаем как одну строку: «Проверка Поправка».
    const plain = (source: string) =>
      source.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    // Общая защита от Чар выводится один раз и со своим источником.
    expect(plain(html)).toContain("Против Чар +1 · Покровитель: Волк");
    expect(html.match(/Против Чар/g)).toHaveLength(1);
    expect(html.match(/Покровитель/g)).toHaveLength(1);
    // Частная прибавка против телепатии без своего источника не выводится.
    expect(html).not.toContain("Против очарования и телепатии");
    // Внешних обстоятельств броска и справочных таблиц в памятке нет.
    expect(html).not.toContain("Ситуативный спасбросок");
    expect(html).not.toContain("Источник воздействия");
    expect(html).not.toContain("Хуже не представить");
    expect(html).not.toContain("Формы Безумия");
    expect(html).not.toContain("Восстановление");
    const pelt = makeNaturalMaterialItem("лисья-шкура", 1, true);
    c.items.push(pelt);
    setNaturalMaterialActive(c, pelt.id, true);
    const withPelt = renderToStaticMarkup(createElement(Checks, { c }));
    expect(withPelt).toContain(
      "Против очарования и телепатии +2 · Лисья шкура",
    );
    expect(plain(withPelt)).toContain("Против Чар +1 · Покровитель: Волк");
    expect(withPelt.match(/Против Чар/g)).toHaveLength(1);
  });
});
