import { describe, expect, it } from "vitest";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { catalogs } from "../src/data";
import { formula, magician, person } from "./helpers";
import { caster } from "./viii-1-helpers";
import {
  formulaLearningDays,
  formulaLearningStatus,
  knownSpells,
  startFormulaStudy,
} from "../src/engine/magic";
import { makeRecord, type Character } from "../src/model/character";
import { Magic } from "../src/ui/Magic";
import { MagicLearning } from "../src/ui/MagicLearning";
import { InitialMagic } from "../src/ui/InitialMagic";
import type { ScreenProps } from "../src/ui/shared";
import { SheetEducation } from "../src/ui/SheetEducation";
import { CreationEducation } from "../src/ui/CreationEducation";

const base = { change: () => {}, notice: () => {} };

function renderMagic(
  c: Character,
  extra: { openEducation?: () => void } = {},
) {
  return renderToStaticMarkup(
    createElement(Magic, { c, ...base, ...extra }),
  );
}

function renderLearning(
  c: Character,
  extra: { onStartSorcery?: () => void; sorceryAvailable?: boolean } = {},
) {
  return renderToStaticMarkup(
    createElement(MagicLearning, { c, ...base, ...extra }),
  );
}

function renderInitial(c: Character, showFae: boolean) {
  return renderToStaticMarkup(
    createElement(InitialMagic, { c, ...base, showFae }),
  );
}

function renderEducation(
  c: Character,
  component: ComponentType<ScreenProps> = SheetEducation,
) {
  const target = globalThis as unknown as {
    matchMedia?: typeof matchMedia;
  };
  const previous = target.matchMedia;
  target.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof matchMedia;
  try {
    return renderToStaticMarkup(createElement(component, { c, ...base }));
  } finally {
    if (previous === undefined) Reflect.deleteProperty(target, "matchMedia");
    else target.matchMedia = previous;
  }
}

