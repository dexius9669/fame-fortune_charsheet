import { spellById } from "../data";
import {
  physicalTraits,
  traits,
  type Character,
  type Trait,
  creationStages,
  type CreationStage,
} from "../model/character";
import { ageLossRequired, ageRow, permanentScores, woundFormula } from "./core";
import { educationResult, recalculateRemainingCourse } from "./education";
import { equipmentWarnings, itemDefinition } from "./equipment";
import { arts, knownSpells, starterFormulas, syncArts } from "./magic";

export function creationErrors(c: Character) {
  const errors: string[] = [];
  if (!c.identity.name.trim()) errors.push("Укажите имя персонажа.");
  if (!c.generation.manual && Object.keys(c.generation.traitRolls).length !== 7)
    errors.push("Определите все семь Черт.");
  if (c.generation.manual && !c.generation.manualReason.trim())
    errors.push("Укажите основание ручного ввода по решению Рефери.");
  if (
    !c.generation.manual &&
    (!c.generation.ageRoll || !c.generation.originRoll)
  )
    errors.push("Определите происхождение и возраст.");
  if (
    traits.some((t) => c.traits.base[t] < 2 || c.traits.base[t] > 12) &&
    !c.generation.manual
  )
    errors.push("Исходные Черты человека должны находиться в диапазоне 2–12.");
  if (
    physicalTraits.reduce((n, t) => n + c.traits.ageLoss[t], 0) !==
    ageLossRequired(c)
  )
    errors.push("Распределите возрастные потери физических Черт.");
  if (
    physicalTraits.some(
      (t) =>
        c.traits.ageLoss[t] < 0 ||
        c.traits.base[t] + c.traits.permanent[t] - c.traits.ageLoss[t] < 2,
    )
  )
    errors.push("Возрастные потери не могут уменьшить Черту ниже 2.");
  if (!ageRow(c.age) && !c.generation.manualReason.trim())
    errors.push("Возраст вне таблицы требует решения Рефери.");
  const education = educationResult(c);
  if (education.remaining < 0)
    errors.push("Превышен бюджет начального образования.");
  errors.push(...education.errors);
  if (
    c.education.length &&
    !c.generation.educationApproved &&
    !c.generation.manual
  )
    errors.push("Согласуйте начальное образование с Рефери.");
  if (!c.generation.manual && !c.generation.capitalRoll)
    errors.push("Определите начальный капитал.");
  if (c.generation.doubled && !c.generation.inheritance.checked)
    errors.push("Проведите однократную проверку наследства.");
  const inheritance = c.generation.inheritance;
  if (inheritance.pending && !inheritance.resolution.trim())
    errors.push(inheritance.pending);
  if (
    inheritance.received &&
    (!inheritance.owner.trim() || !inheritance.circumstances.trim())
  )
    errors.push(
      "Назовите прежнего владельца наследства и обстоятельства его получения.",
    );
  if (arts(c).some((x) => x.id === "sorcery")) {
    const initial = knownSpells(c).filter(
      (x) =>
        spellById[x].group === "common" &&
        starterFormulas(c).some((y) => y.id === x),
    );
    if (initial.length !== 3)
      errors.push(
        "Выберите три начальные Общие формулы с доступным режимом стоимостью до 3.",
      );
  }
  for (const item of c.items)
    if (!itemDefinition(item))
      errors.push("Не определён предмет: " + item.name);
  return [...new Set(errors)];
}
export function finishCreation(c: Character) {
  const errors = creationErrors(c);
  if (errors.length) throw new Error(errors[0]);
  const t = permanentScores(c);
  if (c.vitals.initialWoundLimit === null)
    c.vitals.initialWoundLimit = woundFormula(
      t.strength,
      t.health,
      t.dexterity,
    );
  const result = educationResult(c);
  for (const row of result.entries) {
    row.entry.assignedDays = row.plan.days;
    row.entry.initialDays = row.spent;
    if (row.entry.completed) row.entry.studiedDays = row.plan.days;
  }
  syncArts(c);
  c.mode = "campaign";
}
export function changeTrait(c: Character, trait: Trait, newPermanent: number) {
  const previous = permanentScores(c).mind;
  c.traits.permanent[trait] = newPermanent;
  if (trait === "mind" && c.mode === "campaign") {
    const next = permanentScores(c).mind;
    for (const course of c.education)
      recalculateRemainingCourse(c, course.id, next, previous);
  }
}
export const characterWarnings = (c: Character) => equipmentWarnings(c);
export function setCreationStage(c: Character, stage: CreationStage) {
  c.creationStage = stage;
  c.step = creationStages.indexOf(stage);
}
export function creationStageErrors(c: Character, stage: CreationStage) {
  const errors = creationErrors(c);
  if (stage === "review") return errors;
  if (stage === "traits")
    return errors.filter((x) =>
      /семь Черт|ручного ввода|Исходные Черты/.test(x),
    );
  if (stage === "origin") {
    if (
      !c.generation.manual &&
      c.generation.originRoll &&
      !c.generation.ageChoiceMade
    )
      errors.push("Выберите: сохранить возраст или удвоить его.");
    return errors.filter((x) =>
      /происхождение и возраст|[Вв]озраст|наследств|владельца наследства/.test(
        x,
      ),
    );
  }
  if (stage === "equipment")
    return errors.filter((x) => /капитал|Не определён предмет/.test(x));
  const education = educationResult(c);
  const result = errors.filter(
    (x) =>
      x.includes("бюджет") ||
      x.includes("начальные Общие") ||
      (education.errors.includes(x) && !x.includes("Подтвердите наличие")),
  );
  if (
    c.education.length &&
    !c.generation.educationApproved &&
    !c.generation.manual
  )
    result.push(
      "Согласуйте выбранное начальное образование с Рефери и отметьте общее подтверждение.",
    );
  return result;
}
export function creationStepStatus(c: Character) {
  return creationStages.map(
    (stage) => creationStageErrors(c, stage).length === 0,
  );
}
