import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SheetEducation } from "../src/ui/SheetEducation";
import {
  addCustomEducationRecord,
  addEducationRecord,
  campaignEducation,
  completeStudy,
  educationResult,
  hasEducationRecord,
  languageList,
  makeStudy,
} from "../src/engine/education";
import { changeTrait, finishCreation } from "../src/engine/character";
import { attackProfile, setWeaponMode, weaponUse } from "../src/engine/combat";
import { makeItem } from "../src/engine/equipment";
import { exportCharacter, parseCharacterJson } from "../src/storage";
import { person, trained } from "./helpers";

describe("XVIII-07 запись результата на листе", () => {
  it("добавляет Плавание одним выбором сразу освоенным без срока и анкеты", () => {
    const c = person();
    c.mode = "campaign";
    const entry = addEducationRecord(c, "swim");
    expect(entry.completed).toBe(true);
    expect(entry.assignedDays).toBe(0);
    expect(entry.studiedDays).toBe(0);
    expect(entry.requirementsConfirmed).toBe(false);
    expect(campaignEducation(c).known.has("swim")).toBe(true);
    expect(() => addEducationRecord(c, "swim")).toThrow("уже есть");
    const restored = parseCharacterJson(exportCharacter(c)).character;
    expect(restored.education).toHaveLength(1);
    expect(restored.education[0]?.courseId).toBe("swim");
    expect(campaignEducation(restored).known.has("swim")).toBe(true);
  });

  it("сохраняет свою запись по одному названию и не создаёт вторую копию", () => {
    const c = person();
    c.mode = "campaign";
    const entry = addCustomEducationRecord(c, "Ремонт лодок");
    expect(entry.custom?.name).toBe("Ремонт лодок");
    expect(entry.completed).toBe(true);
    expect(entry.assignedDays).toBe(0);
    expect(() => addCustomEducationRecord(c, " ремонт лодок ")).toThrow(
      "уже есть",
    );
    const restored = parseCharacterJson(exportCharacter(c)).character;
    expect(restored.education).toHaveLength(1);
    expect(campaignEducation(restored).entries[0]?.course.name).toBe(
      "Ремонт лодок",
    );
  });

  it("переносит незавершённое обучение с 10 днями и осваивает без смены расхода", () => {
    const c = person();
    const entry = makeStudy(c, "swim");
    entry.completed = false;
    entry.studiedDays = 10;
    entry.initialDays = 10;
    c.education.push(entry);
    finishCreation(c);
    expect(educationResult(c).initialSpent).toBe(10);
    const light = campaignEducation(c).entries[0]!;
    expect(light.complete).toBe(false);
    expect(light.entry.studiedDays).toBe(10);
    completeStudy(c, entry.id);
    expect(entry.completed).toBe(true);
    expect(entry.studiedDays).toBe(10);
    expect(entry.initialDays).toBe(10);
    expect(educationResult(c).initialSpent).toBe(10);
    expect(campaignEducation(c).known.has("swim")).toBe(true);
  });

  it("изменение Ума и правка заметок не меняют пройденные 10 дней", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.mind = 5;
    const entry = makeStudy(c, "language", "Эльфийский");
    entry.completed = false;
    entry.studiedDays = 10;
    entry.assignedDays = 180;
    entry.notes = "Занятия у реки";
    c.education.push(entry);
    const before = structuredClone(entry);
    changeTrait(c, "mind", 4);
    entry.notes = "Прервали на неделю";
    expect(entry.studiedDays).toBe(10);
    expect(entry.assignedDays).toBe(before.assignedDays);
    expect(entry.notes).toBe("Прервали на неделю");
    completeStudy(c, entry.id);
    expect(entry.studiedDays).toBe(10);
    expect(entry.notes).toBe("Прервали на неделю");
  });

  it("сохраняет прежние сроки, заметки и специализации при чтении и экспорте", () => {
    const c = person();
    c.mode = "campaign";
    const entry = makeStudy(c, "lore", "Право");
    entry.completed = false;
    entry.assignedDays = 900;
    entry.studiedDays = 120;
    entry.agreedDays = 900;
    entry.creditDays = 30;
    entry.notes = "Старая заметка";
    c.education.push(entry);
    const restored = parseCharacterJson(exportCharacter(c)).character;
    expect(restored.education[0]).toMatchObject({
      topic: "Право",
      assignedDays: 900,
      studiedDays: 120,
      agreedDays: 900,
      creditDays: 30,
      notes: "Старая заметка",
    });
    const row = campaignEducation(restored).entries[0]!;
    expect(row.entry.notes).toBe("Старая заметка");
    expect(row.course.name).toBe("Область знаний");
  });
});

