import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { person, trained } from "./helpers";
import { caster } from "./viii-1-helpers";
import {
  buyItem,
  inventoryLoad,
  makeItem,
  movement,
  sellItem,
} from "../src/engine/equipment";
import { sellCarrier } from "../src/engine/equipment/transactions";
import {
  berserkActive,
  coinCount,
  creditBronze,
  modifiers,
  moneyValue,
  weakened,
  weakenedActive,
} from "../src/engine/core";
import {
  addWounds,
  healthStatus,
  lifeSavior,
  woundsWouldKill,
} from "../src/engine/health";
import {
  attackProfile,
  setWeaponMode,
  setWeaponRange,
  weaponUse,
} from "../src/engine/combat";
import {
  activeSaveBonuses,
  saveContextSources,
  savingBonus,
  specificSavingBonus,
} from "../src/engine/magic-items";
import {
  makeNaturalMaterialItem,
  setNaturalMaterialActive,
} from "../src/engine/natural-materials";
import { exportCharacter, parseCharacterJson } from "../src/storage";
import type { Character } from "../src/model/character";
import { ItemSaleDialog } from "../src/ui/inventory/ItemSaleDialog";
import { CarrierRemovalDialog } from "../src/ui/inventory/CarrierRemovalDialog";

const roundtrip = (c: Character) =>
  parseCharacterJson(exportCharacter(c)).character;

