import { describe, expect, it } from "vitest";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { courseById } from "../src/data";
import {
  ageLossAllocationValid,
  ageLossRequired,
  ageLockedHint,
  creationAgeLocked,
  creationEducationReady,
  doubleAge,
  educationReadinessHint,
  fmtDays,
  inheritanceAgeMismatch,
  inheritanceAgeMismatchMessage,
  restoreInheritanceAge,
  rollAge,
  rollCapital,
  rollOrigin,
  rollTraits,
  setCreationAge,
} from "../src/engine/core";
import {
  changeStrengthTraining,
  creationIssues,
  creationStageErrors,
  creationStageIssues,
  finishCreation,
  setStrengthTraining,
} from "../src/engine/character";
import { educationResult, makeStudy } from "../src/engine/education";
import { makeItem } from "../src/engine/equipment";
import { rollInheritance } from "../src/engine/inheritance";
import {
  educationCategories,
  educationAvailability,
  educationOffer,
  matchesCourseCategory,
} from "../src/presentation/education";
import { OriginStep, TraitStep } from "../src/ui/Generation";
import { Inheritance } from "../src/ui/Inheritance";
import { Identity, OriginScreen } from "../src/ui/Identity";
import { StrengthTraining } from "../src/ui/StrengthTraining";
import {
  CreationEducation,
  CourseCatalogRow,
  filterCatalog,
} from "../src/ui/CreationEducation";
import { createCharacter, type Character } from "../src/model/character";
import type { ScreenProps } from "../src/ui/shared";

const baseProps: Omit<ScreenProps, "c"> = {
  change: () => {},
  notice: () => {},
};
const render = (component: ComponentType<ScreenProps>, c: Character) =>
  renderToStaticMarkup(createElement(component, { c, ...baseProps }));

function dice(...faces: number[]) {
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    random: () => ((faces[calls++] ?? 4) - 0.5) / 6,
  };
}

/** Creation draft with all traits 4+4=8, common origin and age 26. */
function creationDraft() {
  const c = createCharacter();
  c.identity.name = "Искатель";
  const rng = dice();
  rollTraits(c, rng.random);
  rollOrigin(c, rng.random);
  return c;
}

/** Doubled 26→52 draft with the two required losses allocated. */
function doubledDraft() {
  const c = creationDraft();
  doubleAge(c);
  c.traits.ageLoss.strength = 1;
  c.traits.ageLoss.dexterity = 1;
  return c;
}

function renderEducation(c: Character) {
  const target = globalThis as unknown as { matchMedia?: typeof matchMedia };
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
    return render(CreationEducation, c);
  } finally {
    if (previous === undefined) Reflect.deleteProperty(target, "matchMedia");
    else target.matchMedia = previous;
  }
}

const codes = (c: Character) =>
  creationStageIssues(c, "origin").map((issue) => issue.code);

