import { describe, it, expect } from "vitest";
import {
  educationResult,
  makeStudy,
  planCourse,
  addStudyBreak,
  completeStudy,
  recalculateRemainingCourse,
} from "../src/engine/education";
import { person, trained, magician } from "./helpers";
import { arts } from "../src/engine/magic";
import {
  educationOffer,
  educationTopicLabel,
  includedTraining,
  studyTopic,
} from "../src/presentation/education";
import { courseById } from "../src/data";

describe("Три примера начального образования из книги", () => {
  it("Егерь: 46 месяцев 12 дней, остаток 1 месяц 18 дней", () => {
    const c = person();
    for (const id of ["ranger", "literacy", "arithmetic", "riding", "swim"])
      trained(c, id);
    const e = educationResult(c);
    expect(e.spent).toBe(1392);
    expect(e.remaining).toBe(48);
  });
  it("Ветеран: 78 месяцев из 96, остаток 18", () => {
    const c = person();
    c.age = 52;
    c.generation.origin = "common";
    for (const id of [
      "soldier-spear",
      "cavalry",
      "wrestling",
      "unarmed",
      "arithmetic",
    ])
      trained(c, id);
    const e = educationResult(c);
    expect(e.spent).toBe(2340);
    expect(e.remaining).toBe(540);
  });
  it("Альрик: 74 месяца 8 дней, остаток 9 месяцев 22 дня", () => {
    const c = magician();
    c.age = 25;
    c.generation.origin = "wealthy";
    trained(c, "language", "Эльфийский");
    trained(c, "literacy", "Эльфийский");
    trained(c, "lore", "История");
    trained(c, "weapon:sword");
    const e = educationResult(c);
    expect(e.spent).toBe(2228);
    expect(e.remaining).toBe(292);
  });
});
describe("Программы, зачёт, родственное обучение", () => {
  it("36-месячное ученичество несократимо", () => {
    const c = person();
    c.traits.base.mind = 12;
    trained(c, "literacy");
    trained(c, "arithmetic");
    const entry = makeStudy(c, "sorcery");
    entry.creditDays = 500;
    entry.agreedDays = 30;
    entry.reason = "Тест";
    expect(planCourse(c, entry, educationResult(c).known).days).toBe(1080);
  });
  it("не взимает оплату за знания, включённые в профессию", () => {
    const c = magician();
    const arithmetic = makeStudy(c, "arithmetic");
    expect(planCourse(c, arithmetic, educationResult(c).known).days).toBe(0);
    expect(educationResult(c).weaponModifiers.handaxe).toBeUndefined();
  });
  it("не даёт дважды один и тот же оружейный бонус", () => {
    const c = person();
    trained(c, "ranger");
    trained(c, "weapon:handaxe");
    trained(c, "weapon:handaxe");
    expect(educationResult(c).weaponModifiers.handaxe).toBe(1);
    expect(educationResult(c).spent).toBe(1080);
  });
  it.each([
    ["shortbow", 540, 270],
    ["spear", 120, 60],
    ["dagger", 90, 45],
  ])("сокращённый полный курс Егеря: %s", (id, days, half) => {
    const c = person();
    trained(c, "ranger");
    const e = makeStudy(c, "weapon:" + id);
    e.requirementsConfirmed = true;
    e.completed = false;
    e.studiedDays = Number(half) - 1;
    c.education.push(e);
    expect(e.assignedDays).toBe(Number(days));
    expect(educationResult(c).weaponModifiers[id]).toBe(-1);
    e.studiedDays = Number(half);
    expect(educationResult(c).weaponModifiers[id]).toBe(0);
    e.completed = true;
    expect(educationResult(c).weaponModifiers[id]).toBe(1);
  });
  it.each([
    ["sword", "greatsword"],
    ["battleaxe", "greataxe"],
    ["spear", "pike"],
  ])("пакет %s → %s: остаётся 6 месяцев", (base, next) => {
    const c = person();
    trained(c, "weapon:" + base);
    expect(makeStudy(c, "weapon:" + next).assignedDays).toBe(180);
  });
  it("любой следующий вид лука стоит 6 месяцев и не заменяет прежний", () => {
    const c = person();
    trained(c, "weapon:shortbow");
    expect(makeStudy(c, "weapon:longbow").assignedDays).toBe(180);
    trained(c, "weapon:longbow");
    expect(educationResult(c).weaponModifiers.shortbow).toBe(1);
  });
  it("не считает ремесленное владение инструментом боевой подготовкой", () => {
    const c = person();
    trained(c, "smith");
    expect(educationResult(c).weaponModifiers.handaxe).toBeUndefined();
    expect(makeStudy(c, "armorer").assignedDays).toBe(900);
  });
  it("засчитывает явно выделенные части профессий", () => {
    const c = person();
    trained(c, "weapon:handaxe");
    expect(makeStudy(c, "ranger").assignedDays).toBe(720);
    trained(c, "riding");
    expect(makeStudy(c, "cavalry").assignedDays).toBe(678);
  });
  it("не получает оружие на половине всей незавершённой профессии", () => {
    const c = person();
    const e = makeStudy(c, "ranger");
    e.completed = false;
    e.studiedDays = 540;
    e.requirementsConfirmed = true;
    c.education.push(e);
    expect(educationResult(c).weaponModifiers.handaxe).toBeUndefined();
    e.weaponProgress.handaxe = 180;
    expect(educationResult(c).weaponModifiers.handaxe).toBe(0);
  });
  it("различает зачтённую половину и сокращённый новый курс", () => {
    const c = person();
    const e = makeStudy(c, "weapon:shortbow");
    e.completed = false;
    e.creditDays = 540;
    e.studiedDays = 0;
    e.requirementsConfirmed = true;
    c.education.push(e);
    expect(educationResult(c).weaponModifiers.shortbow).toBe(0);
  });
  it("проверяет неизвестный устный язык перед грамотностью", () => {
    const c = person();
    trained(c, "literacy", "Драконий");
    expect(educationResult(c).errors.join(" ")).toContain("устный язык");
  });
  it("пересчитывает оставшийся интеллектуальный курс, сохраняя долю", () => {
    const c = person();
    c.mode = "campaign";
    const e = makeStudy(c, "language", "Эльфийский");
    e.studiedDays = 90;
    c.education.push(e);
    recalculateRemainingCourse(c, e.id, 10, 7);
    expect(e.assignedDays).toBe(135);
    expect(e.studiedDays).toBe(67.5);
  });
});
describe("Программы и специализации 3.3.22", () => {
  it.each([
    ["craft:каменщик", 1080],
    ["craft:кораблестроитель", 1080],
    ["craft:контрабандист", 120],
    ["craft:слежка", 90],
  ])("новая программа %s — %s дней", (id, days) => {
    const c = person();
    expect(makeStudy(c, id).assignedDays).toBe(days);
  });
  it("Плотник и Кораблестроитель сокращают друг друга до 27 месяцев", () => {
    for (const [known, next] of [
      ["craft:плотник", "craft:кораблестроитель"],
      ["craft:кораблестроитель", "craft:плотник"],
    ]) {
      const c = person();
      expect(makeStudy(c, next).assignedDays).toBe(1080);
      trained(c, known);
      expect(makeStudy(c, next).assignedDays).toBe(810);
    }
  });
  it("Дрессировка остаётся отдельным курсом 12 месяцев; Животновод сокращает до 6", () => {
    const c = person();
    expect(makeStudy(c, "animal-training", "Волки").assignedDays).toBe(360);
    trained(c, "breeder");
    expect(makeStudy(c, "animal-training", "Собаки").assignedDays).toBe(180);
    expect(educationTopicLabel("animal-training")).toBe("Вид животного");
  });
  it("Инженер: четыре специализации, другая область — 45 месяцев", () => {
    const topics = [
      "Гражданская",
      "Военная",
      "Морская гражданская",
      "Морская военная",
    ];
    for (const topic of topics) {
      const c = person();
      const entry = makeStudy(c, "engineer", topic);
      entry.requirementsConfirmed = true;
      c.education.push(entry);
      expect(entry.assignedDays).toBe(1800);
      expect(educationResult(c).issues.map((x) => x.code)).not.toContain(
        "engineer_topic_invalid",
      );
    }
    const c = person();
    trained(c, "engineer", topics[2]!);
    expect(makeStudy(c, "engineer", "Морская военная").assignedDays).toBe(
      1350,
    );
    const bad = makeStudy(c, "engineer", "Флотская");
    bad.requirementsConfirmed = true;
    c.education.push(bad);
    expect(educationResult(c).issues.map((x) => x.code)).toContain(
      "engineer_topic_invalid",
    );
  });
  it("новые ремёсла дают описание, но не числовые бонусы движка", () => {
    const c = person();
    trained(c, "craft:контрабандист");
    trained(c, "craft:слежка");
    const result = educationResult(c);
    expect(result.known.has("craft:контрабандист")).toBe(true);
    expect(result.known.has("craft:слежка")).toBe(true);
    expect(result.weaponModifiers).toEqual({});
    expect(includedTraining(c)).toContain("Контрабандист");
    expect(includedTraining(c)).toContain("Слежка");
  });
});