describe("XVIII-07 ступени оружия, метание и источники умений", () => {
  it("принимает явную ступень −1, 0 и +1 без расчёта дней", () => {
    const c = person();
    c.mode = "campaign";
    addEducationRecord(c, "weapon:sword", "", -1);
    addEducationRecord(c, "weapon:dagger", "", 0);
    addEducationRecord(c, "weapon:mace", "", 1);
    const mods = campaignEducation(c).weaponModifiers;
    expect(mods.sword).toBe(-1);
    expect(mods.dagger).toBe(0);
    expect(mods.mace).toBe(1);
    const sword = makeItem("shortsword"),
      dagger = makeItem("dagger"),
      mace = makeItem("mace");
    c.items.push(sword, dagger, mace);
    expect(attackProfile(c, sword).training).toBe(-1);
    expect(attackProfile(c, dagger).training).toBe(0);
    expect(attackProfile(c, mace).training).toBe(1);
    completeStudy(c, c.education[1]!.id);
    expect(campaignEducation(c).weaponModifiers.dagger).toBe(1);
    expect(attackProfile(c, dagger).training).toBe(1);
  });

  it("выводит ступень из записанных дней и зачёта по правилам XVIII", () => {
    const c = person();
    c.mode = "campaign";
    const bow = makeStudy(c, "weapon:shortbow");
    bow.completed = false;
    bow.assignedDays = 1080;
    bow.studiedDays = 539;
    c.education.push(bow);
    expect(campaignEducation(c).weaponModifiers.shortbow).toBe(-1);
    bow.studiedDays = 540;
    expect(campaignEducation(c).weaponModifiers.shortbow).toBe(0);
    bow.completed = true;
    expect(campaignEducation(c).weaponModifiers.shortbow).toBe(1);
  });

  it("учитывает зачтённую половину старой записи без двойного счёта", () => {
    const c = person();
    c.mode = "campaign";
    const bow = makeStudy(c, "weapon:shortbow");
    bow.completed = false;
    bow.assignedDays = 1080;
    bow.creditDays = 540;
    bow.studiedDays = 0;
    c.education.push(bow);
    expect(campaignEducation(c).weaponModifiers.shortbow).toBe(0);
    bow.creditDays = 539;
    expect(campaignEducation(c).weaponModifiers.shortbow).toBe(-1);
  });

  it("перенесённая из генератора запись с зачётом считает полный срок по остатку и зачёту", () => {
    const c = person();
    c.mode = "campaign";
    const bow = makeStudy(c, "weapon:shortbow");
    bow.initial = true;
    bow.completed = false;
    bow.assignedDays = 540;
    bow.creditDays = 540;
    bow.studiedDays = 0;
    c.education.push(bow);
    expect(campaignEducation(c).weaponModifiers.shortbow).toBe(0);
  });

  it("учитывает практику с конкретным оружием незавершённой профессии", () => {
    const c = person();
    c.mode = "campaign";
    const ranger = makeStudy(c, "ranger");
    ranger.completed = false;
    ranger.studiedDays = 500;
    c.education.push(ranger);
    expect(campaignEducation(c).weaponModifiers.handaxe).toBeUndefined();
    ranger.weaponProgress.handaxe = 179;
    expect(campaignEducation(c).weaponModifiers.handaxe).toBe(-1);
    ranger.weaponProgress.handaxe = 180;
    expect(campaignEducation(c).weaponModifiers.handaxe).toBe(0);
    ranger.weaponProgress.handaxe = 360;
    expect(campaignEducation(c).weaponModifiers.handaxe).toBe(1);
  });

  it("применяет владение кинжалом и при метании", () => {
    const c = person();
    c.mode = "campaign";
    addEducationRecord(c, "weapon:dagger", "", 1);
    const dagger = makeItem("dagger");
    c.items.push(dagger);
    const use = weaponUse(c, dagger);
    expect(use.mode).toBe("melee");
    expect(use.profile.training).toBe(1);
    expect(campaignEducation(c).weaponModifiers.dagger).toBe(1);
    setWeaponMode(c, dagger.id, "throw");
    expect(weaponUse(c, dagger).profile.training).toBe(1);
    addEducationRecord(c, "weapon:mace", "", 1);
    const mace = makeItem("mace");
    c.items.push(mace);
    expect(weaponUse(c, mace).profile.training).toBe(1);
    expect(weaponUse(c, mace).throwable).toBe(false);
  });

  it("удаление одной профессии не лишает умения из другого источника", () => {
    const c = person();
    c.mode = "campaign";
    trained(c, "ranger");
    trained(c, "sailor", "Общий");
    trained(c, "weapon:handaxe");
    addEducationRecord(c, "swim");
    expect(campaignEducation(c).known.has("weapon:handaxe")).toBe(true);
    expect(campaignEducation(c).known.has("swim")).toBe(true);
    c.education = c.education.filter((x) => x.courseId !== "ranger");
    expect(campaignEducation(c).known.has("weapon:handaxe")).toBe(true);
    expect(campaignEducation(c).known.has("forest")).toBe(false);
    c.education = c.education.filter((x) => x.courseId !== "sailor");
    expect(campaignEducation(c).known.has("swim")).toBe(true);
    expect(campaignEducation(c).known.has("weapon:dagger")).toBe(false);
  });

  it("языки различают устную речь и грамотность", () => {
    const c = person();
    c.mode = "campaign";
    addEducationRecord(c, "language", "Эльфийский");
    addEducationRecord(c, "literacy", "Эльфийский");
    addEducationRecord(c, "language", "Дварфийский");
    const languages = languageList(c);
    expect(languages.find((x) => x.name === "Эльфийский")).toMatchObject({
      spoken: true,
      literate: true,
    });
    expect(languages.find((x) => x.name === "Дварфийский")).toMatchObject({
      spoken: true,
      literate: false,
    });
    expect(campaignEducation(c).known.has("language:эльфийский")).toBe(true);
    expect(campaignEducation(c).known.has("literacy:эльфийский")).toBe(true);
  });

  it("дубликат специализации не добавляется, а другая специализация разрешена", () => {
    const c = person();
    c.mode = "campaign";
    addEducationRecord(c, "engineer", "Военная");
    expect(hasEducationRecord(c, "engineer", "Военная")).toBe(true);
    expect(hasEducationRecord(c, "engineer", "Гражданская")).toBe(false);
    expect(() => addEducationRecord(c, "engineer", "Военная")).toThrow(
      "уже есть",
    );
    addEducationRecord(c, "engineer", "Гражданская");
    expect(c.education).toHaveLength(2);
    expect(hasEducationRecord(c, "engineer", "Военная")).toBe(true);
    expect(
      hasEducationRecord(
        c,
        "engineer",
        "Военная",
        c.education.find((x) => x.topic === "Военная")!.id,
      ),
    ).toBe(false);
  });

  it("проверяет специализацию и правило Ума при ручной записи", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.mind = 9;
    expect(() => addEducationRecord(c, "engineer", "Флотская")).toThrow(
      "инженерную область",
    );
    expect(() => addEducationRecord(c, "soldier-bow", "sling")).toThrow(
      "вид лука",
    );
    expect(() => addEducationRecord(c, "sorcery")).toThrow("Ум 10");
    changeTrait(c, "mind", 1);
    const entry = addEducationRecord(c, "sorcery");
    expect(entry.completed).toBe(true);
  });

  it("освоенная профессия даёт умения независимо от порядка записей", () => {
    const c = person();
    c.mode = "campaign";
    addEducationRecord(c, "cavalry");
    expect(campaignEducation(c).known.has("cavalry")).toBe(true);
    expect(campaignEducation(c).known.has("riding")).toBe(true);
    expect(campaignEducation(c).weaponModifiers.sword).toBeUndefined();
    addEducationRecord(c, "weapon:sword", "", 1);
    expect(campaignEducation(c).weaponModifiers.sword).toBe(1);
    expect(campaignEducation(c).known.has("riding")).toBe(true);
  });

  it("освоение старой initial-записи без initialDays сохраняет исходный расход", () => {
    const c = person();
    c.mode = "campaign";
    const entry = makeStudy(c, "swim");
    entry.initial = true;
    entry.initialDays = null;
    entry.completed = false;
    entry.studiedDays = 10;
    entry.assignedDays = 60;
    c.education.push(entry);
    completeStudy(c, entry.id);
    expect(entry.initialDays).toBe(10);
    expect(entry.studiedDays).toBe(10);
    expect(educationResult(c).initialSpent).toBe(10);
  });

  it("старая запись с нулевым сроком и без отметки считается освоенной", () => {
    const c = person();
    c.mode = "campaign";
    const old = makeStudy(c, "swim");
    old.completed = false;
    old.assignedDays = 0;
    old.studiedDays = 0;
    c.education.push(old);
    expect(campaignEducation(c).entries[0]?.complete).toBe(true);
    expect(campaignEducation(c).known.has("swim")).toBe(true);
    expect(educationResult(c).entries[0]?.complete).toBe(true);
  });
});