describe("R01 · возраст, фиксация после наследства и правка Рефери", () => {
  it("ручная правка шага 2 меняет baseAge и текущий возраст, подпись зависит от удвоения", () => {
    const c = createCharacter();
    c.identity.name = "Искатель";
    c.generation.manual = true;
    c.age = 20;
    c.generation.baseAge = 20;

    const plain = render(OriginStep, c);
    expect(plain).toContain("<span>Возраст, лет</span>");
    expect(plain).not.toContain("Возраст до удвоения, лет");

    setCreationAge(c, 30);
    expect(c.generation.baseAge).toBe(30);
    expect(c.age).toBe(30);
    expect(render(OriginStep, c)).toContain("30 лет");

    c.generation.doubled = true;
    setCreationAge(c, 26);
    expect(c.generation.baseAge).toBe(26);
    expect(c.age).toBe(52);
    const doubled = render(OriginStep, c);
    expect(doubled).toContain("<span>Возраст до удвоения, лет</span>");
    expect(doubled).not.toContain("<span>Возраст, лет</span>");
  });

  it("подпись удвоения согласует «потеря 1 пункта»", () => {
    const c = creationDraft();
    c.age = 23;
    c.generation.baseAge = 23;
    const html = render(OriginStep, c);
    expect(html).toContain("потеря 1 пункта · проверка наследства");
  });

  it("после проверки наследства возраст зафиксирован в генераторе, а в Кампании остаётся редактируемым", () => {
    const c = doubledDraft();
    rollCapital(c, () => 0.5);
    rollInheritance(c, dice(1, 1).random);
    c.generation.manual = true;
    const before = structuredClone(c);

    expect(creationAgeLocked(c)).toBe(true);
    expect(inheritanceAgeMismatch(c)).toBe(false);
    expect(() => setCreationAge(c, 29)).toThrow(ageLockedHint);
    expect(c).toEqual(before);

    const html = render(OriginStep, c);
    expect(html).toContain(ageLockedHint);
    const ageInput = html.match(
      /<span>Возраст до удвоения, лет<\/span><input[^>]*>/,
    );
    expect(ageInput?.[0]).toContain("disabled");
    expect(html).not.toContain("Вернуть возраст проверки");

    const campaign = structuredClone(c);
    campaign.mode = "campaign";
    const campaignHtml = render(OriginScreen, campaign);
    const campaignInput = campaignHtml.match(
      /<span>Возраст, лет<\/span><input[^>]*>/,
    );
    expect(campaignInput?.[0]).toBeDefined();
    expect(campaignInput?.[0]).not.toContain("disabled");
  });

  it("старый черновик с расхождением показывает оба возраста и возвращает возраст проверки без потери имущества", () => {
    const c = doubledDraft();
    rollCapital(c, () => 0.5);
    rollInheritance(c, dice(1, 1).random);
    c.items.push(makeItem("dagger"));
    const legacy = structuredClone(c);
    // Old draft: age edited after the check, as if manual input had been used.
    legacy.age = 58;
    legacy.generation.baseAge = 29;
    legacy.generation.manual = false;
    const wording = inheritanceAgeMismatchMessage(legacy);
    expect(wording).toBe(
      "Возраст при проверке наследства: 52; текущий возраст: 58.",
    );
    expect(inheritanceAgeMismatch(legacy)).toBe(true);
    expect(creationIssues(legacy)).toContainEqual(
      expect.objectContaining({
        code: "inheritance_age_mismatch",
        stage: "origin",
        message: wording,
      }),
    );
    expect(codes(legacy)).toContain("inheritance_age_mismatch");
    expect(creationStageErrors(legacy, "review")).toContain(wording);
    expect(() => finishCreation(legacy)).toThrow(wording);

    const html = render(OriginStep, legacy);
    expect(html).toContain(wording);
    expect(html).toContain("Вернуть возраст проверки");

    const items = structuredClone(legacy.items);
    const money = structuredClone(legacy.money);
    const inheritance = structuredClone(legacy.generation.inheritance);
    restoreInheritanceAge(legacy);
    expect(legacy.age).toBe(52);
    expect(legacy.generation.baseAge).toBe(26);
    expect(legacy.items).toEqual(items);
    expect(legacy.money).toEqual(money);
    expect(legacy.generation.inheritance).toEqual(inheritance);
    expect(inheritanceAgeMismatch(legacy)).toBe(false);
    expect(codes(legacy)).not.toContain("inheritance_age_mismatch");
    expect(creationIssues(legacy).map((x) => x.code)).not.toContain(
      "inheritance_age_mismatch",
    );
    expect(() => finishCreation(legacy)).not.toThrow();
    expect(legacy.mode).toBe("campaign");
  });

  it("история Кампании отделяет сумму костей от правки Рефери и сохраняет заметку об удвоении", () => {
    const c = creationDraft();
    c.mode = "campaign";
    c.age = 26;
    const plain = render(OriginScreen, c);
    expect(plain).toContain("Возраст: 4 + 4 + 18 = 26; без удвоения.");
    expect(plain).not.toContain("правка Рефери");

    c.generation.baseAge = 29;
    c.age = 29;
    const edited = render(OriginScreen, c);
    expect(edited).toContain("Возраст: 4 + 4 + 18 = 26;");
    expect(edited).toContain("правка Рефери: 29");
    expect(edited).not.toContain("= 29");
    expect(edited).toContain("; правка Рефери: 29; без удвоения.");

    c.generation.doubled = true;
    const doubled = render(OriginScreen, c);
    expect(doubled).toContain(
      "Возраст: 4 + 4 + 18 = 26; правка Рефери: 29; возраст удвоен.",
    );
    const ageInput = doubled.match(/<span>Возраст, лет<\/span><input[^>]*>/);
    expect(ageInput?.[0]).toBeDefined();
    expect(ageInput?.[0]).not.toContain("disabled");
  });
});