describe("Перерывы и завершение", () => {
  it("14 дней допустимы, 15 теряют половину только один раз", () => {
    const c = person();
    c.mode = "campaign";
    const e = makeStudy(c, "literacy", "Общий");
    e.studiedDays = 100;
    c.education.push(e);
    addStudyBreak(c, e.id, 0, 14);
    expect(e.studiedDays).toBe(100);
    addStudyBreak(c, e.id, 30, 15);
    expect(e.studiedDays).toBe(50);
    expect(e.breaks.at(-1)?.loss).toBe(50);
  });
  it("превышение 60 дней за 365 суток вызывает потерю", () => {
    const c = person();
    c.mode = "campaign";
    const e = makeStudy(c, "literacy");
    e.studiedDays = 100;
    c.education.push(e);
    for (let i = 0; i < 5; i++) addStudyBreak(c, e.id, i * 20, 12);
    expect(e.studiedDays).toBe(100);
    addStudyBreak(c, e.id, 120, 1);
    expect(e.studiedDays).toBe(50);
  });
  it("не теряет законченную подготовку", () => {
    const c = person();
    const e = trained(c, "literacy");
    expect(() => addStudyBreak(c, e.id, 0, 15)).toThrow();
  });
  it("перерыв последнего года колдовства повторяет только этот год", () => {
    const c = person();
    c.mode = "campaign";
    const e = makeStudy(c, "sorcery");
    e.studiedDays = 900;
    c.education.push(e);
    addStudyBreak(c, e.id, 0, 1);
    expect(e.studiedDays).toBe(720);
  });
  it("не завершает курс до времени или без условий", () => {
    const c = person();
    c.mode = "campaign";
    const e = makeStudy(c, "literacy");
    c.education.push(e);
    expect(() => completeStudy(c, e.id)).toThrow();
    e.studiedDays = e.assignedDays;
    expect(() => completeStudy(c, e.id)).toThrow();
    e.requirementsConfirmed = true;
    completeStudy(c, e.id);
    expect(e.completed).toBe(true);
  });
});

