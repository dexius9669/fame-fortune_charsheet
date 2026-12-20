import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { catalogs } from "../src/data";
import { makeItem, addWounds, healthStatus } from "../src/engine/equipment";
import {
  arts,
  addStrainIncrease,
  enchantmentUsage,
  faeSequence,
  formulaLearningErrors,
  starterFormulas,
  strainLimit,
  syncArts,
  traditionMultiplier,
} from "../src/engine/magic";
import {
  doubleAge,
  initialStrainLimit,
  rollCapital,
  rollOrigin,
  rollTraits,
} from "../src/engine/core";
import {
  inheritanceExpectedItemCount,
  inheritanceItems,
  inheritanceItemsMissing,
  inheritanceMoney,
  inheritanceSeven,
  rollInheritance,
  generateTrinket,
} from "../src/engine/inheritance";
import { finishCreation } from "../src/engine/character";
import { makeStudy } from "../src/engine/education";
import {
  createCharacter,
  type Character,
} from "../src/model/character";
import { exportCharacter, parseCharacterJson } from "../src/storage";
import { Inheritance } from "../src/ui/Inheritance";
import { Shop } from "../src/ui/Shop";
import { formula, magician, person, randomDice } from "./helpers";

describe("Искусства и традиции", () => {
  it.each([
    [2, 0],
    [9, 0],
    [10, 3],
    [11, 4],
    [12, 5],
    [15, 5],
  ])("первоначальный предел при Уме %s", (m, n) =>
    expect(initialStrainLimit(m)).toBe(n),
  );
  it("сохраняет освоенную магию и предел при снижении Ума", () => {
    const c = magician(11);
    finishCreation(c);
    expect(strainLimit(c)).toBe(4);
    c.traits.permanent.mind = -5;
    expect(strainLimit(c)).toBe(4);
    expect(arts(c)).toHaveLength(1);
  });
  it("берёт наибольший первоначальный предел двух искусств и все повышения", () => {
    const c = magician(10);
    finishCreation(c);
    c.magic.arts.push({
      id: "fae",
      initialLimit: 5,
      acquiredMind: 12,
      at: "Тест",
    });
    c.magic.increases.push({
      id: "a",
      amount: 3,
      effective: true,
      reason: "Обучение",
      at: "Тест",
    });
    expect(strainLimit(c)).toBe(8);
  });
  it("повышение +3 учитывается только после ручной отметки о вступлении в силу", () => {
    const c = magician();
    addStrainIncrease(c, "Обучение");
    expect(strainLimit(c)).toBe(3);
    c.magic.increases[0].effective = true;
    expect(strainLimit(c)).toBe(6);
  });
  it.each([
    ["light", "common", 1],
    ["light", "special", 2],
    ["light", "light", 1],
    ["light", "dark", null],
    ["dark", "special", 2],
    ["dark", "light", null],
    ["independent", "special", 1],
    ["independent", "light", 2],
    ["independent", "dark", null],
  ])("матрица %s / %s", (path, group, m) => {
    const c = magician();
    c.magic.path = path as typeof c.magic.path;
    c.magic.additional = "light";
    expect(
      traditionMultiplier(
        c,
        group as (typeof catalogs.spells)[number]["group"],
      ),
    ).toBe(m);
  });
  it("соблюдает народные последовательности фэйри", () => {
    const c = person();
    c.magic.tradition = "фея";
    expect(faeSequence(c, "song")[0].name).toBe("Песня Коня");
    c.magic.tradition = "дварф";
    expect(faeSequence(c, "song")[2].name).toBe("Песня Стрелы");
    expect(
      faeSequence(c, "rune").some((x) => x.name === "Руна Подменыша"),
    ).toBe(false);
  });
  it("для обучения не учитывает дополнительный запас предметов", () => {
    const c = magician();
    c.magic.path = "independent";
    const item = makeItem("dagger");
    item.equipped = true;
    item.magic.poolKind = "fixed";
    item.magic.poolFixed = 100;
    c.items.push(item);
    expect(
      formulaLearningErrors(c, formula("Сила", "special")).join(" "),
    ).toContain("личный Предел");
  });
  it("люди осваивают фэйри после первой формулы без изменения природы народа", () => {
    const c = person();
    c.traits.base.mind = 10;
    const song = formula("Песня Щита", "song");
    const e = makeStudy(c, "formula:" + song.id);
    e.requirementsConfirmed = true;
    c.education.push(e);
    syncArts(c);
    expect(c.magic.arts[0].id).toBe("fae");
    expect(c.identity.people).toBe("Человек");
  });
});

