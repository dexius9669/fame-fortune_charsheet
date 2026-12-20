import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { person } from "./helpers";
import { caster, charm } from "./viii-1-helpers";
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
    // Внешних обстоятельств броска в листе нет: список видов атаки убран.
    expect(html).not.toContain("Ситуативные варианты защиты");
    expect(html).not.toContain("Контекст защиты");
    expect(html).not.toContain("Обычная ближняя атака");
    expect(html).not.toContain("defense-exceptions");
  });
  it("UI: защита показывает исключения только для надетого комплекта", () => {
    const c = person();
    const armor = makeItem("armor-light");
    c.items.push(armor);
    equip(c, armor.id, true);
    const html = renderToStaticMarkup(
      createElement(Armament, { c, change: () => {}, notice: () => {} }),
    );
    expect(html).toContain("Против дальней атаки: Лёгкий доспех не даёт БЗ.");
    expect(html).not.toContain("Контекст защиты");
    expect(html).not.toContain("Обычная ближняя атака");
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
