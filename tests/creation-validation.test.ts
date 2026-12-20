import { describe, expect, it } from "vitest";
import { catalogs } from "../src/data";
import {
  creationErrors,
  creationIssues,
  creationStageErrors,
  creationStageIssues,
  creationStepStatus,
  finishCreation,
  setStrengthTraining,
  type CreationIssueCode,
} from "../src/engine/character";
import {
  missingTraits,
  rollCapital,
  rollOrigin,
  rollTraits,
  rolledTraits,
} from "../src/engine/core";
import { educationResult, makeStudy } from "../src/engine/education";
import { makeItem } from "../src/engine/equipment";
import {
  createCharacter,
  creationStages,
  traits,
  type Character,
  type CreationStage,
} from "../src/model/character";
import { trained } from "./helpers";

function readyCharacter() {
  const c = createCharacter();
  c.identity.name = "Искатель";
  rollTraits(c, () => 0.5);
  rollOrigin(c, () => 0.5);
  rollCapital(c, () => 0.5);
  c.generation.ageChoiceMade = true;
  return c;
}
const codes = (c: Character, stage: CreationStage) =>
  creationStageIssues(c, stage).map((issue) => issue.code);

describe("Ошибки создания принадлежат этапам независимо от текста", () => {
  const cases: {
    code: CreationIssueCode;
    stage: CreationStage;
    change: (c: Character) => void;
  }[] = [
    {
      code: "identity_name_required",
      stage: "review",
      change: (c) => {
        c.identity.name = "";
      },
    },
    {
      code: "traits_roll_required",
      stage: "traits",
      change: (c) => {
        c.generation.traitRolls = {};
      },
    },
    {
      code: "traits_range_invalid",
      stage: "traits",
      change: (c) => {
        c.traits.base.strength = 13;
      },
    },
    {
      code: "origin_roll_required",
      stage: "origin",
      change: (c) => {
        c.generation.originRoll = null;
      },
    },
    {
      code: "age_loss_unallocated",
      stage: "origin",
      change: (c) => {
        c.age = 40;
      },
    },
    {
      code: "age_loss_invalid",
      stage: "origin",
      change: (c) => {
        c.traits.ageLoss.strength = -1;
      },
    },
    {
      code: "age_outside_table",
      stage: "origin",
      change: (c) => {
        c.age = 70;
      },
    },
    {
      code: "capital_roll_required",
      stage: "equipment",
      change: (c) => {
        c.generation.capitalRoll = null;
      },
    },
    {
      code: "inheritance_check_required",
      stage: "origin",
      change: (c) => {
        c.generation.doubled = true;
      },
    },
    {
      code: "inheritance_details_required",
      stage: "origin",
      change: (c) => {
        c.generation.inheritance.received = true;
      },
    },
    {
      code: "item_definition_missing",
      stage: "equipment",
      change: (c) => {
        c.items.push({ ...makeItem("dagger"), catalogId: "missing" });
      },
    },
    {
      code: "initial_formulas_required",
      stage: "education",
      change: (c) => {
        c.traits.base.mind = 10;
        trained(c, "sorcery");
        c.generation.educationApproved = true;
      },
    },
  ];
  it.each(cases)(
    "$code блокирует $stage и завершение",
    ({ code, stage, change }) => {
      const c = readyCharacter();
      change(c);
      expect(creationIssues(c)).toContainEqual(
        expect.objectContaining({ code, stage }),
      );
      for (const candidate of creationStages) {
        if (candidate === stage || candidate === "review")
          expect(codes(c, candidate)).toContain(code);
        else expect(codes(c, candidate)).not.toContain(code);
      }
      expect(() => finishCreation(c)).toThrow();
    },
  );

  it.each([
    "Уточните результат с Рефери.",
    "Исходные Черты, капитал, бюджет и начальные Общие формулы.",
  ])(
    "текст нерешённого наследства не меняет блокируемые этапы: %s",
    (message) => {
      const c = readyCharacter();
      c.generation.inheritance.pending = message;
      expect(creationStepStatus(c)).toEqual([true, false, true, true, false]);
      expect(creationStageErrors(c, "origin")).toEqual([message]);
      expect(creationErrors(c)).toEqual([message]);
      expect(() => finishCreation(c)).toThrow(message);
    },
  );

  it.each([
    "Пользовательская программа",
    "Исходные Черты, возраст, капитал, бюджет и начальные Общие",
    "Подтвердите наличие",
  ])("название курса не скрывает и не переносит его ошибку: %s", (name) => {
    const c = readyCharacter();
    const entry = makeStudy(c, "custom", "", {
      ...catalogs.courses[0],
      id: "custom",
      name,
      days: 30,
      intellectual: false,
    });
    entry.creditDays = 1;
    entry.requirementsConfirmed = true;
    c.education.push(entry);
    c.generation.educationApproved = true;
    expect(creationStepStatus(c)).toEqual([true, true, false, true, false]);
    expect(codes(c, "education")).toEqual(["education.credit_reason_required"]);
    expect(creationStageErrors(c, "education")).toEqual([
      `${name}: Для зачёта пройденной части запишите основание.`,
    ]);
  });

  it("условия курса проверяются при завершении, без блокировки выбора образования", () => {
    const c = readyCharacter();
    const entry = makeStudy(c, "literacy", "Общий");
    c.education.push(entry);
    c.generation.educationApproved = true;
    expect(codes(c, "education")).toEqual([]);
    expect(codes(c, "review")).toEqual(["education.requirements_unconfirmed"]);
    expect(() => finishCreation(c)).toThrow("Подтвердите наличие наставника");
    entry.requirementsConfirmed = true;
    expect(creationErrors(c)).toEqual([]);
    finishCreation(c);
    expect(c.mode).toBe("campaign");
  });

  it("сохраняет отдельные подсказки согласования на этапе и при завершении", () => {
    const c = readyCharacter();
    trained(c, "literacy", "Общий");
    expect(creationStageErrors(c, "education")).toEqual([
      "Согласуйте выбранное начальное образование с Рефери и отметьте общее подтверждение.",
    ]);
    expect(creationErrors(c)).toEqual([
      "Согласуйте начальное образование с Рефери.",
    ]);
    expect(codes(c, "education")).toEqual(["education_approval_required"]);
    c.generation.educationApproved = true;
    expect(creationErrors(c)).toEqual([]);
  });

  it("выбор возраста остаётся проверкой этапа происхождения", () => {
    const c = readyCharacter();
    c.generation.ageChoiceMade = false;
    expect(codes(c, "origin")).toEqual(["age_choice_required"]);
    expect(creationStageErrors(c, "origin")).toEqual([
      "Выберите: сохранить возраст или удвоить его.",
    ]);
    expect(creationErrors(c)).toEqual([]);
    c.generation.ageChoiceMade = true;
    expect(creationStepStatus(c)).toEqual([true, true, true, true, true]);
  });

  it("повышение Силы при удвоенном возрасте блокирует происхождение и завершение", () => {
    const c = readyCharacter();
    setStrengthTraining(c, 1);
    c.generation.doubled = true;
    expect(codes(c, "origin")).toContain(
      "strength_training_forbidden_doubled",
    );
    expect(codes(c, "review")).toContain("strength_training_forbidden_doubled");
    expect(() => finishCreation(c)).toThrow(/удвоенн/);
    setStrengthTraining(c, 0);
    expect(codes(c, "origin")).not.toContain(
      "strength_training_forbidden_doubled",
    );
  });
  it("перерасход образования остаётся ошибкой образования и завершения", () => {
    const c = readyCharacter();
    const entry = makeStudy(c, "smith");
    entry.requirementsConfirmed = true;
    entry.agreedDays = 2000;
    entry.reason = "Согласованный срок";
    c.education.push(entry);
    c.generation.educationApproved = true;
    expect(codes(c, "education")).toEqual(["education_budget_exceeded"]);
    expect(creationStageErrors(c, "education")).toEqual([
      "Превышен бюджет начального образования.",
    ]);
    expect(codes(c, "review")).toEqual(["education_budget_exceeded"]);
  });

  it("структурированные ошибки не изменяют персонажа и сохраняют текст ошибок курса", () => {
    const c = readyCharacter();
    const entry = makeStudy(c, "engineer", "");
    entry.creditDays = 1;
    entry.agreedDays = 30;
    c.education.push(entry);
    const before = structuredClone(c);
    const result = educationResult(c);
    expect(result.issues.map((issue) => issue.code)).toEqual([
      "credit_reason_required",
      "agreed_duration_reason_required",
      "topic_required",
      "engineer_topic_invalid",
      "requirements_unconfirmed",
    ]);
    expect(result.errors).toEqual(result.issues.map((issue) => issue.message));
    for (const stage of creationStages) creationStageIssues(c, stage);
    expect(c).toEqual(before);
  });
});

