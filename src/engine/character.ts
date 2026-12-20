import { spellById } from "../data";
import {
  physicalTraits,
  traitNames,
  traits,
  type Character,
  type Trait,
  creationStages,
  type CreationStage,
} from "../model/character";
import {
  ageLossRequired,
  ageRow,
  missingTraits,
  permanentScores,
  strengthTrainingCost,
  strengthTrainingCostFor,
  strengthTrainingStart,
  woundFormula,
} from "./core";
import {
  educationResult,
  recalculateRemainingCourse,
  type EducationIssueCode,
} from "./education";
import { equipmentWarnings } from "./equipment/protection";
import { itemDefinition } from "./equipment/items";
import { arts, knownSpells, starterFormulas, syncArts } from "./magic/knowledge";

export type CreationIssueCode =
  | "identity_name_required"
  | "traits_roll_required"
  | "origin_roll_required"
  | "traits_range_invalid"
  | "age_loss_unallocated"
  | "age_loss_invalid"
  | "age_outside_table"
  | "age_choice_required"
  | "strength_training_forbidden_doubled"
  | "strength_training_invalid"
  | "education_budget_exceeded"
  | "education_approval_required"
  | "capital_roll_required"
  | "inheritance_check_required"
  | "inheritance_resolution_required"
  | "inheritance_details_required"
  | "initial_formulas_required"
  | "item_definition_missing"
  | `education.${EducationIssueCode}`;
export interface CreationIssue {
  code: CreationIssueCode;
  stage: CreationStage;
  message: string;
}
const issueMessages = (issues: CreationIssue[]) => [
  ...new Set(issues.map((issue) => issue.message)),
];

