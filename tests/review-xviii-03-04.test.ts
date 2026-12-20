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
import { educationOffer } from "../src/presentation/education";
import { OriginStep, TraitStep } from "../src/ui/Generation";
import { Inheritance } from "../src/ui/Inheritance";
import { OriginScreen } from "../src/ui/Identity";
import { StrengthTraining } from "../src/ui/StrengthTraining";
import { Education as EducationBuilder } from "../src/ui/EducationBuilder";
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
    return render(EducationBuilder, c);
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

describe("R04 · строка Черты сохраняет принятое исходное значение", () => {
  it("различает сумму броска, принятую базу и текущее значение", () => {
    const c = creationDraft();
    const plain = render(TraitStep, c);
    expect(plain).toContain("4 + 4 = 8");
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
});