describe("Постоянный Ум и купец", () => {
  it("временный Ум не сокращает язык, постоянный сокращает", () => {
    const c = person();
    c.traits.base.mind = 10;
    expect(makeStudy(c, "language", "Эльфийский").assignedDays).toBe(135);
    c.traits.temporary.mind = 2;
    expect(makeStudy(c, "language", "Дварфийский").assignedDays).toBe(135);
    c.traits.temporary.mind = 0;
    c.traits.permanent.mind = 2;
    expect(makeStudy(c, "language", "Дварфийский").assignedDays).toBe(90);
  });

  it("временный Ум не поднимает первоначальный предел искусства", () => {
    const c = magician(10);
    c.traits.temporary.mind = 2;
    expect(educationResult(c).known.has("sorcery")).toBe(true);
    // arts() derives the creation-time limit from permanent Mind.
    expect(arts(c)[0].initialLimit).toBe(3);
  });

  it("купец включает грамотность на выбранном известном языке", () => {
    const c = person();
    trained(c, "language", "Эльфийский");
    trained(c, "merchant", "Эльфийский");
    const known = educationResult(c).known;
    expect(known.has("literacy:эльфийский")).toBe(true);
    expect(known.has("literacy:общий")).toBe(false);
  });
});

describe("Названия полей специализации программ", () => {
  it.each([
    ["literacy", "Язык грамотности"],
    ["merchant", "Язык грамотности"],
    ["sorcery", "Язык грамотности"],
    ["engineer", "Инженерная область"],
    ["soldier-bow", "Вид лука"],
    ["language", "Изучаемый язык"],
    ["riding", "Вид животного"],
    ["lore", "Область знаний"],
    ["sailor", "Язык морского общения"],
    ["ranger", "Область подготовки"],
  ])("%s → %s", (id, label) => {
    expect(educationTopicLabel(id)).toBe(label);
  });
  it("Купец не показывает поле «Вид лука», а его язык хранится как грамотность", () => {
    const c = person();
    const entry = makeStudy(c, "merchant", "Общий");
    entry.completed = true;
    entry.requirementsConfirmed = true;
    entry.studiedDays = entry.assignedDays;
    c.education.push(entry);
    expect(educationResult(c).known.has("literacy:общий")).toBe(true);
    expect(studyTopic(entry)).toBe("Общий");
  });
  it("Инженерная область показывается авторским названием без добавки", () => {
    const c = person();
    expect(studyTopic(makeStudy(c, "engineer", "Военная"))).toBe("Военная");
  });
});

describe("Валидация тем открытых курсов и грантов", () => {
  it.each([
    ["animal-training", "animal-training:"],
    ["veterinary", ""],
    ["ship-role", ""],
    ["craft:музыкант", "music"],
    ["sailor", "weapon:dagger"],
  ])("пустая тема %s — ошибка и отсутствие грантов", (id, grant) => {
    const c = person();
    trained(c, id, "");
    const result = educationResult(c);
    expect(result.issues.map((x) => x.code)).toContain("topic_required");
    const entry = result.entries.at(-1)!;
    expect(entry.grants).toEqual([]);
    if (grant) expect(result.known.has(grant)).toBe(false);
  });
  it("невалидная тема Инженера не даёт скидку следующей специализации", () => {
    const clean = person();
    const bad = person();
    trained(bad, "engineer", "Флотская");
    expect(educationResult(bad).issues.map((x) => x.code)).toContain(
      "engineer_topic_invalid",
    );
    expect(educationResult(bad).known.has("engineer:флотская")).toBe(false);
    expect(makeStudy(bad, "engineer", "Военная").assignedDays).toBe(
      makeStudy(clean, "engineer", "Военная").assignedDays,
    );
  });
  it("educationOffer не сообщает «Доступно» при обязательной теме", () => {
    const c = person();
    const offer = educationOffer(c, courseById["animal-training"], "");
    expect(offer.available).toBe(false);
    expect(offer.topicRequired).toBe(true);
    expect(offer.reason).not.toBe("Доступно");
    expect(offer.reason).toContain("Укажите");
  });
});
