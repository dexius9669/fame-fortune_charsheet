import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { makeItem } from "../src/engine/equipment";
import { MagicItemCard } from "../src/ui/MagicItems";
import { readFileSync } from "node:fs";
import { catalogs } from "../src/data";
import {
  assistanceAvailable,
  itemPool,
  strainLimit,
} from "../src/engine/magic";
import {
  amuletActions,
  itemProperties,
  savingBonus,
} from "../src/engine/magic-items";
import { effectiveScores } from "../src/engine/core";
import { equip } from "../src/engine/equipment";
import { generateTrinket } from "../src/engine/inheritance";
import { magician, person, randomDice } from "./helpers";
import type { Character } from "../src/model/character";

function trinket(name: string) {
  const d = catalogs.magicItems.find((x) => x.name === name)!,
    same = catalogs.magicItems.filter((x) => x.category === d.category),
    n = same.findIndex((x) => x.name === name);
  return generateTrinket(
    d.category as "amulet" | "talisman",
    randomDice(Math.floor(n / 6) * 2 + 1, (n % 6) + 1, 1, 1),
  );
}
function bearer(name: string, c: Character = person()) {
  c.mode = "campaign";
  const item = trinket(name);
  c.items.push(item);
  equip(c, item.id, true);
  return { c, item };
}
function caster(name: string) {
  const c = magician();
  c.mode = "campaign";
  c.magic.arts = [
    { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
  ];
  const item = trinket(name);
  c.items.push(item);
  equip(c, item.id, true);
  return { c, item };
}

describe("амулеты, меняющие Черты", () => {
  const base = () => {
    const c = person();
    for (const trait of ["strength", "dexterity", "health", "mind"] as const)
      c.traits.base[trait] = 10;
    return c;
  };
  it("Пепел: Сила +20% с округлением вверх", () => {
    const { c } = bearer("Пепел", base());
    expect(effectiveScores(c).strength).toBe(12);
    expect(effectiveScores(c).mind).toBe(10);
  });
  it("Ворон: Ум +20% для действий", () => {
    const { c } = bearer("Ворон", base());
    expect(effectiveScores(c).mind).toBe(12);
  });
  it("Кровь: физические +20%, Ум −1, не ниже 2", () => {
    const { c } = bearer("Кровь", base());
    expect(effectiveScores(c).strength).toBe(12);
    expect(effectiveScores(c).dexterity).toBe(12);
    expect(effectiveScores(c).health).toBe(12);
    expect(effectiveScores(c).mind).toBe(9);
    c.traits.base.mind = 2;
    expect(effectiveScores(c).mind).toBe(2);
  });
});

describe("амулеты с отдельным запасом Напряжения", () => {
  it("Волосы: 20% личного Предела, с округлением вверх", () => {
    const { c, item } = caster("Волосы");
    expect(strainLimit(c)).toBe(3);
    expect(itemPool(c, item)).toBe(1);
    expect(assistanceAvailable(c, item)).toBe(1);
  });
  it("Лотос: 6 + 20% от Предела, увеличенного на 6", () => {
    const { c, item } = caster("Лотос");
    expect(itemPool(c, item)).toBe(8);
    expect(assistanceAvailable(c, item)).toBe(8);
  });
});

describe("свойства амулетов по носителю", () => {
  it("Мандрагора даёт Свет и Отпирание без колдовства", () => {
    const { c, item } = bearer("Мандрагора");
    expect(amuletActions(c, item).map((x) => x.id)).toEqual([
      "light",
      "unlock",
    ]);
  });
  it("Кошка, Ворон и Чеснок доступны обычному носителю", () => {
    for (const [name, ids] of [
      ["Кошка", ["weather"]],
      ["Ворон", ["direction"]],
      ["Чеснок", ["dispel"]],
      ["Топаз", ["sanity"]],
    ] as const)
      expect(amuletActions(person(), trinket(name)).map((x) => x.id)).toEqual([
        ...ids,
      ]);
  });
  it("Агат, Воздух и Топаз открывают особые действия Заклинателю", () => {
    for (const [name, ids] of [
      ["Агат", ["antidote"]],
      ["Воздух", ["flight"]],
      ["Топаз", ["animal", "sanity"]],
    ] as const) {
      const { c, item } = caster(name);
      expect(amuletActions(c, item).map((x) => x.id)).toEqual([...ids]);
    }
  });
});

describe("специальные талисманы", () => {
  it("Алмаз: защита от Безумия и обмана восприятия при выбранном режиме", () => {
    const base = magician();
    base.mode = "campaign";
    base.magic.arts = [
      { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
    ];
    const item = trinket("Алмаз");
    base.items.push(item);
    equip(base, item.id, true);
    item.magic.activeMode = "protection";
    expect(savingBonus(base, "madness").immune).toBe(true);
    expect(savingBonus(base, "illusion").immune).toBe(true);
    expect(savingBonus(base, "poison").immune).toBe(false);
  });
  it("Изумруд · Разум удваивает Ум и пересчитывает текущий Предел", () => {
    const c = magician();
    c.mode = "campaign";
    c.magic.arts = [
      { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
    ];
    const item = trinket("Изумруд");
    c.items.push(item);
    equip(c, item.id, true);
    item.magic.activeMode = "mind";
    expect(effectiveScores(c).mind).toBe(20);
    expect(strainLimit(c)).toBe(5);
  });
  it("Змеевик: гниение описано без требования контакта", () => {
    const properties = itemProperties(magician(), trinket("Змеевик"));
    expect(properties.find((x) => x.id === "rot")?.contact).toBe(false);
  });
  it("все 18 талисманов имеют непустые уникальные свойства", () => {
    const talismans = catalogs.magicItems.filter(
      (x) => x.category === "talisman",
    );
    expect(talismans).toHaveLength(18);
    for (const definition of talismans) {
      const properties = itemProperties(magician(), trinket(definition.name));
      expect(properties.length, definition.name).toBeGreaterThan(0);
      expect(new Set(properties.map((x) => x.id)).size).toBe(properties.length);
    }
  });
  it("карта соответствия покрывает все 36 предметов и их строки", () => {
    const doc = readFileSync(
      new URL("../docs/MAGIC_ITEMS_MAPPING.md", import.meta.url),
      "utf8",
    );
    expect(catalogs.magicItems).toHaveLength(36);
    for (const item of catalogs.magicItems)
      expect(doc).toContain(`| ${item.name} | ${item.line} |`);
  });
});

describe("карточка магического предмета", () => {
  it("показывает полное сохранённое описание и ручные числовые свойства", () => {
    const c = person();
    const item = makeItem("shortsword");
    item.magic.enchanted = true;
    item.magic.notes =
      "Первый абзац описания.\n\nВторой важный абзац о свойствах клинка.";
    item.magic.attack = 2;
    item.magic.defense = 1;
    item.magic.save = 3;
    item.magic.owner = "Старый мастер";
    item.magic.material = "Серебро";
    c.items.push(item);
    const html = renderToStaticMarkup(
      createElement(MagicItemCard, {
        c,
        change: () => {},
        notice: () => {},
        item,
      }),
    );
    expect(html).toContain("Полное описание");
    expect(html).toContain("Второй важный абзац о свойствах клинка.");
    expect(html).toContain("Прибавка к БА");
    expect(html).toContain("Прибавка к БЗ");
    expect(html).toContain("Прибавка к спасброскам");
    expect(html).toContain("Старый мастер");
    expect(html).toContain("Серебро");
  });
  it("оставляет один переключатель влияющего свойства и не дублирует запись воздействий", () => {
    const c = magician();
    c.mode = "campaign";
    c.magic.arts = [
      { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
    ];
    const item = trinket("Бык");
    c.items.push(item);
    equip(c, item.id, true);
    const html = renderToStaticMarkup(
      createElement(MagicItemCard, {
        c,
        change: () => {},
        notice: () => {},
        item,
      }),
    );
    expect(html).toContain("Активное свойство предмета");
    expect(html).toMatch(/<option value="strength"[^>]*>Удвоение Силы<\/option>/);
    expect(html.match(/<select/g)).toHaveLength(1);
    expect(html).not.toContain("Свойства и применение");
    expect(html).not.toContain("Записать воздействие вручную");
    expect(html).not.toContain("Свойство для записи воздействия");
    expect(html).not.toContain("Цель свойства");
    expect(html).not.toContain("Свойство предмета:");
  });
  it("справочное свойство не получает переключатель активного режима", () => {
    const c = magician();
    c.mode = "campaign";
    c.magic.arts = [
      { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
    ];
    const item = trinket("Петух");
    c.items.push(item);
    equip(c, item.id, true);
    const html = renderToStaticMarkup(
      createElement(MagicItemCard, {
        c,
        change: () => {},
        notice: () => {},
        item,
      }),
    );
    expect(html).not.toContain("Активное свойство предмета");
    expect(html).not.toContain("<select");
  });
  it("показывает отдельный запас Жёлтого в активном режиме", () => {
    const c = magician();
    c.mode = "campaign";
    c.magic.arts = [
      { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
    ];
    const item = trinket("Жёлтый");
    item.magic.activeMode = "yellow";
    c.items.push(item);
    equip(c, item.id, true);
    const html = renderToStaticMarkup(
      createElement(MagicItemCard, {
        c,
        change: () => {},
        notice: () => {},
        item,
      }),
    );
    expect(html).toContain("Отдельный запас Напряжения");
    expect(html).toContain("0 / 3");
    expect(html).toContain("Доступно: 3");
    item.magic.poolUsed = 1;
    const used = renderToStaticMarkup(
      createElement(MagicItemCard, {
        c,
        change: () => {},
        notice: () => {},
        item,
      }),
    );
    expect(used).toContain("1 / 3");
    expect(used).toContain("Доступно: 2");
  });
});