describe("S03: обе продажи зачисляют введённые бронзовые без размена", () => {
  /** Пустой кошелёк, лом для продажи вещи и купленный боевой конь. */
  function seller() {
    const c = person();
    c.mode = "campaign";
    c.money.gold = 1;
    buyItem(c, "warhorse");
    const horse = c.companions[0];
    c.money.gold = 0;
    c.money.silver = 0;
    c.money.bronze = 0;
    const scrap = makeItem("crowbar");
    c.items.push(scrap);
    return { c, horse, scrap };
  }
  it("лом за 300 и конь за 300 дают 600 физических монет и 3 предмета Нагрузки", () => {
    const { c, horse, scrap } = seller();
    sellItem(c, scrap.id, 300);
    expect(c.money).toEqual({ gold: 0, silver: 0, bronze: 300 });
    sellCarrier(c, horse.id, "stashed", false, 300);
    expect(c.money).toEqual({ gold: 0, silver: 0, bronze: 600 });
    expect(coinCount(c.money)).toBe(600);
    expect(moneyValue(c.money)).toBe(600);
    expect(
      inventoryLoad(c).details.find((x) => x.name === "Монеты")?.load,
    ).toBe(3);
  });
  it("путь вещи и путь носильщика дают одинаковый кошелёк", () => {
    const byItem = seller();
    sellItem(byItem.c, byItem.scrap.id, 300);
    const byCarrier = seller();
    sellCarrier(byCarrier.c, byCarrier.horse.id, "stashed", false, 300);
    expect(byItem.c.money).toEqual(byCarrier.c.money);
    expect(coinCount(byItem.c.money)).toBe(coinCount(byCarrier.c.money));
  });
  it("600 монет занимают 3 предмета, 303 монеты — 2", () => {
    const bronze = person();
    creditBronze(bronze.money, 600);
    expect(
      inventoryLoad(bronze).details.find((x) => x.name === "Монеты")?.load,
    ).toBe(3);
    const mixed = person();
    mixed.money.silver = 3;
    creditBronze(mixed.money, 300);
    expect(coinCount(mixed.money)).toBe(303);
    expect(
      inventoryLoad(mixed).details.find((x) => x.name === "Монеты")?.load,
    ).toBe(2);
  });
  it("передача без оплаты доступна, некорректная сумма отклоняется", () => {
    const { c, scrap } = seller();
    sellItem(c, scrap.id, 0);
    expect(c.money).toEqual({ gold: 0, silver: 0, bronze: 0 });
    expect(scrap.status).toBe("given");
    const second = seller();
    expect(() => sellItem(second.c, second.scrap.id, -1)).toThrow();
    expect(() => sellItem(second.c, second.scrap.id, 12.5)).toThrow();
    expect(second.c.money).toEqual({ gold: 0, silver: 0, bronze: 0 });
    expect(second.scrap.status).toBe("owned");
  });
  it("creditBronze принимает только целое неотрицательное число монет", () => {
    const coins = { gold: 0, silver: 0, bronze: 0 };
    creditBronze(coins, 300);
    expect(coins).toEqual({ gold: 0, silver: 0, bronze: 300 });
    expect(() => creditBronze(coins, -1)).toThrow();
    expect(() => creditBronze(coins, 1.5)).toThrow();
    expect(() => creditBronze(coins, Number.NaN)).toThrow();
    expect(coins.bronze).toBe(300);
  });
  it("оба поля запрашивают фактически полученные бронзовые монеты", () => {
    const { c, horse, scrap } = seller();
    const props = { c, change: () => {}, notice: () => {} };
    const itemHtml = renderToStaticMarkup(
      createElement(ItemSaleDialog, {
        ...props,
        id: scrap.id,
        close: () => {},
      }),
    );
    const carrierHtml = renderToStaticMarkup(
      createElement(CarrierRemovalDialog, {
        ...props,
        id: horse.id,
        carriers: [],
        close: () => {},
      }),
    );
    expect(itemHtml).toContain("Фактически получено бронзовых");
    expect(carrierHtml).toContain("Фактически получено бронзовых");
    expect(itemHtml).toContain("без автоматического размена");
    expect(carrierHtml).toContain("без автоматического размена");
  });
  it("продажа носильщика переносит груз и его монеты, затем удаляет его", () => {
    const { c, horse } = seller();
    const cargo = makeItem("rope");
    cargo.location = horse.id;
    c.items.push(cargo);
    horse.coins.bronze = 7;
    sellCarrier(c, horse.id, "self", false, 300);
    expect(c.companions.some((x) => x.id === horse.id)).toBe(false);
    expect(cargo.location).toBe("self");
    expect(c.money).toEqual({ gold: 0, silver: 0, bronze: 300 });
    // Монеты носильщика перенесены отдельной стопкой, а не смешаны с кошельком.
    expect(
      (c.coinPiles ?? []).some(
        (x) => x.location === "self" && x.coins.bronze === 7,
      ),
    ).toBe(true);
  });
  it("нецелая или отрицательная сумма за носильщика не меняет лист", () => {
    for (const price of [-1, 12.5, Number.NaN]) {
      const { c, horse } = seller();
      const cargo = makeItem("rope");
      cargo.location = horse.id;
      c.items.push(cargo);
      horse.coins.bronze = 7;
      const before = structuredClone(c);
      expect(
        () => sellCarrier(c, horse.id, "self", false, price),
        String(price),
      ).toThrow();
      expect(c).toEqual(before);
      expect(c.companions.some((x) => x.id === horse.id)).toBe(true);
      expect(cargo.location).toBe(horse.id);
      expect(c.money).toEqual({ gold: 0, silver: 0, bronze: 0 });
    }
  });
  it("носильщика по-прежнему можно передать без оплаты", () => {
    const { c, horse } = seller();
    sellCarrier(c, horse.id, "stashed", false, 0);
    expect(c.money).toEqual({ gold: 0, silver: 0, bronze: 0 });
    expect(c.companions.some((x) => x.id === horse.id)).toBe(false);
  });
  it("диалог носильщика не считает деньги сам: только команда движка", () => {
    const source = readFileSync(
      new URL("../src/ui/inventory/CarrierRemovalDialog.tsx", import.meta.url),
      "utf8",
    );
    // Кнопка вызывает ровно ту команду, которую проверяют тесты выше.
    expect(source.replace(/\s+/g, " ")).toContain(
      "sellCarrier(d, removing, cargoTarget, lostCargo, salePrice)",
    );
    // Никакой арифметики денег и прямого зачисления в UI.
    expect(source).not.toMatch(/money\.(gold|silver|bronze)/);
    expect(source).not.toContain("creditBronze");
    expect(source).not.toContain("+=");
  });
  it("диалог вещи продаёт через sellItem и не считает деньги сам", () => {
    const source = readFileSync(
      new URL("../src/ui/inventory/ItemSaleDialog.tsx", import.meta.url),
      "utf8",
    );
    expect(source.replace(/\s+/g, " ")).toContain(
      "sellItem(d, sale, salePrice)",
    );
    expect(source).not.toMatch(/money\.(gold|silver|bronze)/);
    expect(source).not.toContain("creditBronze");
  });
});