const base = { change: () => {}, notice: () => {} };
function renderSheetEducation(
  c: ReturnType<typeof person>,
  extra: { openMagic?: boolean } = {},
) {
  return renderToStaticMarkup(
    createElement(SheetEducation, { c, ...base, ...extra }),
  );
}

describe("XVIII-07 блок «Образование» на листе", () => {
  it("на пустом листе показывает действие «Добавить» и пустые группы", () => {
    const c = person();
    c.mode = "campaign";
    const html = renderSheetEducation(c);
    expect(html).toContain("<h2>Образование</h2>");
    expect(html).toContain(">Добавить<");
    expect(html).toContain("Записей об образовании пока нет");
    expect(html).toContain("Профессии");
    expect(html).toContain("Умения");
    expect(html).toContain("Языки");
  });

  it("показывает перенесённую подготовку одной строкой и действие освоения", () => {
    const c = person();
    c.mode = "campaign";
    const e = makeStudy(c, "swim");
    e.completed = false;
    e.studiedDays = 10;
    c.education.push(e);
    const html = renderSheetEducation(c);
    expect(html).toContain("Плавание · изучается · пройдено 10 дней");
    expect(html).toContain("Отметить освоенным");
    expect(html).toContain("Изменить");
  });

  it("показывает профессию, состав умений, специализацию и языки", () => {
    const c = person();
    c.mode = "campaign";
    trained(c, "engineer", "Военная");
    addEducationRecord(c, "language", "Эльфийский");
    addEducationRecord(c, "literacy", "Эльфийский");
    addEducationRecord(c, "language", "Дварфийский");
    const html = renderSheetEducation(c);
    expect(html).toContain("Инженер · Военная");
    expect(html).toContain("Арифметика");
    expect(html).toContain("Эльфийский");
    expect(html).toContain("речь и письмо");
    expect(html).toContain("Дварфийский");
    expect(html).toContain("устно");
  });

  it("показывает явную ступень −1/0/+1 и свою запись", () => {
    const c = person();
    c.mode = "campaign";
    addEducationRecord(c, "weapon:dagger", "", 0);
    addEducationRecord(c, "weapon:mace", "", 1);
    addEducationRecord(c, "weapon:sword", "", -1);
    addCustomEducationRecord(c, "Ремонт лодок");
    const html = renderSheetEducation(c);
    expect(html).toContain("Владение: Кинжал · Подготовка 0");
    expect(html).toContain("Владение: Булава · Владение +1");
    expect(html).toContain(
      "Владение: Меч, одноручный / Меч, полуторный · Без подготовки",
    );
    expect(html).toContain("Ремонт лодок");
  });

  it("открывает сверхъестественное обучение по флагу из вкладки Магия", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.mind = 10;
    const closed = renderSheetEducation(c);
    expect(closed).not.toContain("Колдовской путь");
    const html = renderSheetEducation(c, { openMagic: true });
    expect(html).toContain("Сверхъестественное обучение");
    expect(html).toContain("Колдовской путь");
  });
});