describe("R02 · отменённое происхождение не оплачивает образование", () => {
  it("готовность бюджета требует ручного режима или определённых возраста и происхождения", () => {
    const c = createCharacter();
    c.identity.name = "Искатель";
    expect(creationEducationReady(c)).toBe(false);

    c.generation.origin = "noble";
    c.generation.originChosen = true;
    expect(creationEducationReady(c)).toBe(false);

    // Returning to «Бросить 2к6» clears the flag but keeps the chosen origin.
    c.generation.originChosen = false;
    expect(c.generation.origin).toBe("noble");
    expect(creationEducationReady(c)).toBe(false);

    rollAge(c, dice(4, 4).random);
    expect(creationEducationReady(c)).toBe(false);

    const rolled = creationDraft();
    expect(creationEducationReady(rolled)).toBe(true);

    const chosen = createCharacter();
    chosen.identity.name = "Искатель";
    chosen.generation.origin = "noble";
    chosen.generation.originChosen = true;
    rollAge(chosen, dice(4, 4).random);
    expect(creationEducationReady(chosen)).toBe(true);

    const manual = createCharacter();
    manual.generation.manual = true;
    expect(creationEducationReady(manual)).toBe(true);

    const campaign = createCharacter();
    campaign.mode = "campaign";
    expect(creationEducationReady(campaign)).toBe(true);
  });

  it("недоступный бюджет не предлагает курсы и не показывает остаток, но сохраняет выбранные курсы", () => {
    const c = createCharacter();
    c.identity.name = "Искатель";
    c.generation.manual = true;
    const stored = makeStudy(c, "arithmetic");
    stored.requirementsConfirmed = true;
    c.education.push(stored);
    c.generation.manual = false;
    c.generation.origin = "noble";
    c.generation.originChosen = false;
    expect(creationEducationReady(c)).toBe(false);

    const offer = educationOffer(c, courseById["smith"]);
    expect(offer.available).toBe(false);
    expect(offer.configurable).toBe(false);
    expect(offer.reason).toBe(
      "Сначала определите происхождение и возраст.",
    );

    const strengthOffer = educationOffer(c, courseById["ranger"]);
    expect(strengthOffer.available).toBe(false);
    expect(strengthOffer.reason).toBe(
      "Сначала определите происхождение и возраст.",
    );
    expect(strengthOffer.reason).not.toBe(educationReadinessHint);

    expect(c.education).toHaveLength(1);
    expect(educationResult(c).entries).toHaveLength(1);

    const html = renderEducation(c);
    expect(html).toContain(educationReadinessHint);
    expect(html.match(new RegExp(educationReadinessHint, "g"))).toHaveLength(1);
    expect(html).not.toContain("Осталось");
    expect(html).not.toContain("Всего");
    expect(html).not.toContain("Использовано");
    expect(html).not.toContain("Останется начального образования");
    expect(html).toContain("Арифметика");
    expect(html).not.toContain("Бюджет начального образования превышен.");

    expect(() => setStrengthTraining(c, 1)).toThrow(educationReadinessHint);
    // Decreasing or cancelling stored training stays available while not ready.
    c.generation.strengthTraining = { levels: 2, days: 180 };
    changeStrengthTraining(c, -1);
    expect(c.generation.strengthTraining).toEqual({ levels: 1, days: 180 });
    changeStrengthTraining(c, -1);
    expect(c.generation.strengthTraining).toBeUndefined();
    expect(() => changeStrengthTraining(c, 1)).toThrow(educationReadinessHint);
    const training = render(StrengthTraining, c);
    const plusButton = training.match(
      /<button[^>]*aria-label="Повысить Силу за счёт образования"[^>]*>/,
    )?.[0];
    expect(plusButton).toContain("disabled");

    // The stored course can still be removed without being deleted automatically.
    c.generation.manual = true;
    const readyOffer = educationOffer(c, courseById["arithmetic"]);
    expect(readyOffer.reason).toBe("Уже выбрано");
    const newOffer = educationOffer(c, courseById["smith"]);
    expect(newOffer.available).toBe(true);
    const readyHtml = renderEducation(c);
    expect(readyHtml).toContain("Осталось <b>");
    expect(readyHtml).not.toContain(educationReadinessHint);
  });

  it("выбор происхождения и бросок только возраста открывают бюджет, явный ручной режим тоже", () => {
    const chosen = createCharacter();
    chosen.identity.name = "Искатель";
    chosen.generation.origin = "noble";
    chosen.generation.originChosen = true;
    rollAge(chosen, dice(4, 4).random);
    expect(creationEducationReady(chosen)).toBe(true);
    expect(educationOffer(chosen, courseById["arithmetic"]).available).toBe(
      true,
    );

    const manual = createCharacter();
    manual.identity.name = "Искатель";
    manual.generation.manual = true;
    expect(creationEducationReady(manual)).toBe(true);
    expect(educationOffer(manual, courseById["arithmetic"]).available).toBe(
      true,
    );
  });
});

