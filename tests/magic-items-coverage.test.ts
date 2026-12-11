import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { catalogs } from "../src/data";
import {
  activateTalisman,
  advancePreparation,
  assistanceAvailable,
  itemPool,
  strainLimit,
} from "../src/engine/magic";
import {
  amuletActions,
  itemProperties,
  passiveDescription,
  savingBonus,
  type SaveContext,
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
const complete = (c: Character) => {
  for (let i = 0; i < 4; i++) advancePreparation(c);
};
const amulets = catalogs.magicItems.filter((x) => x.category === "amulet");

describe("каждый амулет имеет проверяемую механическую поверхность", () => {
  const manualOnly = new Set(["Соль", "Красный коралл", "Бурый коралл"]);
  it.each(amulets.map((x) => x.name))("%s", (name) => {
    const { c, item } = bearer(name),
      actions = amuletActions(c, item),
      save = Math.max(
        ...(
          [
            "general",
            "magic",
            "dark-disaster",
            "lightning",
            "weather",
            "poison",
            "curse",
            "soul",
            "fear",
          ] as SaveContext[]
        ).map((context) => savingBonus(c, context).bonus),
      ),
      score = ["Пепел", "Ворон", "Кровь"].includes(name),
      pool = ["Волосы", "Лотос"].includes(name);
    expect(
      actions.length > 0 ||
        save > 0 ||
        score ||
        pool ||
        !!passiveDescription(c, item) ||
        manualOnly.has(name),
    ).toBe(true);
    if (manualOnly.has(name)) {
      expect(actions).toHaveLength(0);
      expect(item.magic.notes).toContain(catalogs.magicItems.find((x) => x.name === name)!.body);
    }
  });
});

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
    expect(amuletActions(c, item).map((x) => x.id)).toEqual(["light", "unlock"]);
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
  it("одновременно действует один пробуждённый талисман", () => {
    const c = magician();
    c.mode = "campaign";
    c.magic.arts = [
      { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
    ];
    const first = trinket("Турмалин"),
      second = trinket("Бык");
    c.items.push(first, second);
    activateTalisman(c, first.id, "darkness");
    complete(c);
    const firstEffect = c.magic.effects.at(-1)!;
    expect(firstEffect.active).toBe(true);
    activateTalisman(c, second.id, "strength");
    complete(c);
    expect(firstEffect.active).toBe(false);
    expect(first.magic.activeMode).toBe("");
    expect(second.magic.activeMode).toBe("strength");
  });
  it("Алмаз: защита от Безумия и обмана восприятия до конца схватки", () => {
    const { c, item } = (() => {
      const base = magician();
      base.mode = "campaign";
      base.magic.arts = [
        { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
      ];
      const item = trinket("Алмаз");
      base.items.push(item);
      equip(base, item.id, true);
      return { c: base, item };
    })();
    activateTalisman(c, item.id, "protection");
    complete(c);
    expect(savingBonus(c, "madness").immune).toBe(true);
    expect(savingBonus(c, "illusion").immune).toBe(true);
    expect(savingBonus(c, "poison").immune).toBe(false);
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
    activateTalisman(c, item.id, "mind");
    complete(c);
    expect(effectiveScores(c).mind).toBe(20);
    expect(strainLimit(c)).toBe(5);
  });
  it("Змеевик: гниение не требует контакта и ждёт решения Рефери", () => {
    const { c, item } = (() => {
      const base = magician();
      base.mode = "campaign";
      base.magic.arts = [
        { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
      ];
      const item = trinket("Змеевик");
      base.items.push(item);
      equip(base, item.id, true);
      return { c: base, item };
    })();
    activateTalisman(c, item.id, "rot");
    complete(c);
    const effect = c.magic.effects.at(-1)!;
    expect(effect.contact).toBe(false);
    expect(effect.status).toBe("pending");
  });
  it("все 18 талисманов имеют непустые уникальные свойства", () => {
    const talismans = catalogs.magicItems.filter((x) => x.category === "talisman");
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