describe("раунд 2B: экран магии только для кампании", () => {
  it("в создании Magic ничего не выводит и не содержит ветвей начального обучения", () => {
    const c = magician();
    expect(c.mode).toBe("creation");
    const html = renderMagic(c);
    expect(html).toBe("");
    expect(html).not.toContain("Включить в начальное образование");
    expect(html).not.toContain("Начальное магическое обучение");
    expect(html).not.toContain("Действующие воздействия");
  });
  it("в кампании первыми идут изученные формулы, путь и кнопка «Обучение»", () => {
    const c = caster(16);
    const wind = formula("Ветер", "special");
    c.magic.known = [wind.id];
    const html = renderMagic(c, { openEducation: () => {} });
    expect(html).toContain("Изученные формулы");
    expect(html).toContain("Колдовской путь: Свет");
    expect(html).toContain("Обучение");
    expect(html).toContain("12 Напр.");
    expect(html).not.toContain("Текущее Напряжение (изменяется вручную)");
    expect(html).not.toContain("Известно ");
    expect(html).not.toContain("Каталог Чар, Песен и Рун");
    expect(html).not.toContain("Действующие воздействия");
    expect(html.indexOf("Изученные формулы")).toBeLessThan(
      html.indexOf("Начертания и постоянные зачарования"),
    );
  });
  it("поиск по изученным формулам появляется только при списке длиннее пяти", () => {
    const c = caster(40);
    const common = catalogs.spells
      .filter((x) => x.group === "common")
      .slice(0, 6)
      .map((x) => x.id);
    c.magic.known = common.slice(0, 5);
    const five = renderMagic(c);
    expect(five).not.toContain("Поиск по изученным формулам");
    c.magic.known = common;
    const six = renderMagic(c);
    expect(six).toContain("Поиск по изученным формулам");
  });
  it("начертания и исследования доступны без искусств и при пустых списках", () => {
    const c = person();
    c.mode = "campaign";
    c.magic.arts = [];
    const html = renderMagic(c);
    expect(html).toContain("Начертания и постоянные зачарования");
    expect(html).toContain("Записать завершённое зачарование");
    expect(html).toContain("Магические исследования");
    expect(html).toContain("Записать исследование или освоенный способ");
  });
  it("исследование показывает только название и одно поле прогресса с результатом", () => {
    const c = caster(40);
    const record = makeRecord("research", "Опыт с рунами");
    record.status = "старый статус";
    record.description = "старое описание";
    record.result = "Первый вывод";
    c.magic.methods.push(record);
    const html = renderMagic(c);
    expect(html).toContain("Название способа или исследования");
    expect(html).toContain("Прогресс и результат");
    expect(html).toContain("Первый вывод");
    expect(html).not.toContain("Согласованные цель, срок, стоимость и условия");
    expect(html).not.toContain("Прогресс и статус исследования");
    expect(html).not.toContain("старый статус");
    expect(html).not.toContain("старое описание");
  });
  it("покровитель оставляет вид, союз и одну заметку; старые поля не выводятся", () => {
    const c = caster(40);
    Object.assign(c.magic.animalPatron!, {
      species: "Волк",
      active: true,
      activity: "Стаи лесных волков",
      obligations: "Не нападать на волков",
      abilities: "Облик волка",
      call: "Зов стаи",
      loss: "Союз разорван",
      notes: "Короткая заметка",
    });
    const html = renderMagic(c);
    expect(html).toContain("Вид покровителя");
    expect(html).toContain("Союз действует: +1 к спасброскам против Чар");
    expect(html).toContain("Заметка о покровителе");
    expect(html).toContain("Короткая заметка");
    expect(html).not.toContain("Активность и обычаи вида");
    expect(html).not.toContain("Обязательства перед покровителем");
    expect(html).not.toContain("Способности, облик и язык животных");
    expect(html).not.toContain("Записи Зова");
    expect(html).not.toContain("Потеря союза и восстановление");
    expect(html).not.toContain("Союз разорван · отметить прекращение");
    expect(html).not.toContain("движок не разыгрывает");
  });
  it("повышения и редкое исправление разделены; перенос — только при ручной генерации", () => {
    const c = caster(40);
    c.generation.manual = false;
    const normal = renderMagic(c);
    expect(normal).toContain("<h2>Повышения</h2>");
    expect(normal).toContain("Записать повышение +3");
    expect(normal).toContain(
      "<summary>Редкое исправление листа · решение Рефери</summary>",
    );
    expect(normal).toContain("Основание решения Рефери");
    expect(normal).toContain("Исключение Рефери для покровителя");
    expect(normal).not.toContain("Внести ранее освоенное");
    expect(normal).not.toContain("Ум при прежнем освоении искусства");
    c.generation.manual = true;
    const manual = renderMagic(c);
    expect(manual).toContain("Внести ранее освоенное");
    expect(manual).toContain("Ум при прежнем освоении искусства");
  });
});