describe("Наследство", () => {
  it("не проверяется без удвоения и не проверяется второй раз", () => {
    const c = person();
    expect(() => rollInheritance(c)).toThrow();
    c.generation.doubled = true;
    c.age = 46;
    c.traits.ageLoss.strength = 1;
    rollInheritance(c, randomDice(1, 1));
    expect(c.generation.inheritance.received).toBe(false);
    expect(() => rollInheritance(c)).toThrow();
    expect(() => rollInheritance(c)).toThrow();
  });
  it.each([
    [40, 0],
    [42, 0],
    [44, 1],
    [46, 2],
    [48, 2],
    [50, 3],
    [52, 4],
    [54, 4],
    [56, 5],
    [58, 6],
    [60, 6],
  ])("пограничный шанс в %s", (age, threshold) =>
    expect(inheritanceSeven(age)).toBe(threshold),
  );
  it.each([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])(
    "категория наследства %s сохраняет все броски и свойства",
    (category) => {
      const c = magician();
      c.generation.doubled = true;
      c.age = 46;
      c.traits.ageLoss.strength = 1;
      const a = Math.max(1, category - 6),
        b = category - a;
      rollInheritance(c, randomDice(4, 4, a, b));
      expect(c.generation.inheritance.category).toBe(category);
      expect(c.generation.inheritance.rolls.length).toBeGreaterThan(2);
      for (const item of c.items) expect(item.magic.enchanted).toBe(true);
      if (category <= 4) expect(c.items[0].magic.ban).toBeTruthy();
    },
  );
  it("получает меч заклинаний на 12 до выбора образования (уточнение автора)", () => {
    const c = person();
    c.generation.doubled = true;
    c.age = 46;
    c.traits.ageLoss.strength = 1;
    rollInheritance(c, randomDice(4, 4, 6, 6, 1, 1, 1, 1, 1));
    expect(c.generation.inheritance.pending).toBe("");
    expect(c.items).toHaveLength(3);
    expect(c.items.at(-1)!.magic.gift).toBe("Меч заклинаний");
  });
  it("редкий Лотос требует дополнительной единицы, иначе Распятие", () => {
    expect(generateTrinket("amulet", randomDice(5, 5, 1)).name).toBe("Лотос");
    expect(generateTrinket("amulet", randomDice(5, 5, 2)).name).toBe(
      "Распятие",
    );
  });
  it("амулет сохраняет полное описание и неизвестную Нагрузку", () => {
    const item = generateTrinket("amulet", randomDice(1, 3));
    expect(item.name).toBe("Жёлудь");
    expect(item.magic.grantsDefense).toBe(true);
    expect(item.magic.notes).toContain("молнии");
    expect(item.custom?.load).toBeNull();
  });
  it("свойство Спаситель жизни сохраняет жизнь один раз до нового ранения", () => {
    const c = person();
    c.vitals.initialWoundLimit = 2;
    const sword = makeItem("shortsword");
    sword.equipped = true;
    sword.magic.enchanted = true;
    sword.magic.gift = "Спаситель жизни";
    c.items.push(sword);
    addWounds(c, 2);
    expect(healthStatus(c)).toContain("Жив");
    addWounds(c, 0.5);
    expect(healthStatus(c)).toBe("Погиб");
  });
});

