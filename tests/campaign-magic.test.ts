import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { person, formula, magician } from "./helpers";
import { caster } from "./viii-1-helpers";
import { exportCharacter, parseCharacterJson, validateCharacter } from "../src/storage";
import {
  addMagicEffect,
  enchantmentUsage,
  maintenanceReference,
  normalizeMagicEffects,
  permanentConsecrationCost,
  recordEnchantment,
  recordPermanentConsecration,
  setEnchantmentActive,
  setEnchantmentExcluded,
  strainLimit,
} from "../src/engine/magic";
import type { Character } from "../src/model/character";
import { Magic } from "../src/ui/Magic";
import { ActiveEffects } from "../src/ui/MagicEffects";

const roundtrip = (c: Character) =>
  parseCharacterJson(exportCharacter(c)).character;

describe("3.3.22: уточнения формул и новые Чары", () => {
  it("Очарование человека, Повиновение, Снятие чар и Телепатия сохраняют обновлённые условия", () => {
    expect(formula("Очарование человека").body).toContain(
      "После первого успешного очарования человек единоразово получает −1 к спасброску при каждой новой попытке",
    );
    expect(formula("Повиновение", "light").body).toContain(
      "Спасброска в этом случае нет",
    );
    expect(formula("Снятие чар").body).toContain("Стоимость снимаемых Чар");
    expect(formula("Телепатия / мысленные удары").body).toContain(
      "нужен общий язык",
    );
  });
  it("справочная стоимость поддержания извлекается из описания формул", () => {
    expect(
      maintenanceReference(formula("Управление мёртвыми", "dark")),
    ).toContain("1 единица Напряжения каждые 24 часа");
    expect(maintenanceReference(formula("Подчинение разума"))).toContain(
      "1 единица Напряжения каждые 24 часа",
    );
    expect(maintenanceReference(formula("Ветер", "special"))).toContain(
      "поддержания требует 1 Напряжения",
    );
    expect(maintenanceReference(formula("Зрение Мага"))).toBe("");
    expect(formula("Левитация").modes[0].save).toBeNull();
    for (const name of ["Руна Кузнеца", "Руна Клинка"])
      expect(formula(name, "rune").duration).toBe("24 часа");
    expect(formula("Руна Кузнеца", "rune").distance).toContain(
      "оружия, доспеха или щита из цветного металла",
    );
    expect(formula("Руна Ловушек", "rune").body).toContain(
      "до первого срабатывания",
    );
    expect(formula("Руна Предвидения", "rune").body).toContain(
      "На каждый учебный день",
    );
    expect(maintenanceReference(formula("Левитация"))).toBe("");
  });
});

describe("упрощённый учёт магии", () => {
  it("текущее Напряжение меняется вручную, предел остаётся расчётным", () => {
    const c = magician();
    expect(strainLimit(c)).toBe(3);
    c.magic.strain = 2;
    expect(roundtrip(c).magic.strain).toBe(2);
  });
  it("действующие воздействия — простой редактируемый список", () => {
    const c = caster();
    const id = addMagicEffect(c, "Управление мёртвыми");
    const effect = c.magic.effects.find((x) => x.id === id)!;
    effect.target = "Кладбище";
    effect.notes =
      "Подчинено 5 мертвецов.\nСледующая оплата 17 марта в 14:00.\nПоддержание — 5 Напряжения в сутки.";
    const restored = roundtrip(c);
    expect(restored.magic.effects).toEqual([
      {
        id,
        name: "Управление мёртвыми",
        target: "Кладбище",
        notes:
          "Подчинено 5 мертвецов.\nСледующая оплата 17 марта в 14:00.\nПоддержание — 5 Напряжения в сутки.",
        active: true,
      },
    ]);
    restored.magic.effects[0].notes = "Запись изменена вручную";
    restored.magic.effects[0].active = false;
    expect(roundtrip(restored).magic.effects[0]).toMatchObject({
      notes: "Запись изменена вручную",
      active: false,
    });
  });
  it("старая механическая запись импортируется как простая без запуска механики", () => {
    const c = magician();
    const f = formula("Подчинение разума");
    const raw = JSON.parse(exportCharacter(c));
    raw.character.magic.preparation = {
      formulaId: f.id,
      state: "preparing",
      rounds: 10,
      remaining: 4,
      baseCost: 8,
      actualCost: 8,
      ownCost: 8,
    };
    raw.character.magic.effects = [
      {
        id: "legacy",
        name: "Подчинение разума",
        formulaId: f.id,
        baseCost: 8,
        nextDueHour: 24,
        active: true,
        status: "active",
        target: "Стражник",
        notes: "Старая заметка",
        result: "Цель подчинена",
        maintenance: { cost: 1, intervalHours: 24, failure: "suspend" },
        resistance: { intervalHours: 168, nextDueHour: 168, failures: 0, permanentAfter: 3, permanent: false },
        undeadTargets: [{ id: "x", nextDueHour: 24 }],
        reviewRequired: ["уточнить"],
      },
    ];
    raw.character.magic.timeHours = 42;
    raw.character.magic.lastRestHour = 12;
    const imported = parseCharacterJson(JSON.stringify(raw)).character;
    expect(
      imported.magic as unknown as Record<string, unknown>,
    ).toMatchObject({});
    expect(
      (imported.magic as unknown as Record<string, unknown>).preparation,
    ).toBeUndefined();
    expect(
      (imported.magic as unknown as Record<string, unknown>).timeHours,
    ).toBeUndefined();
    expect(
      (imported.magic as unknown as Record<string, unknown>).lastRestHour,
    ).toBeUndefined();
    expect(imported.magic.effects).toHaveLength(2);
    expect(imported.magic.effects[0]).toEqual({
      id: "legacy",
      name: "Подчинение разума",
      target: "Стражник",
      notes:
        "Старая заметка\nПоддержание: 1 ед. Напряжения каждые 24 часа.\nСледующая оплата: на 24-м часу.\nСледующий спасбросок: на 168-м часу.\nТребует уточнения: уточнить.\nЦель подчинена",
      active: true,
    });
    expect(imported.magic.effects[1]).toMatchObject({
      name: "Подчинение разума",
      target: "",
      notes:
        "Незаконченная подготовка: Подчинение разума.\nСобственного Напряжения оплачено: 8.\nОсталось раундов: 4 из 10.",
      active: true,
    });
    expect(typeof imported.magic.effects[1].id).toBe("string");
    expect(imported.magic.effects[1].id).not.toBe("");
    expect(imported.magic.strain).toBe(c.magic.strain);
    expect(normalizeMagicEffects(structuredClone(imported))).toEqual(imported);
  });
  it("импорт без старой подготовки и с обычными эффектами не падает", () => {
    const c = person();
    delete (c.magic as unknown as Record<string, unknown>).effects;
    expect(() => validateCharacter(structuredClone(c))).not.toThrow();
  });
});