describe("S05: одно действующее Ослабление и один источник правды для Ярости", () => {
  function enraged(c: Character) {
    c.vitals.conditions.push({
      id: "berserk-1",
      name: "Ярость берсерка",
      kind: "berserk",
      notes: "",
      action: 0,
      physical: 0,
      ranged: 0,
      defense: 0,
      speed: 1,
      blocksMagic: true,
      active: true,
    });
    return c;
  }
  it("при Ярости подписи Ослабления нет, после её завершения штраф возвращается", () => {
    const c = person();
    c.vitals.initialWoundLimit = 3;
    c.vitals.wounds = 2;
    expect(weakened(c)).toBe(true);
    expect(weakenedActive(c)).toBe(true);
    expect(modifiers(c).weak).toBe(-2);
    expect(modifiers(c).speed).toBe(0.5);
    enraged(c);
    expect(berserkActive(c)).toBe(true);
    expect(weakened(c)).toBe(true);
    expect(weakenedActive(c)).toBe(false);
    expect(modifiers(c).weak).toBe(0);
    expect(modifiers(c).physical).toBe(0);
    expect(modifiers(c).speed).toBe(1);
    for (const condition of c.vitals.conditions) condition.active = false;
    expect(berserkActive(c)).toBe(false);
    expect(weakenedActive(c)).toBe(true);
    expect(modifiers(c).weak).toBe(-2);
    expect(modifiers(c).speed).toBe(0.5);
  });
  it("Увечья и Усталость действуют при Ярости самостоятельно", () => {
    const c = person();
    c.vitals.initialWoundLimit = 3;
    c.vitals.wounds = 2;
    enraged(c);
    c.vitals.fatigue = "exhausted";
    c.vitals.conditions.push({
      id: "injury-1",
      name: "Увечье",
      kind: "injury",
      notes: "",
      action: 0,
      physical: 0,
      ranged: 0,
      defense: 0,
      speed: 0.5,
      blocksMagic: false,
      active: true,
    });
    const state = modifiers(c);
    expect(weakenedActive(c)).toBe(false);
    expect(state.weak).toBe(0);
    expect(state.fatigue).toBe(-2);
    expect(state.physical).toBe(-2);
    expect(state.speed).toBe(0.25);
    c.vitals.fatigue = "rested";
    expect(modifiers(c).speed).toBe(0.5);
  });
  it("БА и ранения оружия читают тот же признак Ярости", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.strength = 11;
    const mace = makeItem("mace");
    c.items.push(mace);
    expect(attackProfile(c, mace).wounds).toBe(1);
    enraged(c);
    expect(berserkActive(c)).toBe(true);
    expect(attackProfile(c, mace).wounds).toBe(2);
  });
  it("движение при Ярости возвращается к обычному, после неё — половина", () => {
    const c = person();
    c.vitals.initialWoundLimit = 3;
    c.vitals.wounds = 2;
    expect(movement(c).factor).toBe(0.5);
    expect(movement(c).round).toBe(6);
    enraged(c);
    expect(movement(c).factor).toBe(1);
    expect(movement(c).round).toBe(12);
    for (const condition of c.vitals.conditions) condition.active = false;
    expect(movement(c).round).toBe(6);
  });
});