describe("R03 · проверка наследства при недопустимых потерях", () => {
  it("единое условие распределения потерь учитывает сумму, неотрицательность и минимум 2", () => {
    const c = doubledDraft();
    expect(ageLossRequired(c)).toBe(2);
    expect(ageLossAllocationValid(c)).toBe(true);

    const tooLow = structuredClone(c);
    tooLow.traits.base.strength = 2;
    tooLow.traits.ageLoss.strength = 2;
    tooLow.traits.ageLoss.dexterity = 0;
    expect(ageLossRequired(tooLow)).toBe(2);
    expect(ageLossAllocationValid(tooLow)).toBe(false);

    const negative = structuredClone(c);
    negative.traits.ageLoss.strength = -1;
    negative.traits.ageLoss.dexterity = 3;
    expect(ageLossAllocationValid(negative)).toBe(false);

    const unallocated = structuredClone(c);
    unallocated.traits.ageLoss.dexterity = 0;
    expect(ageLossAllocationValid(unallocated)).toBe(false);

    const senior = createCharacter();
    senior.identity.name = "Искатель";
    rollTraits(senior, () => 0.5);
    senior.traits.base.strength = 2;
    senior.traits.base.dexterity = 2;
    senior.traits.base.health = 3;
    senior.generation.originRoll = [4, 4];
    senior.generation.origin = "common";
    senior.generation.ageRoll = [6, 6];
    senior.generation.baseAge = 30;
    senior.age = 30;
    doubleAge(senior);
    expect(senior.age).toBe(60);
    expect(ageLossRequired(senior)).toBe(1);

    senior.traits.ageLoss.health = 1;
    expect(ageLossAllocationValid(senior)).toBe(true);
    const seniorValid = render(OriginStep, senior);
    expect(seniorValid).toContain("Проверить наследство");

    senior.traits.ageLoss.health = 0;
    senior.traits.ageLoss.strength = 1;
    expect(ageLossAllocationValid(senior)).toBe(false);
    const seniorInvalid = render(OriginStep, senior);
    expect(seniorInvalid).not.toContain("Проверить наследство");
    expect(seniorInvalid).toContain(
      "Наследство проверяется после распределения потерь.",
    );
  });

  it("недопустимые потери скрывают проверку и не расходуют бросок, а допустимые расходуют его ровно один раз", () => {
    const c = doubledDraft();
    // Scenario R03: Strength base was lowered to 2 in manual mode, both losses stay on Strength.
    c.generation.manual = false;
    c.traits.base.strength = 2;
    c.traits.ageLoss.strength = 2;
    c.traits.ageLoss.dexterity = 0;
    expect(codes(c)).toContain("age_loss_invalid");

    const invalidHtml = render(OriginStep, c);
    expect(invalidHtml).not.toContain("Проверить наследство");
    expect(invalidHtml).toContain(
      "Наследство проверяется после распределения потерь.",
    );
    expect(render(Inheritance, c)).toBe("");

    const before = structuredClone(c);
    const rng = dice(1, 1);
    expect(() => rollInheritance(c, rng.random)).toThrow(/потери/);
    expect(rng.calls).toBe(0);
    expect(c).toEqual(before);

    // Moving both losses to Dexterity 8 makes the check available exactly once.
    c.traits.ageLoss.strength = 0;
    c.traits.ageLoss.dexterity = 2;
    expect(ageLossAllocationValid(c)).toBe(true);
    expect(codes(c)).not.toContain("age_loss_invalid");
    const validHtml = render(OriginStep, c);
    expect(validHtml).toContain("Проверить наследство");
    expect(render(Inheritance, c)).toContain("Проверить наследство");

    rollInheritance(c, dice(1, 1).random);
    expect(c.generation.inheritance.checked).toBe(true);
    expect(c.generation.inheritance.age).toBe(c.age);
    const afterRoll = structuredClone(c);
    expect(() => rollInheritance(c)).toThrow("уже проведена");
    expect(c).toEqual(afterRoll);
  });
});

