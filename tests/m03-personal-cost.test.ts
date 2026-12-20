import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { formula, person } from "./helpers";
import { caster } from "./viii-1-helpers";
import {
  maintenanceCostNote,
  maintenanceReference,
  personalFormulaCosts,
  traditionMultiplier,
} from "../src/engine/magic";
import { Magic } from "../src/ui/Magic";
import { MagicLearning } from "../src/ui/MagicLearning";
import type { Character } from "../src/model/character";

function withPath(path: Character["magic"]["path"], additional = "") {
  const c = caster(16);
  c.magic.path = path;
  c.magic.additional = additional as Character["magic"]["additional"];
  return c;
}

describe("M03: личная стоимость изученных формул", () => {
  it("Свет: особая формула «Ветер» стоит 12, время и спасбросок базовые", () => {
    const c = caster(16);
    const wind = formula("Ветер", "special");
    expect(traditionMultiplier(c, "special")).toBe(2);
    expect(personalFormulaCosts(c, wind)).toEqual([
      {
        base: 6,
        multiplier: 2,
        cost: 12,
        rounds: 5,
        save: 8,
      },
    ]);
  });
  it.each([
    ["light", "", "common", 1, "Подчинение разума"],
    ["light", "", "special", 2, "Ветер"],
    ["light", "", "light", 1, "Исцеление"],
    ["light", "", "dark", null, "Управление мёртвыми"],
    ["dark", "", "dark", 1, "Управление мёртвыми"],
    ["dark", "", "special", 2, "Ветер"],
    ["dark", "", "light", null, "Исцеление"],
    ["independent", "", "special", 1, "Ветер"],
    ["independent", "light", "light", 2, "Исцеление"],
    ["independent", "light", "dark", null, "Управление мёртвыми"],
    ["independent", "dark", "dark", 2, "Управление мёртвыми"],
    ["independent", "dark", "light", null, "Исцеление"],
  ] as const)(
    "путь %s / дополнительно %s / группа %s → множитель %s",
    (path, additional, group, multiplier, name) => {
      const c = withPath(path, additional);
      const spell = formula(name, group);
      expect(traditionMultiplier(c, group)).toBe(multiplier);
      const [mode] = personalFormulaCosts(c, spell);
      expect(mode.multiplier).toBe(multiplier);
      expect(mode.cost).toBe(
        multiplier === null ? null : spell.modes[0].cost * multiplier,
      );
      expect(mode.rounds).toBe(spell.modes[0].rounds);
      expect(mode.save).toBe(spell.modes[0].save);
    },
  );
  it("фэйри: Песни и Руны не получают множитель пути", () => {
    for (const path of ["light", "dark", "independent", "undecided"] as const) {
      const c = caster(16);
      c.magic.path = path;
      c.magic.additional = "light";
      for (const [name, group] of [
        ["Песня Ветра", "song"],
        ["Руна Перехода", "rune"],
      ] as const) {
        const spell = formula(name, group);
        expect(traditionMultiplier(c, group)).toBe(1);
        expect(personalFormulaCosts(c, spell)[0]).toMatchObject({
          base: spell.modes[0].cost,
          multiplier: 1,
          cost: spell.modes[0].cost,
          rounds: spell.modes[0].rounds,
          save: spell.modes[0].save,
        });
      }
    }
  });
  it("неопределённый путь не даёт личную стоимость необщим формулам", () => {
    const c = person();
    c.magic.path = "undecided";
    expect(personalFormulaCosts(c, formula("Ветер", "special"))[0].cost).toBe(
      null,
    );
    expect(
      personalFormulaCosts(c, formula("Подчинение разума", "common"))[0].cost,
    ).toBe(formula("Подчинение разума", "common").modes[0].cost);
  });
  it("особое поддержание сохраняет точное условие и получает поправку пути", () => {
    const c = caster(16);
    const wind = formula("Ветер", "special");
    expect(maintenanceReference(wind)).toContain(
      "Каждый последующий час поддержания требует 1 Напряжения",
    );
    expect(maintenanceCostNote(c, wind)).toContain("2 Напряжения");
    expect(maintenanceCostNote(c, wind)).toContain("×2");
    expect(maintenanceCostNote(c, wind)).toContain(
      "за следующий час поддержания парусов",
    );
    const dark = caster(16);
    expect(maintenanceCostNote(dark, formula("Управление мёртвыми", "dark"))).toContain(
      "недоступно",
    );
    const independent = withPath("independent", "light");
    expect(traditionMultiplier(independent, "special")).toBe(1);
    expect(maintenanceCostNote(independent, wind)).toBe("");
    const fae = caster(16);
    expect(maintenanceCostNote(fae, formula("Песня Ветра", "song"))).toBe("");
    const darkPath = withPath("dark");
    expect(
      maintenanceCostNote(darkPath, formula("Управление мёртвыми", "dark")),
    ).toBe("");
    expect(
      maintenanceCostNote(c, formula("Подчинение разума", "common")),
    ).toBe("");
  });
  it("UI изученных формул показывает 12/2, а каталог обучения — базовую стоимость", () => {
    const c = caster(16);
    const wind = formula("Ветер", "special");
    c.magic.known = [wind.id];
    const html = renderToStaticMarkup(
      createElement(Magic, {
        c,
        change: () => {},
        notice: () => {},
        openEducation: () => {},
      }),
    );
    expect(html).toContain("Изученные формулы");
    expect(html).toContain("Колдовской путь: Свет");
    expect(html).toContain("Обучение");
    expect(html).toContain("12 Напр.");
    expect(html).toContain("базовая 6 × 2");
    expect(html).toContain("5 раундов");
    expect(html).toContain("спасбросок 8+");
    expect(html).toContain("Каждый последующий час поддержания требует 1");
    expect(html).toContain("Поправка колдовского пути (×2)");
    expect(html).toContain("2 Напряжения за следующий час поддержания парусов");
    expect(html).not.toContain("Начать подготовку");
    expect(html).not.toContain("Каталог Чар, Песен и Рун");
    const learning = renderToStaticMarkup(
      createElement(MagicLearning, {
        c,
        change: () => {},
        notice: () => {},
      }),
    );
    expect(learning).toContain("Каталог Чар, Песен и Рун · обучение");
    expect(learning).toContain(
      "базовая: 6 Напр. · 5 раундов · спасбросок 8+",
    );
    expect(learning).toContain("Колдовской путь");
    expect(learning).toContain("Народная традиция фэйри");
  });
});
