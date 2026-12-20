import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { caster } from "./viii-1-helpers";
import { exportCharacter, parseCharacterJson } from "../src/storage";
import {
  enchantmentUsage,
  recordEnchantment,
  setEnchantmentActive,
  setEnchantmentExcluded,
  strainLimit,
} from "../src/engine/magic";
import { Magic } from "../src/ui/Magic";
import type { Character } from "../src/model/character";

const roundtrip = (c: Character) =>
  parseCharacterJson(exportCharacter(c)).character;

describe("M04: журнал зачарований и годовая сумма", () => {
  it("сохраняет название, стоимость и день завершения, включая 0", () => {
    const c = caster(40);
    const zero = recordEnchantment(c, {
      name: "Щит",
      kind: "item",
      cost: 3,
      completionDay: 0,
      pattern: "ᛏ",
      notes: "Обряд завершён в первый день.",
    });
    const day = recordEnchantment(c, {
      name: "Плащ",
      kind: "item",
      cost: 2,
      completionDay: 17,
      notes: "Обряд завершён в семнадцатый день.",
    });
    const defaulted = recordEnchantment(c, {
      name: "Верёвка",
      kind: "item",
      cost: 1,
      notes: "Без указания дня.",
    });
    expect(c.magic.enchantments.find((x) => x.id === zero)).toMatchObject({
      name: "Щит",
      cost: 3,
      completionDay: 0,
      excluded: false,
    });
    expect(c.magic.enchantments.find((x) => x.id === day)).toMatchObject({
      name: "Плащ",
      cost: 2,
      completionDay: 17,
      excluded: false,
    });
    expect(
      c.magic.enchantments.find((x) => x.id === defaulted)!.completionDay,
    ).toBe(0);
    const restored = roundtrip(c);
    expect(
      restored.magic.enchantments.map((x) => [
        x.name,
        x.cost,
        x.completionDay,
        x.excluded,
      ]),
    ).toEqual([
      ["Щит", 3, 0, false],
      ["Плащ", 2, 17, false],
      ["Верёвка", 1, 0, false],
    ]);
    expect(() =>
      recordEnchantment(c, {
        name: "Ошибка",
        kind: "item",
        cost: 1,
        completionDay: -1,
        notes: "Недопустимый день.",
      }),
    ).toThrow(/день/);
  });
  it("старая запись без флага excluded читается как неучитываемая в исключении", () => {
    const c = caster(40);
    recordEnchantment(c, {
      name: "Щит",
      kind: "item",
      cost: 3,
      completionDay: 0,
      notes: "Обряд завершён.",
    });
    const raw = JSON.parse(exportCharacter(c));
    delete raw.character.magic.enchantments[0].excluded;
    const restored = parseCharacterJson(JSON.stringify(raw)).character;
    expect(restored.magic.enchantments[0].excluded).toBe(false);
    expect(enchantmentUsage(restored).annual).toBe(3);
  });
  it("ручное исключение убирает запись из годовой суммы, сохраняя её", () => {
    const c = caster(40);
    const id = recordEnchantment(c, {
      name: "Щит",
      kind: "item",
      cost: 3,
      completionDay: 0,
      notes: "Обряд завершён.",
    });
    expect(enchantmentUsage(c).annual).toBe(3);
    setEnchantmentExcluded(c, id, true);
    expect(c.magic.enchantments).toHaveLength(1);
    expect(c.magic.enchantments[0]).toMatchObject({
      id,
      name: "Щит",
      excluded: true,
    });
    expect(enchantmentUsage(c).annual).toBe(0);
    // Repeated exclusion is idempotent.
    setEnchantmentExcluded(c, id, true);
    expect(enchantmentUsage(c).annual).toBe(0);
    expect(c.magic.enchantments).toHaveLength(1);
    // Undo returns the work to the annual sum.
    setEnchantmentExcluded(c, id, false);
    expect(enchantmentUsage(c).annual).toBe(3);
    setEnchantmentExcluded(c, id, false);
    expect(enchantmentUsage(c).annual).toBe(3);
    // Exclusion roundtrips and old records without the flag stay included.
    setEnchantmentExcluded(c, id, true);
    expect(roundtrip(c).magic.enchantments[0].excluded).toBe(true);
    expect(enchantmentUsage(roundtrip(c)).annual).toBe(0);
  });
  it("active влияет только на фокусы и узоры, не на годовую сумму предметов", () => {
    const c = caster(40);
    const item = recordEnchantment(c, {
      name: "Щит",
      kind: "item",
      cost: 3,
      completionDay: 0,
      notes: "Обряд завершён.",
    });
    const focus = recordEnchantment(c, {
      name: "Фокус у ворот",
      kind: "focus",
      cost: 2,
      completionDay: 0,
      notes: "Постоянный фокус.",
    });
    const ward = recordEnchantment(c, {
      name: "Охранный узор",
      kind: "ward",
      cost: 1,
      completionDay: 0,
      notes: "Одноразовый узор.",
    });
    expect(enchantmentUsage(c)).toEqual({ annual: 3, focuses: 3 });
    setEnchantmentActive(c, item, false);
    expect(enchantmentUsage(c)).toEqual({ annual: 3, focuses: 3 });
    setEnchantmentActive(c, focus, false);
    expect(enchantmentUsage(c)).toEqual({ annual: 3, focuses: 1 });
    setEnchantmentActive(c, focus, false);
    expect(enchantmentUsage(c).focuses).toBe(1);
    setEnchantmentActive(c, ward, false);
    expect(enchantmentUsage(c).focuses).toBe(0);
    setEnchantmentActive(c, focus, true);
    expect(enchantmentUsage(c)).toEqual({ annual: 3, focuses: 2 });
    // An excluded item leaves the annual total regardless of its active flag.
    setEnchantmentExcluded(c, item, true);
    setEnchantmentActive(c, item, true);
    expect(enchantmentUsage(c).annual).toBe(0);
  });
  it("исключённая старая работа освобождает годовой предел для новой", () => {
    const c = caster(3);
    expect(strainLimit(c)).toBe(3);
    const first = recordEnchantment(c, {
      name: "Щит",
      kind: "item",
      cost: 3,
      completionDay: 0,
      notes: "Обряд завершён.",
    });
    expect(() =>
      recordEnchantment(c, {
        name: "Лишнее",
        kind: "item",
        cost: 1,
        notes: "Сверх предела.",
      }),
    ).toThrow(/предел/);
    setEnchantmentExcluded(c, first, true);
    expect(enchantmentUsage(c).annual).toBe(0);
    const second = recordEnchantment(c, {
      name: "Новый щит",
      kind: "item",
      cost: 3,
      completionDay: 5,
      notes: "Обряд завершён после исключения старой записи.",
    });
    expect(enchantmentUsage(c).annual).toBe(3);
    expect(c.magic.enchantments).toHaveLength(2);
    expect(c.magic.enchantments.find((x) => x.id === second)).toBeTruthy();
    expect(() => setEnchantmentExcluded(c, "missing", true)).toThrow(
      /не найдена/,
    );
    expect(() => setEnchantmentActive(c, "missing", true)).toThrow(
      /не найдена/,
    );
  });
  it("UI: поле дня, ручное исключение, подсказка про 365 дней и отсутствие совета удалять", () => {
    const c = caster(40);
    const item = recordEnchantment(c, {
      name: "Щит",
      kind: "item",
      cost: 3,
      completionDay: 0,
      notes: "Обряд завершён.",
    });
    const focus = recordEnchantment(c, {
      name: "Фокус у ворот",
      kind: "focus",
      cost: 2,
      completionDay: 12,
      notes: "Постоянный фокус.",
    });
    const html = renderToStaticMarkup(
      createElement(Magic, { c, change: () => {}, notice: () => {} }),
    );
    expect(html).toContain("День завершения (допустим 0)");
    expect(html).toContain("Исключить из годовой суммы (запись сохраняется)");
    expect(html).toContain("день 0");
    expect(html).toContain("день 12");
    expect(html).toContain("365 дней");
    expect(html).not.toMatch(/удаляйте/iu);
    expect(html).not.toContain("Удалить запись зачарования");
    expect(html).toContain("Зачарование или заряд действует");
    expect(html).toContain("3 / 40");
    expect(html).toContain("2 / 40");
    setEnchantmentExcluded(c, item, true);
    const excludedHtml = renderToStaticMarkup(
      createElement(Magic, { c, change: () => {}, notice: () => {} }),
    );
    expect(excludedHtml).toContain("исключено из годовой суммы");
    expect(excludedHtml).toContain("0 / 40");
    expect(focus).toBeTruthy();
  });
});