describe("XVIII-06 · упрощённый шаг образования", () => {
  it("поиск нормализует регистр и ё, требует все токены и не показывает каталог без запроса", () => {
    expect(filterCatalog("", "")).toEqual([]);
    const yo = filterCatalog("копьё", "").map((course) => course.id);
    const e = filterCatalog("копье", "").map((course) => course.id);
    expect(yo).toEqual(e);
    expect(yo).toContain("weapon:spear");
    const axe = filterCatalog("ручной топор", "").map(
      (course) => course.id,
    );
    expect(axe).toContain("weapon:handaxe");
    expect(axe).not.toContain("weapon:throw-handaxe");
    expect(filterCatalog("кинжал", "Оружие").map((x) => x.id)).toEqual([
      "weapon:dagger",
    ]);
    const weapons = filterCatalog("копье", "Оружие");
    expect(weapons.length).toBeGreaterThan(0);
    expect(weapons.every((course) => course.category === "Оружие")).toBe(
      true,
    );
  });

  it("при входе каталог скрыт, а выбранный список один и редактирует незавершённый курс", () => {
    const c = creationDraft();
    const bare = renderEducation(c);
    expect(bare).not.toContain("data-course=");
    expect(bare).toContain(
      "Введите название или выберите категорию, чтобы найти обучение.",
    );
    expect(bare).toContain("Только доступное обучение");
    expect(bare).not.toContain("Что входит в образование");
    expect(bare).not.toContain("Дополнительно: свои курсы");
    expect(bare).not.toContain("Начальное образование согласовано с Рефери");
    expect(bare).toContain("Начальное искусство фэйри");
    expect(bare).toContain("Свой курс");
    expect(bare).toContain("Языки и грамотность");
    expect(bare).toContain("Повысить Силу за счёт образования");

    const partial = makeStudy(c, "weapon:spear");
    partial.completed = false;
    partial.studiedDays = 60;
    c.education.push(partial, makeStudy(c, "arithmetic"));
    const html = renderEducation(c);
    expect(html.match(/class="selected-courses"/g)).toHaveLength(1);
    expect(html.match(/class="selected-course"/g)).toHaveLength(2);
    expect(html).toContain(`data-study="${partial.id}"`);
    expect(html).toContain("Не завершено");
    expect(html).toContain(
      `Пройдено ${fmtDays(60)} из ${fmtDays(240)}`,
    );
    expect(html).toContain("<span>Пройдено, дней</span>");
    expect(html).toContain('aria-label="Удалить курс Владение: Копьё"');
    expect(html).not.toContain("Подтвердите наличие");
    expect(html).not.toContain("Останется начального образования");
  });

  it("строка каталога показывает сводку и не даёт добавить курс при нехватке бюджета", () => {
    const c = creationDraft();
    const course = courseById["jeweler"];
    const offer = educationOffer(c, course);
    expect(offer.available).toBe(false);
    expect(offer.reason).toBe("Недостаточно времени");
    const row = renderToStaticMarkup(
      createElement(CourseCatalogRow, {
        c,
        course,
        availability: educationAvailability(c, course),
        canFamiliar: false,
        onAdd: () => {},
      }),
    );
    expect(row).toContain("<h3>Ювелир</h3>");
    expect(row).toContain("Работа с драгоценными металлами и камнями");
    expect(row).toContain("Недостаточно времени");
    expect(row).toMatch(/aria-label="Добавить: Ювелир"[^>]*disabled/);

    const fresh = createCharacter();
    const notReady = renderToStaticMarkup(
      createElement(CourseCatalogRow, {
        c: fresh,
        course,
        availability: educationAvailability(fresh, course),
        canFamiliar: false,
        onAdd: () => {},
      }),
    );
    expect(notReady).toMatch(/aria-label="Добавить: Ювелир"[^>]*disabled/);

    const blocked = courseById["cavalry"];
    const blockedOffer = educationOffer(c, blocked);
    expect(blockedOffer.errors.length).toBeGreaterThan(0);
    const blockedRow = renderToStaticMarkup(
      createElement(CourseCatalogRow, {
        c,
        course: blocked,
        availability: educationAvailability(c, blocked),
        canFamiliar: false,
        onAdd: () => {},
      }),
    );
    expect(blockedRow).toMatch(
      /aria-label="Добавить: Кавалерийский бой"[^>]*disabled/,
    );

    const agreed = educationOffer(c, course, undefined, false, {
      agreedDays: 1800,
    });
    expect(agreed.time).toBe(1800);
    expect(agreed.available).toBe(true);
  });

  it("предзаполненный согласованный срок не меняет срок курса, включая поправку Ума", () => {
    const c = creationDraft();
    c.traits.base.mind = 10;
    const literacy = courseById["literacy"];
    const offer = educationOffer(c, literacy);
    expect(offer.time).toBe(113);
    const agreed = educationOffer(c, literacy, undefined, false, {
      agreedDays: offer.time,
    });
    expect(agreed.time).toBe(offer.time);
    expect(agreed.available).toBe(true);

    const arithmetic = courseById["arithmetic"];
    const plain = educationOffer(c, arithmetic);
    expect(
      educationOffer(c, arithmetic, undefined, false, { agreedDays: plain.time })
        .time,
    ).toBe(plain.time);

    // The engine subtracts same-course credit from the agreed full term.
    const credited = creationDraft();
    credited.education.push(makeStudy(credited, "weapon:handaxe"));
    const ranger = educationOffer(credited, courseById["ranger"]);
    expect(ranger.plan.credit).toBe(360);
    expect(ranger.time).toBe(720);
    const rangerAgreed = educationOffer(
      credited,
      courseById["ranger"],
      undefined,
      false,
      { agreedDays: ranger.time + ranger.plan.credit },
    );
    expect(rangerAgreed.time).toBe(ranger.time);

    const sorcery = courseById["sorcery"];
    const sorceryAgreed = educationOffer(c, sorcery, undefined, false, {
      agreedDays: 10,
    });
    expect(sorceryAgreed.time).toBe(educationOffer(c, sorcery).time);
  });

  it("ошибки строки выбранного курса показываются как есть", () => {
    const c = creationDraft();
    c.education.push(makeStudy(c, "cavalry"));
    const html = renderEducation(c);
    expect(html).toContain(
      "Кавалерийский бой требует завершённого владения используемым оружием.",
    );
    expect(html).not.toContain("Подтвердите наличие");
  });

  it("категории обучения вынесены в общий presentation-хелпер", () => {
    expect(educationCategories).toEqual([
      "Все",
      "Профессии",
      "Оружие",
      "Умения",
      "Ремёсла",
      "Языки",
      "Магия",
    ]);
    expect(matchesCourseCategory(courseById["literacy"], "Языки")).toBe(true);
    expect(
      matchesCourseCategory(courseById["craft:плотник"], "Ремёсла"),
    ).toBe(true);
    expect(matchesCourseCategory(courseById["weapon:spear"], "Оружие")).toBe(
      true,
    );
    expect(
      filterCatalog("копье", "Оружие").every(
        (course) => course.category === "Оружие",
      ),
    ).toBe(true);
  });
});