/** Final creation checks, tagged with the step that can resolve each issue. */
export function creationIssues(c: Character): CreationIssue[] {
  const issues: CreationIssue[] = [];
  const add = (
    code: CreationIssueCode,
    stage: CreationStage,
    message: string,
  ) => issues.push({ code, stage, message });
  if (!c.identity.name.trim())
    add("identity_name_required", "review", "Укажите имя персонажа.");
  if (!c.generation.manual) {
    const missing = missingTraits(c);
    if (missing.length)
      add(
        "traits_roll_required",
        "traits",
        missing.length === traits.length
          ? "Определите все семь Черт."
          : `Нет броска для ${missing.length === 1 ? "Черты" : "Черт"} ${missing
              .map((t) => `„${traitNames[t]}“`)
              .join(", ")}.`,
      );
  }
  if (
    !c.generation.manual &&
    (!c.generation.ageRoll || !c.generation.originRoll)
  )
    add(
      "origin_roll_required",
      "origin",
      "Определите происхождение и возраст.",
    );
  if (
    traits.some((t) => c.traits.base[t] < 2 || c.traits.base[t] > 12) &&
    !c.generation.manual
  )
    add(
      "traits_range_invalid",
      "traits",
      "Исходные Черты человека должны находиться в диапазоне 2–12.",
    );
  if (
    physicalTraits.reduce((n, t) => n + c.traits.ageLoss[t], 0) !==
    ageLossRequired(c)
  )
    add(
      "age_loss_unallocated",
      "origin",
      "Распределите возрастные потери физических Черт.",
    );
  if (
    physicalTraits.some(
      (t) =>
        c.traits.ageLoss[t] < 0 ||
        c.traits.base[t] + c.traits.permanent[t] - c.traits.ageLoss[t] < 2,
    )
  )
    add(
      "age_loss_invalid",
      "origin",
      "Возрастные потери не могут уменьшить Черту ниже 2.",
    );
  if (!ageRow(c.age) && !c.generation.manual)
    add(
      "age_outside_table",
      "origin",
      "Возраст вне таблицы требует решения Рефери.",
    );
  const trainingLevels = c.generation.strengthTraining?.levels ?? 0;
  if (trainingLevels > 0) {
    if (c.generation.doubled)
      add(
        "strength_training_forbidden_doubled",
        "origin",
        "При удвоенном возрасте начальное образование нельзя тратить на повышение Силы.",
      );
    if (strengthTrainingCost(c) === null)
      add(
        "strength_training_invalid",
        "education",
        "Повышение Силы за счёт начального образования ограничено значениями 2–12.",
      );
  }
  const education = educationResult(c);
  if (education.remaining < 0)
    add(
      "education_budget_exceeded",
      "education",
      "Превышен бюджет начального образования.",
    );
  for (const issue of education.issues)
    add(
      `education.${issue.code}`,
      issue.code === "requirements_unconfirmed" ? "review" : "education",
      issue.message,
    );
  if (
    c.education.length &&
    !c.generation.educationApproved &&
    !c.generation.manual
  )
    add(
      "education_approval_required",
      "education",
      "Согласуйте начальное образование с Рефери.",
    );
  if (!c.generation.manual && !c.generation.capitalRoll)
    add("capital_roll_required", "equipment", "Определите начальный капитал.");
  if (c.generation.doubled && !c.generation.inheritance.checked)
    add(
      "inheritance_check_required",
      "origin",
      "Проведите однократную проверку наследства.",
    );
  const inheritance = c.generation.inheritance;
  if (inheritance.pending && !inheritance.resolution.trim())
    add("inheritance_resolution_required", "origin", inheritance.pending);
  if (
    inheritance.received &&
    (!inheritance.owner.trim() || !inheritance.circumstances.trim())
  )
    add(
      "inheritance_details_required",
      "origin",
      "Назовите прежнего владельца наследства и обстоятельства его получения.",
    );
  if (arts(c).some((x) => x.id === "sorcery")) {
    const initial = knownSpells(c).filter(
      (x) =>
        spellById[x].group === "common" &&
        starterFormulas(c).some((y) => y.id === x),
    );
    if (initial.length !== 3)
      add(
        "initial_formulas_required",
        "education",
        "Выберите три начальные Общие формулы с доступным режимом стоимостью до 3.",
      );
  }
  for (const item of c.items)
    if (!itemDefinition(item))
      add(
        "item_definition_missing",
        "equipment",
        "Не определён предмет: " + item.name,
      );
  return issues;
}
export function creationErrors(c: Character) {
  return issueMessages(creationIssues(c));
}
export function setStrengthTraining(c: Character, levels: number) {
  if (c.mode !== "creation")
    throw new Error(
      "Повышение Силы за счёт начального образования доступно только при создании персонажа.",
    );
  if (!Number.isSafeInteger(levels) || levels < 0)
    throw new Error("Укажите неотрицательное целое число повышений Силы.");
  if (levels === 0) {
    delete c.generation.strengthTraining;
    return;
  }
  if (c.generation.doubled)
    throw new Error(
      "При удвоенном возрасте начальное образование нельзя тратить на повышение Силы.",
    );
  const days = strengthTrainingCostFor(strengthTrainingStart(c), levels);
  if (days === null)
    throw new Error(
      "Повышение Силы за счёт начального образования ограничено значениями 2–12.",
    );
  c.generation.strengthTraining = { levels, days };
}
export function changeStrengthTraining(c: Character, delta: number) {
  if (!Number.isSafeInteger(delta))
    throw new Error("Изменение числа повышений Силы должно быть целым.");
  setStrengthTraining(
    c,
    (c.generation.strengthTraining?.levels ?? 0) + delta,
  );
}
export function finishCreation(c: Character) {
  const errors = creationErrors(c);
  if (errors.length) throw new Error(errors[0]);
  if ((c.generation.strengthTraining?.levels ?? 0) > 0) {
    const start = strengthTrainingStart(c);
    const days = strengthTrainingCostFor(
      start,
      c.generation.strengthTraining!.levels,
    );
    if (days !== null)
      c.generation.strengthTraining = {
        ...c.generation.strengthTraining!,
        startStrength: start,
        days,
      };
  }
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
export function creationStageIssues(
  c: Character,
  stage: CreationStage,
): CreationIssue[] {
  const issues = creationIssues(c);
  if (stage === "review") return issues;
  // The education step has its own approval prompt, appended after course errors.
  const result = issues.filter(
    (issue) =>
      issue.stage === stage && issue.code !== "education_approval_required",
  );
  if (stage === "origin") {
    if (
      !c.generation.manual &&
      c.generation.originRoll &&
      !c.generation.ageChoiceMade
    )
      result.push({
        code: "age_choice_required",
        stage: "origin",
        message: "Выберите: сохранить возраст или удвоить его.",
      });
  }
  if (stage === "education") {
    const approval = issues.find(
      (issue) => issue.code === "education_approval_required",
    );
    if (approval)
      result.push({
        ...approval,
        message:
          "Согласуйте выбранное начальное образование с Рефери и отметьте общее подтверждение.",
      });
  }
  return result;
}
export function creationStageErrors(c: Character, stage: CreationStage) {
  return issueMessages(creationStageIssues(c, stage));
}
export function creationStepStatus(c: Character) {
  return creationStages.map(
    (stage) => creationStageIssues(c, stage).length === 0,
  );
}