describe("S07: каждая защита показана один раз и со своим источником", () => {
  function wolfCaster() {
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
  it("общая защита от Чар выводится один раз, частные проверки её не повторяют", () => {
    const c = wolfCaster();
    expect(activeSaveBonuses(c)).toEqual([
      {
        context: "magic",
        label: "Против Чар",
        bonus: 1,
        immune: false,
        source: "Покровитель: Волк",
      },
    ]);
    expect(savingBonus(c, "enchantment", "other")).toEqual({
      bonus: 0,
      immune: false,
    });
    expect(specificSavingBonus(c, "enchantment").bonus).toBe(0);
  });
  it("частная прибавка против телепатии появляется только при её наличии", () => {
    const c = wolfCaster();
    const pelt = makeNaturalMaterialItem("лисья-шкура", 1, true);
    c.items.push(pelt);
    setNaturalMaterialActive(c, pelt.id, true);
    const rows = activeSaveBonuses(c);
    expect(rows).toEqual([
      {
        context: "magic",
        label: "Против Чар",
        bonus: 1,
        immune: false,
        source: "Покровитель: Волк",
      },
      {
        context: "enchantment",
        label: "Против очарования и телепатии",
        bonus: 2,
        immune: false,
        source: "Лисья шкура",
      },
    ]);
    // Сочетание считается один раз: 2, а не 3.
    expect(savingBonus(c, "enchantment").bonus).toBe(2);
    expect(saveContextSources(c, "enchantment")).toEqual(
      expect.arrayContaining(["Лисья шкура", "Покровитель: Волк"]),
    );
    setNaturalMaterialActive(c, pelt.id, false);
    expect(activeSaveBonuses(c).some((x) => x.context === "enchantment")).toBe(
      false,
    );
  });
  it("список защит не меняется после экспорта и импорта", () => {
    const c = wolfCaster();
    const pelt = makeNaturalMaterialItem("лисья-шкура", 1, true);
    c.items.push(pelt);
    setNaturalMaterialActive(c, pelt.id, true);
    const restored = roundtrip(c);
    expect(activeSaveBonuses(restored)).toEqual(activeSaveBonuses(c));
  });
});

describe("S09: подтверждение только для смертельного нажатия", () => {
  function figure(limit: number, wounds: number) {
    const c = person();
    c.vitals.initialWoundLimit = limit;
    c.vitals.wounds = wounds;
    return c;
  }
  function withSavior(limit: number, wounds: number) {
    const c = figure(limit, wounds);
    const sword = makeItem("shortsword");
    sword.equipped = true;
    sword.magic.enchanted = true;
    sword.magic.gift = "Спаситель жизни";
    c.items.push(sword);
    return c;
  }
  function diesAfter(c: Character, amount: number) {
    const copy = structuredClone(c);
    addWounds(copy, amount);
    return copy.vitals.dead;
  }
  it("смертельное и безопасное нажатие различаются, лист не меняется", () => {
    const c = figure(3, 2);
    expect(woundsWouldKill(c, 1)).toBe(true);
    expect(woundsWouldKill(c, 0.5)).toBe(false);
    expect(woundsWouldKill(c, 0.25)).toBe(false);
    expect(c.vitals.wounds).toBe(2);
    expect(c.vitals.dead).toBe(false);
    expect(healthStatus(c)).toBe("Ранен");
  });
  it("учитывает дробные ранения и нулевой предел", () => {
    const half = figure(4, 3.5);
    expect(woundsWouldKill(half, 0.5)).toBe(true);
    expect(woundsWouldKill(half, 0.25)).toBe(false);
    expect(woundsWouldKill(figure(0, 0), 0.25)).toBe(true);
    expect(() => woundsWouldKill(half, -1)).toThrow();
    expect(() => woundsWouldKill(half, Number.NaN)).toThrow();
  });
  it("«Спаситель жизни» отменяет подтверждение на первое смертельное нажатие", () => {
    const c = withSavior(3, 2);
    expect(lifeSavior(c)).toBe(true);
    expect(woundsWouldKill(c, 1)).toBe(false);
    addWounds(c, 1);
    expect(healthStatus(c)).toContain("Жив");
    expect(c.vitals.lifeSaviorTriggered).toBe(true);
    expect(woundsWouldKill(c, 0.25)).toBe(true);
    expect(diesAfter(c, 0.25)).toBe(true);
  });
  it("предикат совпадает с настоящим расчётом смерти на матрице состояний", () => {
    const triggered = withSavior(2, 0);
    addWounds(triggered, 2);
    const figures = [
      figure(3, 0),
      figure(3, 2),
      figure(4, 3.5),
      figure(1, 0),
      figure(0, 0),
      withSavior(3, 0),
      withSavior(3, 2),
      triggered,
    ];
    for (const c of figures)
      for (const amount of [0, 0.25, 0.5, 1, 2, 5]) {
        expect(
          woundsWouldKill(c, amount),
          `предел ${c.vitals.initialWoundLimit}, ранения ${c.vitals.wounds}, +${amount}`,
        ).toBe(diesAfter(c, amount));
      }
  });
});

describe("S04: базовый БА и три дистанции", () => {
  function archer() {
    const c = person();
    c.mode = "campaign";
    c.traits.base.strength = 11;
    trained(c, "weapon:compositebow");
    const bow = makeItem("compositebow");
    c.items.push(bow);
    return { c, bow };
  }
  it("составной лук даёт +1 в строке и +1 / 0 / −1 на трёх дистанциях", () => {
    const { c, bow } = archer();
    const use = weaponUse(c, bow);
    expect(use.profile.modifier).toBe(1);
    expect(use.profile.rangePenalty).toBe(0);
    expect(
      use.rangeProfiles.map((x) => [x.zone, x.meters, x.penalty, x.modifier]),
    ).toEqual([
      ["close", 50, 0, 1],
      ["medium", 100, -1, 0],
      ["far", 200, -2, -1],
    ]);
  });
  it("сохранённая в JSON дистанция не меняет основной БА", () => {
    const { c, bow } = archer();
    setWeaponRange(c, bow.id, "far");
    expect(weaponUse(c, bow).profile.modifier).toBe(1);
    expect(weaponUse(c, bow).range).toBe("far");
    const restored = roundtrip(c);
    const restoredBow = restored.items.find((x) => x.id === bow.id)!;
    expect(weaponUse(restored, restoredBow).range).toBe("far");
    expect(weaponUse(restored, restoredBow).profile.modifier).toBe(1);
    expect(
      weaponUse(restored, restoredBow).rangeProfiles.map((x) => x.modifier),
    ).toEqual([1, 0, -1]);
  });
  it("хват метательного оружия по-прежнему меняет только способ применения", () => {
    const c = person();
    c.mode = "campaign";
    trained(c, "weapon:throw-javelin");
    const javelin = makeItem("javelins");
    c.items.push(javelin);
    expect(weaponUse(c, javelin).mode).toBe("throw");
    setWeaponMode(c, javelin.id, "melee");
    expect(weaponUse(c, javelin).mode).toBe("melee");
    expect(weaponUse(c, javelin).ranged).toBe(false);
    expect(weaponUse(c, javelin).profile.training).toBe(-1);
  });
  it("бронебойный выстрел вблизи отличается от дальней атаки по дистанции", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.strength = 11;
    trained(c, "weapon:crossbow");
    const crossbow = makeItem("crossbow");
    c.items.push(crossbow);
    expect(
      weaponUse(c, crossbow).rangeProfiles.map((x) => x.defenseContext),
    ).toEqual(["piercing-close", "ranged", "ranged"]);
  });
});