describe("R04 · строка Черты сохраняет принятое исходное значение", () => {
  it("различает сумму броска, принятую базу и текущее значение", () => {
    const c = creationDraft();
    const plain = render(TraitStep, c);
    expect(plain.replace(/<[^>]+>/g, "")).toContain("4 + 4 = 8");
    expect(plain).not.toContain("<small>Принято");

    c.traits.base.strength = 10;
    const accepted = render(TraitStep, c);
    expect(accepted).toContain("<small>Принято 10</small>");
    expect(accepted).not.toContain("Принято 10 →");

    c.traits.ageLoss.strength = 2;
    const snapshot = structuredClone(c);
    const lowered = render(TraitStep, c);
    expect(lowered).toContain("<small>Принято 10 → 8</small>");
    expect(c).toEqual(snapshot);
    expect(lowered.match(/class="traits-results"/g)).toHaveLength(1);

    const manual = createCharacter();
    manual.identity.name = "Искатель";
    manual.generation.manual = true;
    manual.traits.base.strength = 10;
    manual.traits.ageLoss.strength = 2;
    const manualHtml = render(TraitStep, manual);
    expect(manualHtml).toContain("10 → 8");
    expect(manualHtml).not.toContain("<small>Принято");
    const strengthInput = manualHtml.match(
      /<span>Сила<\/span><input[^>]*>/,
    );
    expect(strengthInput?.[0]).toBeDefined();
  });

  it("на листе оценка Черты согласована по роду: Сила — Высокая", () => {
    const c = creationDraft();
    c.mode = "campaign";
    c.traits.base.strength = 11;
    c.traits.base.mind = 11;
    c.traits.base.health = 11;
    c.traits.base.dexterity = 4;
    const html = render(Identity, c);
    expect(html).toContain("Высокая");
    expect(html).toContain("Высокий");
    expect(html).toContain("Высокое");
    expect(html).not.toContain("Высокый");
    expect(html).toContain("Низкая");
  });

  it("оценка Черты согласуется по роду: Высокий/Низкий, а не Высокый", () => {
    const c = creationDraft();
    c.traits.base.mind = 11;
    c.traits.base.health = 11;
    c.traits.base.strength = 11;
    c.traits.base.dexterity = 4;
    const html = render(TraitStep, c);
    expect(html).toContain("Высокий");
    expect(html).not.toContain("Высокый");
    expect(html).toContain("Высокое");
    expect(html).toContain("Высокая");
    expect(html).toContain("Низкая");
    c.traits.base.mind = 4;
    const lowMind = render(TraitStep, c);
    expect(lowMind).toContain("Низкий");
    expect(lowMind).not.toContain("Низкый");
  });
});