describe("раунд 2B: единый расчёт и каталог обучения", () => {
  it("formulaLearningStatus и startFormulaStudy используют один расчёт доступности", () => {
    const c = caster(40);
    const available = catalogs.spells.find(
      (x) =>
        x.group === "common" &&
        !knownSpells(c).includes(x.id) &&
        !c.education.some((e) => e.courseId === "formula:" + x.id),
    )!;
    const before = formulaLearningStatus(c, available);
    expect(before).toMatchObject({
      learned: false,
      pending: false,
      errors: [],
      days: 14,
      available: true,
    });
    const entry = startFormulaStudy(c, available);
    expect(entry.courseId).toBe("formula:" + available.id);
    expect(entry.completed).toBe(false);
    const pending = formulaLearningStatus(c, available);
    expect(pending).toMatchObject({
      learned: false,
      pending: true,
      available: false,
    });
    expect(() => startFormulaStudy(c, available)).toThrow(/уже начато/);
    const dark = formula("Управление мёртвыми", "dark");
    const blocked = formulaLearningStatus(c, dark);
    expect(blocked.available).toBe(false);
    expect(blocked.errors.join(" ")).toMatch(/колдовской путь/);
    expect(() => startFormulaStudy(c, dark)).toThrow(/колдовской путь/);
  });
  it("длительность изучения зависит от группы формулы", () => {
    expect(formulaLearningDays(formula("Создание плодов", "common"))).toBe(14);
    expect(formulaLearningDays(formula("Ветер", "special"))).toBe(28);
    expect(formulaLearningDays(formula("Песня Ветра", "song"))).toBe(30);
    expect(formulaLearningDays(formula("Руна Перехода", "rune"))).toBe(30);
  });
  it("MagicLearning показывает путь, фэйри, каталог с базовой стоимостью и свои поля основания", () => {
    const c = caster(40);
    c.magic.path = "independent";
    c.magic.additional = "light";
    c.generation.manual = false;
    const html = renderLearning(c);
    expect(html).toContain("Сверхъестественное обучение");
    expect(html).toContain("Колдовской путь");
    expect(html).toContain("Дополнительная традиция независимого пути");
    expect(html).toContain("Народная традиция фэйри");
    expect(html).toContain("Основание доступа человека");
    expect(html).toContain("Язык традиции фэйри");
    expect(html).toContain("Предыстория, язык и соответствующая музыкальная или ремесленная подготовка согласованы");
    expect(html).toContain("Поиск магической формулы");
    expect(html).toContain("Только известные формулы");
    expect(html).toContain("Начать изучение · 14 дней");
    expect(html).toContain("базовая:");
    expect(html).not.toContain("Внести изученную ранее");
    expect(html).not.toContain("Завершённая магическая подготовка для повышения");
    c.generation.manual = true;
    const manual = renderLearning(c);
    expect(manual).toContain("Внести изученную ранее");
    expect(manual).toContain("Основание внесения:");
  });
  it("персонаж без искусств получает первое обучение в MagicLearning, а не экран с Напряжением 0/0", () => {
    const c = person();
    c.mode = "campaign";
    c.magic.arts = [];
    const html = renderLearning(c, {
      onStartSorcery: () => {},
      sorceryAvailable: true,
    });
    expect(html).toContain("Сверхъестественные искусства ещё не освоены");
    expect(html).toContain("Перейти к курсу «Заклинатель»");
    expect(html).toContain("Народная традиция фэйри");
    expect(html).toContain("Начать изучение · 14 дней");
    expect(html).not.toContain("0 / 0");
    expect(html).not.toContain("Текущее Напряжение");
  });
  it("Блок образования открывает обучение магии кнопкой, а не отдельной вкладкой", () => {
    const campaign = person();
    campaign.mode = "campaign";
    campaign.magic.arts = [];
    const html = renderEducation(campaign);
    expect(html).toContain("Образование");
    expect(html).toContain("Сверхъестественное обучение");
    expect(html).not.toContain("Текущее Напряжение (изменяется вручную)");
    expect(html).not.toContain("Изученные формулы");
    const creation = person();
    const creationHtml = renderEducation(creation, CreationEducation);
    expect(creationHtml).toContain("Начальное искусство фэйри");
  });
  it("InitialMagic использует карточку формулы и сохраняет выбор стартовых формул и фэйри", () => {
    const c = magician();
    const html = renderInitial(c, false);
    expect(html).toContain("Начальное сверхъестественное обучение");
    expect(html).toContain("Выберите три Общие формулы · 3 / 3");
    const starter = catalogs.spells.find((x) => x.group === "common")!;
    expect(html).toContain(`<span>${starter.name}</span>`);
    expect(html).toContain("Описание формулы");
    expect(html).toContain("Колдовской путь");
    c.magic.path = "independent";
    const independent = renderInitial(c, false);
    expect(independent).toContain(
      "Дополнительная традиция независимого пути",
    );
    const fae = renderInitial(c, true);
    expect(fae).toContain("Народная традиция фэйри");
    expect(fae).toContain("Язык традиции фэйри");
    expect(fae).toContain("Наставник искусства фэйри");
    expect(fae).toContain(
      "Язык, наставник и соответствующая подготовка согласованы с Рефери",
    );
  });
});