describe("журнал зачарований", () => {
  it("Освящение предмета и ворот учитывается раздельно с указанного дня", () => {
    const c = caster(40);
    const item = recordPermanentConsecration(c, "Камень", "", "item", 23);
    const focus = recordPermanentConsecration(
      c,
      "Ворота крепости",
      "",
      "focus",
      57,
    );
    expect(roundtrip(c).magic.enchantments).toMatchObject([
      { kind: "item", cost: 4, completionDay: 23 },
      { kind: "focus", cost: 4, completionDay: 57 },
    ]);
    expect(enchantmentUsage(c)).toEqual({ annual: 4, focuses: 4 });
    setEnchantmentActive(c, focus, false);
    expect(enchantmentUsage(c)).toEqual({ annual: 4, focuses: 0 });
    setEnchantmentExcluded(c, item, true);
    expect(enchantmentUsage(c)).toEqual({ annual: 0, focuses: 0 });
  });
  it("Освящение стоимостью 4 и ручной учёт записей", () => {
    const c = caster(40);
    expect(permanentConsecrationCost).toBe(4);
    recordPermanentConsecration(c, "Камень у ворот");
    expect(c.magic.enchantments.at(-1)).toMatchObject({
      name: "Постоянное Освящение: Камень у ворот",
      kind: "item",
      cost: 4,
      active: true,
    });
    expect(enchantmentUsage(c).annual).toBe(4);
    recordEnchantment(c, {
      name: "Бытовое зачарование: плащ",
      kind: "item",
      cost: 1,
      notes: "Плащ не промокает под дождём",
    });
    expect(enchantmentUsage(c).annual).toBe(5);
    const small = caster(3);
    expect(() => recordPermanentConsecration(small, "Алтарь")).toThrow(
      /предел/,
    );
    const restored = roundtrip(c);
    expect(restored.magic.enchantments).toHaveLength(2);
  });
});

describe("интерфейс магии", () => {
  it("показывает изученные формулы, путь, справочное поддержание и исследования без счётчика Напряжения", () => {
    const c = caster();
    c.magic.known = [formula("Управление мёртвыми", "dark").id];
    c.magic.strain = 2;
    addMagicEffect(c, "Управление мёртвыми");
    const html = renderToStaticMarkup(
      createElement(Magic, { c, change: () => {}, notice: () => {} }),
    );
    expect(html).toContain("Изученные формулы");
    expect(html).toContain("Колдовской путь: Свет");
    expect(html).toContain("Обучение");
    expect(html).toContain("Стоимость поддержания (справочно)");
    expect(html).toContain("1 единица Напряжения каждые 24 часа");
    expect(html).toContain("Магические исследования");
    expect(html).not.toContain("Текущее Напряжение (изменяется вручную)");
    expect(html).not.toContain("Известно ");
    expect(html).not.toContain("Действующие воздействия");
    expect(html).not.toContain("Начать подготовку и накопить Напряжение");
    expect(html).not.toContain("Подготовка магии");
    expect(html).not.toContain("Учёт игрового времени");
    expect(html).not.toContain("Очередность оплаты");
  });
  it("компактный список воздействий раскрывает поля только по выбору и по draft", () => {
    const c = caster();
    const id = addMagicEffect(c, "Управление мёртвыми");
    const compact = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c,
        change: () => {},
        notice: () => {},
      }),
    );
    expect(compact).toContain(`data-effect="${id}"`);
    expect(compact).toContain("Изменить");
    expect(compact).toContain("Завершить");
    expect(compact).not.toContain("Название воздействия");
    expect(compact).not.toContain("<textarea");
    const draft = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c,
        change: () => {},
        notice: () => {},
        creating: true,
      }),
    );
    expect(draft).toContain("Название воздействия");
    expect(draft).toContain("Сохранить воздействие");
    expect(draft).toContain("Отмена");
    const empty = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c: caster(),
        change: () => {},
        notice: () => {},
      }),
    );
    expect(empty).toContain("Действующие воздействия");
    expect(empty).toContain("Добавить воздействие");
    expect(empty).not.toContain("data-effect=");
  });
});