it("EDU-04: посторонняя практика сохраняется в JSON, но не даёт владения", () => {
  const c = person();
  const entry = makeStudy(c, "soldier-spear");
  entry.completed = false;
  entry.studiedDays = 360;
  entry.weaponProgress = {
    spear: 240,
    dagger: 90,
    crossbow: 360,
    "throw-dagger": 180,
  };
  c.education.push(entry);
  finishCreation(c);
  const restored = parseCharacterJson(exportCharacter(c)).character;
  expect(restored.education[0].weaponProgress).toEqual(entry.weaponProgress);
  expect(campaignEducation(restored).weaponModifiers).toEqual({
    spear: 1,
    dagger: 0,
  });
  expect(educationResult(c).weaponModifiers).toEqual({ spear: 1, dagger: 0 });
  addEducationRecord(restored, "weapon:crossbow");
  completeStudy(restored, entry.id);
  expect(campaignEducation(restored).weaponModifiers.crossbow).toBe(1);
  restored.education = restored.education.filter((x) => x.id !== entry.id);
  expect(campaignEducation(restored).weaponModifiers).toEqual({ crossbow: 1 });
});

it.each([
  ["sailor", "Южный", { dagger: 1 }],
  ["soldier-crossbow", "", { dagger: 1, crossbow: 1 }],
  ["soldier-bow", "longbow", { dagger: 1, longbow: 0 }],
] as const)("EDU-04: оружие программы %s", (id, topic, expected) => {
  const c = person();
  const entry = makeStudy(c, id, topic);
  entry.completed = false;
  entry.studiedDays = id === "soldier-bow" ? 720 : 540;
  entry.weaponProgress = {
    dagger: 180,
    spear: 240,
    crossbow: 360,
    longbow: 540,
    shortbow: 540,
  };
  c.education.push(entry);
  expect(educationResult(c).weaponModifiers).toEqual(expected);
  finishCreation(c);
  expect(campaignEducation(c).weaponModifiers).toEqual(expected);
});