describe("C01 броски Черт проверяются по объявленному списку", () => {
  const dropRolls = (c: Character, ...names: string[]) => {
    const rolls: Record<string, [number, number]> = {
      ...c.generation.traitRolls,
    };
    for (const name of names) delete rolls[name];
    c.generation.traitRolls = rolls as Character["generation"]["traitRolls"];
  };

  it("отсутствие бросков, неполный набор и полный набор различаются", () => {
    const empty = createCharacter();
    expect(rolledTraits(empty)).toEqual([]);
    expect(missingTraits(empty)).toEqual([...traits]);
    expect(creationStageErrors(empty, "traits")).toEqual([
      "Определите все семь Черт.",
    ]);

    const partial = readyCharacter();
    dropRolls(partial, "appearance");
    expect(creationStageErrors(partial, "traits")).toEqual([
      "Нет броска для Черты „Внешность“.",
    ]);

    const full = readyCharacter();
    expect(creationStageErrors(full, "traits")).toEqual([]);
  });

  it("удалённая Внешность блокирует шаг, переход и завершение", () => {
    const c = readyCharacter();
    dropRolls(c, "appearance");
    expect(codes(c, "traits")).toContain("traits_roll_required");
    expect(creationStepStatus(c)).toEqual([false, true, true, true, false]);
    expect(creationErrors(c)).toContain("Нет броска для Черты „Внешность“.");
    expect(() => finishCreation(c)).toThrow(
      "Нет броска для Черты „Внешность“.",
    );
  });

  it("посторонний ключ не засчитывается за Черту", () => {
    const c = readyCharacter();
    dropRolls(c, "appearance");
    c.generation.traitRolls.extra = [2, 2];
    expect(missingTraits(c)).toEqual(["appearance"]);
    expect(rolledTraits(c)).toHaveLength(6);
    expect(creationStageErrors(c, "traits")).toEqual([
      "Нет броска для Черты „Внешность“.",
    ]);
  });

  it("посторонний ключ не блокирует первый бросок и не удаляется", () => {
    const c = createCharacter();
    c.generation.traitRolls.extra = [2, 2];
    rollTraits(c, () => 0.5);
    expect(rolledTraits(c)).toEqual([...traits]);
    expect(c.generation.traitRolls.extra).toEqual([2, 2]);
    expect(() => rollTraits(c, () => 0.5)).toThrow(/уже определены/);
  });

  it("семь Черт и посторонний ключ считаются полным набором", () => {
    const c = readyCharacter();
    c.generation.traitRolls.extra = [2, 2];
    expect(missingTraits(c)).toEqual([]);
    expect(creationStageErrors(c, "traits")).toEqual([]);
    expect(creationStepStatus(c)).toEqual([true, true, true, true, true]);
    expect(() => finishCreation(c)).not.toThrow();
  });

  it("несколько отсутствующих Черт перечислены в порядке XVIII", () => {
    const c = readyCharacter();
    dropRolls(c, "courage", "appearance");
    expect(creationStageErrors(c, "traits")).toEqual([
      "Нет броска для Черт „Храбрость“, „Внешность“.",
    ]);
  });

  it("ручной режим по-прежнему исключает проверку бросков", () => {
    const c = createCharacter();
    c.generation.manual = true;
    expect(creationStageErrors(c, "traits")).toEqual([]);
    expect(rolledTraits(c)).toEqual([]);
  });

  it("обычное создание бросает семь Черт один раз: 14 вызовов источника", () => {
    const c = createCharacter();
    let calls = 0;
    rollTraits(c, () => {
      calls++;
      return 0.5;
    });
    expect(calls).toBe(14);
    expect(rolledTraits(c)).toEqual([...traits]);
    expect(c.generation.traitRolls.strength).toEqual([4, 4]);
    expect(c.traits.base.strength).toBe(8);
    expect(() => rollTraits(c)).toThrow(/уже определены/);
  });

  it("проверка бросков не меняет принятые значения и историю", () => {
    const c = readyCharacter();
    dropRolls(c, "appearance");
    c.traits.base.strength = 11;
    const before = structuredClone(c);
    creationIssues(c);
    expect(c).toEqual(before);
  });
});