describe("Фэйри, стартовые формулы и ручной учёт", () => {
  it("без народной традиции репертуар пуст, обучение требует выбора", () => {
    const c = person();
    expect(faeSequence(c, "song")).toEqual([]);
    expect(faeSequence(c, "rune")).toEqual([]);
    const errors = formulaLearningErrors(c, formula("Песня Щита", "song"));
    expect(errors.join(" ")).toContain("Выберите народную традицию фэйри");
    c.magic.tradition = "дварф";
    expect(faeSequence(c, "song")).toHaveLength(10);
    expect(faeSequence(c, "rune")).toHaveLength(16);
  });
  it("стартовые формулы ограничены стоимостью 3 и постоянным Умом", () => {
    const c = person();
    c.traits.base.mind = 10;
    c.traits.temporary.mind = 2;
    const starters = starterFormulas(c);
    expect(starters.length).toBeGreaterThan(0);
    expect(
      starters.every((s) => Math.min(...s.modes.map((m) => m.cost)) <= 3),
    ).toBe(true);
    expect(starters.some((s) => s.name === "Полёт")).toBe(false);
  });
  it("временный Ум не отменяет требование Ума 10 для обучения", () => {
    const c = person();
    c.traits.base.mind = 8;
    c.traits.temporary.mind = 2;
    const errors = formulaLearningErrors(c, formula("Создание плодов"));
    expect(errors.join(" ")).toContain("Ум 10");
  });
  it("годовой учёт зачарований ведётся по оставленным записям вручную", () => {
    const c = magician();
    c.magic.enchantments.push({
      id: "a",
      name: "Меч",
      kind: "item",
      cost: 3,
      completionDay: 0,
      active: false,
      excluded: false,
      notes: "",
      pattern: "ᛏ",
    });
    expect(enchantmentUsage(c).annual).toBe(3);
    c.magic.enchantments = [];
    expect(enchantmentUsage(c).annual).toBe(0);
  });
});


const baseProps = { change: () => {}, notice: () => {} };
const renderInheritance = (c: Character) =>
  renderToStaticMarkup(createElement(Inheritance, { c, ...baseProps }));
const renderShop = (c: Character) =>
  renderToStaticMarkup(createElement(Shop, { c, ...baseProps }));

function inheritanceDraft() {
  const c = createCharacter();
  c.identity.name = "Искатель";
  rollTraits(c, () => 0.5);
  rollOrigin(c, () => 0.5);
  doubleAge(c);
  c.traits.ageLoss.strength = 1;
  c.traits.ageLoss.dexterity = 1;
  return c;
}

function addForeignKey(c: Character) {
  const key = makeItem("dagger");
  key.name = "Ключ";
  key.paidBronze = 0;
  key.magic.enchanted = true;
  c.items.push(key);
  return key;
}

