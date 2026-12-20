import { describe, it, expect } from "vitest";
import {
  campaignEducation,
  completeStudy,
  educationResult,
  makeStudy,
  planCourse,
} from "../src/engine/education";
import { changeTrait } from "../src/engine/character";
import { person, trained, magician } from "./helpers";
import { arts } from "../src/engine/magic";
import {
  educationAvailability,
  educationOffer,
  educationTopicLabel,
  includedTraining,
  studyTopic,
} from "../src/presentation/education";
import { catalogs, courseById } from "../src/data";
import { exportCharacter, parseCharacterJson } from "../src/storage";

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
  it("изменение Ума в кампании не пересчитывает пройденные и назначенные дни", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.mind = 10;
    const e = makeStudy(c, "language", "Эльфийский");
    e.completed = false;
    e.studiedDays = 90;
    c.education.push(e);
    const assigned = e.assignedDays;
    changeTrait(c, "mind", 2);
    expect(e.studiedDays).toBe(90);
    expect(e.assignedDays).toBe(assigned);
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
  it("Дрессировка: 12 месяцев по умолчанию; знакомый вид после животновода — 6", () => {
    const c = person();
    expect(makeStudy(c, "animal-training", "Волки").assignedDays).toBe(360);
    trained(c, "breeder");
    expect(makeStudy(c, "animal-training", "Собаки").assignedDays).toBe(360);
    const known = makeStudy(c, "animal-training", "Собаки");
    known.familiar = true;
    expect(planCourse(c, known, educationResult(c).known).days).toBe(180);
    const withProfession = educationOffer(
      c,
      courseById["animal-training"],
      "Собаки",
      false,
      { familiar: true },
    );
    expect(withProfession.plan.days).toBe(180);
    expect(withProfession.entry.assignedDays).toBe(180);
    expect(withProfession.entry.studiedDays).toBe(180);
    expect(withProfession.entry.familiar).toBe(true);
    expect(educationTopicLabel("animal-training")).toBe("Вид животного");
  });
  it("Дрессировка: знакомый вид без животновода остаётся 12 месяцев", () => {
    const c = person();
    const familiar = educationOffer(
      c,
      courseById["animal-training"],
      "Волки",
      false,
      { familiar: true },
    );
    expect(familiar.plan.days).toBe(360);
    expect(familiar.time).toBe(360);
    expect(familiar.entry.familiar).toBe(true);
  });
  it("сокращение действует только когда животновод уже освоен до дрессировки", () => {
    const c = person();
    const early = makeStudy(c, "animal-training", "Собаки");
    early.familiar = true;
    c.education.push(early);
    trained(c, "breeder");
    expect(educationResult(c).entries[0]?.plan.days).toBe(360);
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
    expect(makeStudy(c, "engineer", "Морская военная").assignedDays).toBe(1350);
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

describe("Отметка освоения и правила магических курсов", () => {
  it("осваивает запись по решению стола без счётчика, анкеты и смены сроков", () => {
    const c = person();
    c.mode = "campaign";
    const e = makeStudy(c, "literacy", "Общий");
    e.completed = false;
    e.studiedDays = 10;
    e.initialDays = 10;
    c.education.push(e);
    const assigned = e.assignedDays;
    completeStudy(c, e.id);
    expect(e.completed).toBe(true);
    expect(e.studiedDays).toBe(10);
    expect(e.assignedDays).toBe(assigned);
    expect(e.initialDays).toBe(10);
    expect(e.requirementsConfirmed).toBe(false);
  });
  it("сохраняет отдельное правило Ума для колдовства и формул", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.mind = 9;
    const sorcery = makeStudy(c, "sorcery");
    const formulaEntry = makeStudy(c, "formula:" + catalogs.spells[0].id);
    c.education.push(sorcery, formulaEntry);
    expect(() => completeStudy(c, sorcery.id)).toThrow(
      "Магическое обучение при Уме ниже 10 прерывается.",
    );
    expect(() => completeStudy(c, formulaEntry.id)).toThrow(
      "Магическое обучение при Уме ниже 10 прерывается.",
    );
    changeTrait(c, "mind", 1);
    completeStudy(c, sorcery.id);
    expect(sorcery.completed).toBe(true);
  });
  it("лёгкий расчёт листа не пересчитывает сроки и выдаёт освоенные умения", () => {
    const c = person();
    c.mode = "campaign";
    trained(c, "ranger");
    const result = campaignEducation(c);
    expect(result.known.has("ranger")).toBe(true);
    expect(result.known.has("forest")).toBe(true);
    expect(result.weaponModifiers.handaxe).toBe(1);
    expect(result.entries[0]?.complete).toBe(true);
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

describe("Параметры предложения курса в генераторе", () => {
  it("educationOffer применяет знакомство и пересчитывает сроки, включая половину", () => {
    const c = person();
    trained(c, "breeder");
    const offer = educationOffer(
      c,
      courseById["animal-training"],
      "Собаки",
      true,
      { familiar: true },
    );
    expect(offer.plan.days).toBe(180);
    expect(offer.entry.assignedDays).toBe(180);
    expect(offer.entry.completed).toBe(false);
    expect(offer.entry.studiedDays).toBe(90);
    expect(offer.time).toBe(90);
    expect(
      educationAvailability(c, courseById["animal-training"], false, {
        familiar: true,
      }).offers[0]?.offer.time,
    ).toBe(180);
  });
  it("educationOffer не выставляет фиктивное подтверждение требований", () => {
    const c = person();
    c.mode = "campaign";
    const offer = educationOffer(c, courseById.smith);
    expect(offer.entry.requirementsConfirmed).toBe(false);
    expect(offer.available).toBe(true);
  });
  it("согласованный срок в генераторе: без причины — «указан при выборе курса»", () => {
    const c = person();
    const offer = educationOffer(c, courseById.literacy, "Общий", false, {
      agreedDays: 45,
    });
    expect(offer.time).toBe(45);
    expect(offer.entry.assignedDays).toBe(45);
    expect(offer.entry.studiedDays).toBe(45);
    expect(offer.plan.reason).toBe("Срок указан при выборе курса");
    const entry = makeStudy(c, "literacy", "Общий");
    entry.agreedDays = 30;
    c.education.push(entry);
    expect(educationResult(c).issues.map((x) => x.code)).not.toContain(
      "agreed_duration_reason_required",
    );
    expect(educationResult(c).entries[0]?.plan.days).toBe(30);
    expect(educationResult(c).entries[0]?.plan.reason).toBe(
      "Срок указан при выборе курса",
    );
    entry.reason = "Решение Рефери";
    expect(educationResult(c).entries[0]?.plan.reason).toBe(
      "Срок согласован: Решение Рефери",
    );
  });
  it("согласованный срок интеллектуального курса — итоговый и не умножается на поправку Ума", () => {
    const c = person();
    c.traits.base.mind = 10;
    const fixed = educationOffer(c, courseById.literacy, "Общий", false, {
      agreedDays: 113,
    });
    expect(fixed.time).toBe(113);
    expect(fixed.plan.days).toBe(113);
    expect(fixed.plan.fullDays).toBe(113);
    const custom = educationOffer(c, courseById.literacy, "Общий", false, {
      agreedDays: 100,
    });
    expect(custom.time).toBe(100);
    const ordinary = educationOffer(c, courseById.literacy, "Общий");
    expect(ordinary.time).toBe(113);
    c.traits.base.mind = 12;
    expect(educationOffer(c, courseById.literacy, "Общий").time).toBe(75);
    const withCredit = makeStudy(c, "literacy", "Общий");
    withCredit.agreedDays = 100;
    withCredit.creditDays = 20;
    const plan = planCourse(c, withCredit, educationResult(c).known);
    expect(plan.days).toBe(80);
    expect(plan.fullDays).toBe(100);
  });
  it("старый JSON без familiar читается как незнакомый вид", () => {
    const c = person();
    const entry = trained(c, "animal-training", "Собаки");
    const raw = JSON.parse(exportCharacter(c)) as {
      character: { education: Record<string, unknown>[] };
    };
    delete raw.character.education[0]!.familiar;
    const imported = parseCharacterJson(JSON.stringify(raw)).character;
    expect(imported.education[0]?.familiar).toBe(false);
    expect(imported.education[0]?.id).toBe(entry.id);
  });
});
