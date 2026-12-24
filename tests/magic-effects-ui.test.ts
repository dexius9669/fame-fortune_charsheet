import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { addMagicEffect } from "../src/engine/magic";
import { Overview } from "../src/ui/PlaySheet";
import { Summary } from "../src/ui/Sheet";
import {
  ActiveEffects,
  EFFECT_HISTORY_PAGE,
  applyEffectDraft,
  effectDraftError,
  emptyEffectDraft,
  historyPage,
} from "../src/ui/MagicEffects";
import { charm, caster } from "./viii-1-helpers";
import { person } from "./helpers";

const noChange = () => {};

describe("M02-UI: компактный список воздействий", () => {
  it("5 воздействий дают 5 строк, а до выбора нет полей редактирования", () => {
    const c = caster();
    for (let i = 1; i <= 5; i++) {
      const id = addMagicEffect(c, `Воздействие ${i}`);
      const record = c.magic.effects.find((x) => x.id === id)!;
      record.target = `Цель ${i}`;
      record.notes = `Заметка ${i}`;
    }
    const html = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c,
        change: noChange,
        notice: noChange,
      }),
    );
    expect(html.match(/data-effect="/g)).toHaveLength(5);
    expect(html).toContain("Воздействие 5");
    expect(html).toContain("Цель: Цель 5");
    expect(html).toContain("Заметка 5");
    expect(html).toContain("Изменить");
    expect(html).toContain("Завершить");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("Воздействие действует");
  });

  it("без записей секция видна с кнопкой, а draft не создаёт пустую строку", () => {
    const c = caster();
    const empty = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c,
        change: noChange,
        notice: noChange,
      }),
    );
    expect(empty).toContain("Действующие воздействия");
    expect(empty).toContain("Добавить воздействие");
    expect(empty).not.toContain("data-effect=");
    const before = c.magic.effects.length;
    const html = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c,
        change: noChange,
        notice: noChange,
        creating: true,
      }),
    );
    expect(html).toContain("Название воздействия");
    expect(html).toContain("Цель");
    expect(html).toContain("Сохранить воздействие");
    expect(html).toContain("Отмена");
    expect(c.magic.effects).toHaveLength(before);
    expect(c.magic.effects).toEqual([]);
  });

  it("пустое название запрещено, а сохранение draft добавляет одну полную запись", () => {
    const c = caster();
    expect(effectDraftError(emptyEffectDraft())).toBe(
      "Укажите название воздействия.",
    );
    expect(effectDraftError(emptyEffectDraft())).not.toBe("");
    expect(
      applyEffectDraft(c, { name: "   ", target: "Цель", notes: "Текст" }),
    ).toBeNull();
    expect(c.magic.effects).toHaveLength(0);
    const notes = "Первая строка.\n" + "Длинный текст. ".repeat(40) + "Конец";
    const id = applyEffectDraft(c, {
      name: "  Управление мёртвыми  ",
      target: "  Кладбище  ",
      notes,
    });
    expect(id).toBeTruthy();
    expect(c.magic.effects).toHaveLength(1);
    expect(c.magic.effects[0]).toMatchObject({
      name: "Управление мёртвыми",
      target: "Кладбище",
      active: true,
    });
    expect(c.magic.effects[0].notes).toBe(notes);
    expect(effectDraftError({ name: "Название", target: "", notes })).toBe("");
  });

  it("история: свёрнута, порции по 50, полный текст, возврат и удаление", () => {
    expect(EFFECT_HISTORY_PAGE).toBe(50);
    const c = caster();
    for (let i = 1; i <= 60; i++) {
      const id = addMagicEffect(c, `Завершённое ${i}`);
      c.magic.effects.find((x) => x.id === id)!.active = false;
    }
    const longNote = "Начало.\n" + "Полный текст. ".repeat(50) + "Конец.";
    c.magic.effects[0].notes = longNote;
    const closed = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c,
        change: noChange,
        notice: noChange,
      }),
    );
    expect(closed).toContain("Завершённые воздействия · 60");
    expect(closed).not.toContain('data-effect="');
    const open = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c,
        change: noChange,
        notice: noChange,
        initialEndedOpen: true,
      }),
    );
    expect(open.match(/data-effect="/g)).toHaveLength(50);
    expect(open).toContain("Показать ещё 50");
    expect(open).toContain("Вернуть в действующие");
    expect(open).toContain("Удалить запись воздействия");
    expect(open).toContain("Конец.");
    expect(open).toContain("Полный текст. ".repeat(50));
    expect(historyPage(c.magic.effects, 50)).toHaveLength(50);
    expect(historyPage(c.magic.effects, 100)).toHaveLength(60);
  });
});

describe("M02-UI: Напряжение в сводке", () => {
  it("при освоенных искусствах сводка редактирует d.magic.strain с min=0", () => {
    const c = caster(10);
    c.magic.strain = 3;
    const html = renderToStaticMarkup(
      createElement(Summary, { c, change: noChange }),
    );
    expect(html).toContain('aria-label="Текущее Напряжение"');
    expect(html).toContain('min="0"');
    expect(html).toContain('value="3"');
    expect(html).toContain("/ 10");
    const ordinary = person();
    ordinary.mode = "campaign";
    const withoutMagic = renderToStaticMarkup(
      createElement(Summary, { c: ordinary, change: noChange }),
    );
    expect(withoutMagic).not.toContain("Текущее Напряжение");
  });

  it("главный лист: применяемые свойства рядом с Чертами и кнопка воздействия в Состоянии", () => {
    const c = caster(10);
    c.mode = "campaign";
    const bull = charm("Бык");
    bull.equipped = true;
    bull.magic.activeMode = "strength";
    c.items.push(bull);
    addMagicEffect(c, "Управление мёртвыми");
    const html = renderToStaticMarkup(
      createElement(Overview, {
        c,
        change: noChange,
        notice: noChange,
        openInventory: noChange,
      }),
    );
    expect(html).toContain(`data-applied-item="${bull.id}"`);
    expect(html).toContain("Применяемые свойства предметов");
    expect(html).toContain("Удвоение Силы");
    expect(html).toContain("Источник: Бык");
    expect(html).not.toContain("data-magic-item");
    expect(html).toContain("Действующие воздействия");
    expect(html).toContain("Добавить воздействие");
    // applied properties block goes right after the trait table
    const traits = html.indexOf('id="traits-heading"');
    const applied = html.indexOf("Применяемые свойства предметов");
    const state = html.indexOf("Состояние");
    expect(traits).toBeGreaterThan(-1);
    expect(applied).toBeGreaterThan(traits);
    expect(state).toBeGreaterThan(applied);
  });
});