describe("Наследство: интерфейс и сохранность сценариев", () => {
  it("скрывает блок без удвоения и до распределения потерь, затем показывает одну кнопку проверки", () => {
    const notDoubled = createCharacter();
    notDoubled.identity.name = "Искатель";
    rollTraits(notDoubled, () => 0.5);
    rollOrigin(notDoubled, () => 0.5);
    expect(renderInheritance(notDoubled)).toBe("");

    const unallocated = createCharacter();
    unallocated.identity.name = "Искатель";
    rollTraits(unallocated, () => 0.5);
    rollOrigin(unallocated, () => 0.5);
    doubleAge(unallocated);
    expect(renderInheritance(unallocated)).toBe("");

    const ready = inheritanceDraft();
    const html = renderInheritance(ready);
    expect(html).toContain("Наследство");
    expect(html).toContain("Проверить наследство");
    expect(html).not.toContain("Провести одну проверку наследства");
    expect((html.match(/<button/g) ?? []).length).toBe(1);
    expect(html).not.toContain("При 8+");
    expect(html).not.toContain("История наследства");
  });

  it("после неудачи показывает «Наследства нет» и не показывает чужой ключ", () => {
    const c = inheritanceDraft();
    addForeignKey(c);
    rollInheritance(c, randomDice(1, 1));
    expect(c.generation.inheritance.received).toBe(false);
    const html = renderInheritance(c);
    expect(html).toContain("Наследства нет");
    expect(html).not.toContain("Ключ");
    expect(html).not.toContain("Прежний владелец");
    expect(html).not.toContain("Обстоятельства получения");
    expect(html).not.toContain("Проверить наследство");
    expect(html).not.toContain("<button");
  });

  it("серебро 120 сер. в блоке и магазине; капитал 2 + 2 даёт 160 сер. в кошельке", () => {
    const c = inheritanceDraft();
    rollInheritance(c, randomDice(4, 4, 4, 4, 6, 6));
    expect(c.generation.inheritance.received).toBe(true);
    expect(c.generation.inheritance.category).toBe(8);
    expect(inheritanceMoney(c)).toBe(12000);
    expect(c.money.silver).toBe(120);
    const html = renderInheritance(c);
    expect(html).toContain("Наследство получено");
    expect(html).toContain("120 сер.");
    expect(html).not.toContain("<li>0 сер.</li>");
    expect(html).not.toContain("См. Снаряжение");
    expect(html).not.toContain("<button");
    expect((html.match(/<input|<textarea/g) ?? []).length).toBe(2);
    const shop = renderShop(c);
    expect(shop).toContain(
      '<p class="hint">Наследство уже учтено: 120 сер.</p>',
    );
    expect(shop).not.toContain("сер..");
    expect(shop).toContain("Наследство: 120 сер.");
    const copy = parseCharacterJson(exportCharacter(c)).character;
    expect(copy.money).toEqual(c.money);
    expect(inheritanceMoney(copy)).toBe(12000);
    expect(() => rollInheritance(copy)).toThrow("уже проведена");
    rollCapital(c, randomDice(2, 2));
    expect(c.money.silver).toBe(160);
    expect(inheritanceMoney(c)).toBe(12000);
  });

  it("деньги без вещей и деньги с амулетом не показывают чужой бесплатный зачарованный ключ", () => {
    const moneyOnly = inheritanceDraft();
    addForeignKey(moneyOnly);
    rollInheritance(moneyOnly, randomDice(4, 4, 4, 4, 6, 6));
    expect(moneyOnly.generation.inheritance.itemIds).toEqual([]);
    expect(inheritanceItemsMissing(moneyOnly)).toBe(false);
    const moneyHtml = renderInheritance(moneyOnly);
    expect(moneyHtml).toContain("120 сер.");
    expect(moneyHtml).not.toContain("Ключ");
    expect(moneyHtml).not.toContain("См. Снаряжение");

    const withAmulet = inheritanceDraft();
    addForeignKey(withAmulet);
    rollInheritance(withAmulet, randomDice(4, 4, 3, 4, 3, 1));
    expect(withAmulet.generation.inheritance.itemIds).toHaveLength(1);
    expect(inheritanceItemsMissing(withAmulet)).toBe(false);
    const amuletHtml = renderInheritance(withAmulet);
    expect(amuletHtml).toContain("60 сер.");
    expect(amuletHtml).toContain("<li>Соль</li>");
    expect((amuletHtml.match(/<li>/g) ?? []).length).toBe(2);
    expect(amuletHtml).not.toContain("Ключ");
    expect(amuletHtml).not.toContain("См. Снаряжение");
  });

  it("успех всегда показывает два необязательных поля и сохраняет заполненное одно", () => {
    const c = inheritanceDraft();
    rollInheritance(c, randomDice(4, 4, 4, 4, 6, 6));
    expect(c.generation.inheritance.owner).toBe("");
    expect(c.generation.inheritance.circumstances).toBe("");
    const empty = renderInheritance(c);
    expect(empty).toContain("Прежний владелец");
    expect(empty).toContain("Обстоятельства получения");
    expect((empty.match(/<input|<textarea/g) ?? []).length).toBe(2);
    c.generation.inheritance.owner = "Дед";
    const one = renderInheritance(c);
    expect(one).toContain('value="Дед"');
    expect((one.match(/<input|<textarea/g) ?? []).length).toBe(2);
  });

  it("последовательность 4 4 | 6 6 | 1 1 | 1 1 | 1 | 3 3 3 4 3 2 2 даёт три вещи с нулевым Б", () => {
    const c = inheritanceDraft();
    rollInheritance(
      c,
      randomDice(4, 4, 6, 6, 1, 1, 1, 1, 1, 3, 3, 3, 4, 3, 2, 2),
    );
    const items = inheritanceItems(c);
    expect(items.map((x) => x.name)).toEqual([
      "Распятие",
      "Жемчужина",
      "Меч заклинаний",
    ]);
    expect(c.generation.inheritance.itemIds).toHaveLength(3);
    expect(new Set(c.generation.inheritance.itemIds).size).toBe(3);
    expect(items[2].magic.B).toBe(0);
    expect(items[2].magic.gift).toBe("Меч заклинаний");
    const html = renderInheritance(c);
    expect(html).toContain("Наследство получено");
    expect(html).not.toContain("сер.");
    expect((html.match(/<li>/g) ?? []).length).toBe(3);
    expect(html).toContain("<li>Распятие</li>");
    expect(html).toContain("<li>Жемчужина</li>");
    expect(html).toContain("Б 0");
    expect(html).toContain("дар «Меч заклинаний»");
    expect(html).not.toContain("См. Снаряжение");
    expect(html).not.toContain("<button");
    c.generation.inheritance.itemIds = [
      items[0].id,
      items[0].id,
      items[1].id,
      items[2].id,
      items[2].id,
      "missing",
    ];
    expect(inheritanceItems(c)).toHaveLength(3);
    expect((renderInheritance(c).match(/<li>/g) ?? []).length).toBe(3);
  });

  it("доспех показывает М 0, клинок без дара — имя и Б, а чужие вещи не попадают в список", () => {
    const c = inheritanceDraft();
    addForeignKey(c);
    rollInheritance(
      c,
      randomDice(4, 4, 1, 2, 3, 3, 3, 3, 3, 3, 2, 2, 3, 3, 3),
    );
    expect(c.generation.inheritance.category).toBe(3);
    const items = inheritanceItems(c);
    expect(items).toHaveLength(2);
    expect(items[0].name).toBe("Семейный меч");
    expect(items[0].magic.B).toBe(0);
    expect(items[0].magic.gift).toBe("");
    expect(items[1].magic.M).toBe(0);
    expect(inheritanceItemsMissing(c)).toBe(false);
    const html = renderInheritance(c);
    expect(html).toContain("50 сер.");
    expect(html).toContain("Семейный меч · Б 0");
    expect(html).toContain(`${items[1].name} · М 0`);
    expect((html.match(/<li>/g) ?? []).length).toBe(3);
    expect(html).not.toContain("Ключ");
    expect(html).not.toContain("См. Снаряжение");
  });

  it("старое сохранение без связей сохраняет имущество и показывает «См. Снаряжение»", () => {
    const c = inheritanceDraft();
    rollInheritance(
      c,
      randomDice(4, 4, 1, 2, 3, 3, 3, 3, 3, 3, 2, 2, 3, 3, 3),
    );
    const inventory = structuredClone(c.items);
    c.generation.inheritance.itemIds = [];
    const html = renderInheritance(c);
    expect(c.items).toEqual(inventory);
    expect(html).toContain("Наследство получено");
    expect(html).toContain("50 сер.");
    expect(html).not.toContain("Семейный меч");
    expect((html.match(/См\. Снаряжение/g) ?? []).length).toBe(1);
    expect(inheritanceExpectedItemCount(c)).toBe(2);
    expect(inheritanceItemsMissing(c)).toBe(true);
    c.generation.inheritance.itemIds = [inventory[0].id];
    expect(inheritanceItems(c)).toHaveLength(1);
    expect(inheritanceItemsMissing(c)).toBe(true);
    expect(renderInheritance(c)).toContain("См. Снаряжение");
    expect(c.items).toEqual(inventory);

    const moneyOnly = inheritanceDraft();
    rollInheritance(moneyOnly, randomDice(4, 4, 4, 4, 6, 6));
    moneyOnly.generation.inheritance.itemIds = [];
    const moneyHtml = renderInheritance(moneyOnly);
    expect(moneyHtml).not.toContain("См. Снаряжение");
    expect(moneyHtml).toContain("120 сер.");
  });

  function legacyInheritance(
    category: number,
    extra: { label: string; dice: number[] }[] = [],
  ) {
    const c = inheritanceDraft();
    const categoryDice =
      category <= 7 ? [1, category - 1] : [6, category - 6];
    c.generation.inheritance = {
      ...c.generation.inheritance,
      checked: true,
      received: true,
      category,
      itemIds: [],
      rolls: [
        { label: "Основная проверка наследства", dice: [4, 4] },
        { label: "Категория наследства", dice: categoryDice },
        ...extra,
      ],
    };
    return c;
  }
  function withLinkedItems(c: Character, count: number) {
    const linked = Array.from({ length: count }, () => makeItem("dagger"));
    c.items.push(...linked);
    c.generation.inheritance.itemIds = linked.map((x) => x.id);
    return c;
  }
  const silver = (die: number) => ({
    label: "Серебро наследства",
    dice: [die],
  });
  const amulet = (die: number) => ({
    label: "Дополнительный амулет",
    dice: [die],
  });
  const additional = (die: number) => ({
    label: "Дополнительное наследство (к3 через к6)",
    dice: [die],
  });

  it("выводит число вещей старой записи по всем ветвям категории и бросков", () => {
    const cases: {
      category: number;
      extra: { label: string; dice: number[] }[];
      expected: number;
    }[] = [
      { category: 2, extra: [], expected: 1 },
      { category: 3, extra: [], expected: 2 },
      { category: 4, extra: [], expected: 2 },
      { category: 5, extra: [silver(3), amulet(1)], expected: 1 },
      { category: 9, extra: [silver(3), amulet(1)], expected: 1 },
      { category: 5, extra: [silver(3), amulet(6)], expected: 0 },
      { category: 9, extra: [silver(3), amulet(6)], expected: 0 },
      { category: 10, extra: [silver(3)], expected: 2 },
      { category: 11, extra: [silver(3)], expected: 2 },
      { category: 12, extra: [additional(1)], expected: 3 },
      { category: 12, extra: [additional(2)], expected: 3 },
      { category: 12, extra: [additional(3), silver(3)], expected: 2 },
      { category: 12, extra: [additional(6), silver(3)], expected: 2 },
    ];
    for (const { category, extra, expected } of cases) {
      const c = legacyInheritance(category, extra);
      expect(c.generation.inheritance.itemIds).toEqual([]);
      expect(inheritanceExpectedItemCount(c)).toBe(expected);
      expect(inheritanceItemsMissing(c)).toBe(expected > 0);
      const html = renderInheritance(c);
      if (expected > 0) {
        expect(html).toContain("Наследство получено");
        expect(html).toContain("См. Снаряжение");
      } else {
        expect(html).not.toContain("См. Снаряжение");
      }
    }
  });

  it("категория 12 различает k3 = 1 и k3 > 1 при двух связанных вещах", () => {
    const threeExpected = withLinkedItems(
      legacyInheritance(12, [additional(1)]),
      2,
    );
    expect(inheritanceExpectedItemCount(threeExpected)).toBe(3);
    expect(inheritanceItemsMissing(threeExpected)).toBe(true);
    expect(renderInheritance(threeExpected)).toContain("См. Снаряжение");

    const twoExpected = withLinkedItems(
      legacyInheritance(12, [additional(3), silver(3)]),
      2,
    );
    expect(inheritanceExpectedItemCount(twoExpected)).toBe(2);
    expect(inheritanceItemsMissing(twoExpected)).toBe(false);
    expect(renderInheritance(twoExpected)).not.toContain("См. Снаряжение");
  });

  it("исключение: причина и поле решения, затем «Решение Рефери записано» и снова ожидание", () => {
    const c = person();
    c.generation.baseAge = 51;
    c.generation.doubled = true;
    c.age = 102;
    rollInheritance(c, randomDice(3, 4));
    expect(c.generation.inheritance.pending).not.toBe("");
    expect(c.generation.inheritance.received).toBe(false);
    const waiting = renderInheritance(c);
    expect(waiting).toContain("Требуется решение Рефери");
    expect(waiting).toContain(c.generation.inheritance.pending);
    expect(waiting).toContain("Решение Рефери по исключению наследства");
    expect(waiting).not.toContain("Прежний владелец");
    expect(waiting).not.toContain("Обстоятельства получения");
    c.generation.inheritance.owner = "Отец";
    c.generation.inheritance.circumstances = "Завещание";
    expect(renderInheritance(c)).not.toContain("Отец");
    expect(c.generation.inheritance.owner).toBe("Отец");
    c.generation.inheritance.resolution = "Исключение одобрено";
    const resolved = renderInheritance(c);
    expect(resolved).toContain("Наследства нет");
    expect(resolved).toContain("Решение Рефери записано");
    expect(resolved).toContain("Решение Рефери по исключению наследства");
    expect(resolved).not.toContain("Требуется решение Рефери");
    expect(resolved).not.toContain(c.generation.inheritance.pending);
    c.generation.inheritance.resolution = "Наследство получено";
    const weird = renderInheritance(c);
    expect(weird).toContain("<h3>Наследства нет</h3>");
    expect(weird).toContain("Решение Рефери записано");
    expect(weird).not.toContain("<h3>Наследство получено</h3>");
    c.generation.inheritance.resolution = "   ";
    const cleared = renderInheritance(c);
    expect(cleared).toContain("Требуется решение Рефери");
    expect(cleared).toContain(c.generation.inheritance.pending);
    expect(cleared).not.toContain("Решение Рефери записано");
    expect(c.generation.inheritance.owner).toBe("Отец");
    expect(c.generation.inheritance.circumstances).toBe("Завещание");
  });
});