it("EDU-02: полный срок старого черновика и ручная ступень на листе", () => {
  const c = person();
  const entry = makeStudy(c, "weapon:dagger");
  entry.completed = false;
  c.education.push(entry);
  finishCreation(c);
  expect(campaignEducation(c).weaponModifiers.dagger).toBe(1);
  entry.stage = 0;
  entry.completed = false;
  expect(campaignEducation(c).weaponModifiers.dagger).toBe(0);
});

it("EDU-04: практика копейщика ограничена общими днями, ошибку можно исправить", () => {
  const c = person();
  const entry = makeStudy(c, "soldier-spear");
  entry.completed = false;
  entry.studiedDays = 180;
  c.education.push(entry);
  for (const result of [educationResult, campaignEducation]) {
    entry.weaponProgress = { dagger: 180, spear: 0 };
    expect(result(c).weaponModifiers).toEqual({ dagger: 1, spear: -1 });
    entry.weaponProgress = { dagger: 90, spear: 90 };
    expect(result(c).weaponModifiers).toEqual({ dagger: 0, spear: -1 });
    entry.weaponProgress = { dagger: 180, spear: 180 };
    const restored = parseCharacterJson(exportCharacter(c)).character;
    expect(result(restored).weaponModifiers).toEqual({});
    expect(result(restored).entries[0].practice.error).toContain("360");
    expect(restored.education[0].weaponProgress).toEqual(entry.weaponProgress);
    restored.education[0].weaponProgress.dagger = 0;
    expect(result(restored).weaponModifiers.spear).toBe(0);
  }
  c.education = [];
  trained(c, "weapon:dagger");
  c.education.push(entry);
  expect(educationResult(c).weaponModifiers).toEqual({ dagger: 1, spear: 0 });
  expect(campaignEducation(c).weaponModifiers).toEqual({ dagger: 1, spear: 0 });
});

it.each([
  [44, -1],
  [45, 0],
  [90, 1],
])("Егерь и кинжал, %i дней в обоих режимах", (days, stage) => {
  const c = person();
  trained(c, "ranger");
  const entry = makeStudy(c, "weapon:dagger");
  expect(entry.assignedDays).toBe(90);
  entry.studiedDays = days;
  entry.completed = days === 90;
  c.education.push(entry);
  finishCreation(c);
  const restored = parseCharacterJson(exportCharacter(c)).character;
  for (const mode of [false, true])
    expect(attackProfile(restored, makeItem("dagger"), mode).training).toBe(
      stage,
    );
});

it("старое метание сохраняет лучшую ступень без сложения дней", () => {
  const c = person();
  const entry = trained(c, "weapon:dagger");
  entry.completed = false;
  entry.studiedDays = 90;
  entry.courseId = "weapon:throw-dagger";
  const draft = parseCharacterJson(JSON.stringify(c)).character;
  expect(educationResult(draft).entries[0].complete).toBe(false);
  c.mode = "campaign";
  c.education.push({
    ...entry,
    id: "second",
    courseId: "weapon:dagger",
    studiedDays: 70,
  });
  const restored = parseCharacterJson(JSON.stringify(c)).character;
  expect(restored.education).toHaveLength(1);
  expect(restored.education[0].studiedDays).toBe(90);
  expect(campaignEducation(restored).weaponModifiers.dagger).toBe(0);
});

it.each([
  ["dagger", 65, -1],
  ["dagger", 90, 0],
  ["spear", 120, 0],
  ["handaxe", 90, 0],
] as const)(
  "черновик метания %s за %i из 180 дней сохраняет ступень",
  (weapon, days, stage) => {
    const c = person();
    if (weapon !== "handaxe") trained(c, "ranger");
    const entry = makeStudy(c, "weapon:dagger");
    entry.courseId = "weapon:throw-" + weapon;
    entry.completed = false;
    entry.studiedDays = days;
    entry.assignedDays = 180;
    c.education.push(entry);
    const draft = parseCharacterJson(JSON.stringify(c)).character;
    expect(educationResult(draft).entries.at(-1)?.complete).toBe(false);
    expect(educationResult(draft).weaponModifiers[weapon]).toBe(stage);
    finishCreation(draft);
    expect(campaignEducation(draft).weaponModifiers[weapon]).toBe(stage);
  },
);
