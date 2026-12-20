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
  ageDetermined,
  ageLossRequired,
  ageRow,
  doubleAge,
  educationBudget,
  educationTerm,
  missingTraits,
  originDetermined,
  permanentScores,
  rollAge,
  rollCapital,
  rollOrigin,
  rollTraits,
  rolledTraits,
} from "../src/engine/core";
import { educationResult, makeStudy } from "../src/engine/education";
import { makeItem } from "../src/engine/equipment";
import { rollInheritance } from "../src/engine/inheritance";
import {
  createCharacter,
  creationStages,
  traits,
  type Character,
  type CreationStage,
} from "../src/model/character";
import { exportCharacter, parseCharacterJson } from "../src/storage";
import { trained } from "./helpers";

/** Deterministic dice source: yields the given faces in order and counts die() calls. */
function dice(...faces: number[]) {
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    random: () => ((faces[calls++] ?? 4) - 0.5) / 6,
  };
}

function readyCharacter() {
  const c = createCharacter();
  c.identity.name = "Искатель";
  rollTraits(c, () => 0.5);
  rollOrigin(c, () => 0.5);
  rollCapital(c, () => 0.5);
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

  it("возраст принимается сразу: отдельного подтверждения на шаге происхождения нет", () => {
    const c = readyCharacter();
    expect(c.generation.ageChoiceMade).toBe(false);
    expect(codes(c, "origin")).toEqual([]);
    expect(creationStageErrors(c, "origin")).toEqual([]);
    expect(creationErrors(c)).toEqual([]);
    expect(creationStepStatus(c)).toEqual([true, true, true, true, true]);
    expect(() => finishCreation(c)).not.toThrow();
    expect(c.mode).toBe("campaign");
  });

  it("успешное наследство с пустыми необязательными полями не блокирует шаг и завершение", () => {
    const c = readyCharacter();
    doubleAge(c);
    c.traits.ageLoss.strength = 1;
    c.traits.ageLoss.dexterity = 1;
    rollInheritance(c, dice(4, 4, 4, 4, 6, 6).random);
    expect(c.generation.inheritance.checked).toBe(true);
    expect(c.generation.inheritance.received).toBe(true);
    expect(c.generation.inheritance.owner).toBe("");
    expect(c.generation.inheritance.circumstances).toBe("");
    expect(codes(c, "origin")).toEqual([]);
    expect(creationIssues(c).map((issue) => issue.code)).not.toContain(
      "inheritance_details_required",
    );
    expect(creationStepStatus(c)).toEqual([true, true, true, true, true]);
    expect(() => finishCreation(c)).not.toThrow();
    expect(c.mode).toBe("campaign");
    expect(c.generation.inheritance.owner).toBe("");
    expect(c.generation.inheritance.circumstances).toBe("");
  });

  it("устаревший pending при полученном наследстве не блокирует шаг и завершение", () => {
    const c = readyCharacter();
    c.generation.inheritance.received = true;
    c.generation.inheritance.pending = "Устаревшее решение Рефери.";
    expect(codes(c, "origin")).not.toContain("inheritance_resolution_required");
    expect(creationIssues(c)).toEqual([]);
    expect(() => finishCreation(c)).not.toThrow();
    expect(c.mode).toBe("campaign");
  });

  it("pending без полученного наследства по-прежнему требует решение Рефери", () => {
    const c = readyCharacter();
    c.generation.inheritance.received = false;
    c.generation.inheritance.pending = "Требуется решение Рефери.";
    expect(creationIssues(c)).toContainEqual(
      expect.objectContaining({
        code: "inheritance_resolution_required",
        stage: "origin",
      }),
    );
    expect(() => finishCreation(c)).toThrow("Требуется решение Рефери.");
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


describe("Шаг 2: происхождение, возраст и удвоение", () => {
  it("все Черты 8 и обе пары 4 + 4: 26 лет, 60 месяцев, «Далее» доступно сразу, наследство не требуется", () => {
    const c = createCharacter();
    c.identity.name = "Искатель";
    const rng = dice();
    rollTraits(c, rng.random);
    rollOrigin(c, rng.random);
    rollCapital(c, rng.random);
    expect(c.generation.traitRolls.strength).toEqual([4, 4]);
    expect(c.traits.base.strength).toBe(8);
    expect(c.generation.originRoll).toEqual([4, 4]);
    expect(c.generation.ageRoll).toEqual([4, 4]);
    expect(c.generation.origin).toBe("common");
    expect(c.age).toBe(26);
    expect(c.generation.ageChoiceMade).toBe(false);
    expect(ageLossRequired(c)).toBe(0);
    expect(educationBudget(c).total).toBe(1800);
    expect(educationTerm(c)).toEqual({ months: 60, restDays: 0, deduction: 0 });
    expect(codes(c, "origin")).toEqual([]);
    expect(creationIssues(c).map((issue) => issue.code)).not.toContain(
      "inheritance_check_required",
    );
    expect(creationStepStatus(c)).toEqual([true, true, true, true, true]);
    expect(() => finishCreation(c)).not.toThrow();
  });

  it("выбранное «Знатное» и бросок возраста 4 + 4: 26 лет, 108 месяцев, одна пара костей, капитал всё ещё нужен", () => {
    const c = createCharacter();
    c.identity.name = "Искатель";
    rollTraits(c, () => 0.5);
    c.generation.origin = "noble";
    c.generation.originChosen = true;
    const rng = dice(4, 4);
    rollAge(c, rng.random);
    expect(rng.calls).toBe(2);
    expect(c.generation.originRoll).toBeNull();
    expect(c.generation.originChosen).toBe(true);
    expect(c.generation.origin).toBe("noble");
    expect(c.generation.ageRoll).toEqual([4, 4]);
    expect(c.generation.baseAge).toBe(26);
    expect(c.age).toBe(26);
    expect(originDetermined(c)).toBe(true);
    expect(ageDetermined(c)).toBe(true);
    expect(educationBudget(c).total).toBe(3240);
    expect(educationTerm(c)).toEqual({
      months: 108,
      restDays: 0,
      deduction: 0,
    });
    expect(codes(c, "origin")).toEqual([]);
    expect(codes(c, "equipment")).toEqual(["capital_roll_required"]);
    expect(creationIssues(c).map((issue) => issue.code)).toContain(
      "capital_roll_required",
    );
    expect(() => rollAge(c, () => 0.5)).toThrow("Возраст уже определён.");
  });

  it("удвоение 26 → 52: 96 месяцев, 2 потери и наследство; черновик с ageChoiceMade false продолжается после экспорта и импорта", () => {
    const c = readyCharacter();
    expect(c.generation.ageChoiceMade).toBe(false);
    doubleAge(c);
    expect(c.age).toBe(52);
    expect(c.generation.baseAge).toBe(26);
    expect(educationBudget(c).total).toBe(2880);
    expect(educationTerm(c)).toEqual({ months: 96, restDays: 0, deduction: 0 });
    expect(ageLossRequired(c)).toBe(2);
    expect(codes(c, "origin")).toEqual(
      expect.arrayContaining([
        "age_loss_unallocated",
        "inheritance_check_required",
      ]),
    );
    c.traits.ageLoss.strength = 1;
    c.traits.ageLoss.dexterity = 1;
    expect(codes(c, "origin")).toEqual(["inheritance_check_required"]);
    c.generation.inheritance.checked = true;
    c.generation.inheritance.age = c.age;
    expect(codes(c, "origin")).toEqual([]);
    expect(c.generation.ageChoiceMade).toBe(false);
    expect(creationStepStatus(c)).toEqual([true, true, true, true, true]);

    const text = exportCharacter(c);
    const imported = parseCharacterJson(text).character;
    expect(imported.generation.ageChoiceMade).toBe(false);
    expect(imported.age).toBe(52);
    expect(imported.generation.baseAge).toBe(26);
    expect(imported.generation.doubled).toBe(true);
    expect(educationTerm(imported)).toEqual({
      months: 96,
      restDays: 0,
      deduction: 0,
    });
    expect(codes(imported, "origin")).toEqual([]);
    expect(creationStepStatus(imported)).toEqual([true, true, true, true, true]);
    expect(() => finishCreation(imported)).not.toThrow();
    expect(imported.mode).toBe("campaign");

    const raw = JSON.parse(text) as {
      character: { generation: Record<string, unknown> };
    };
    delete raw.character.generation.ageChoiceMade;
    const legacy = parseCharacterJson(JSON.stringify(raw)).character;
    expect(legacy.generation.ageChoiceMade).toBe(false);
    expect(codes(legacy, "origin")).toEqual([]);
    expect(creationStepStatus(legacy)).toEqual([true, true, true, true, true]);
    expect(() => finishCreation(legacy)).not.toThrow();
  });

  it("60 лет и исходные физические Черты 2, 2, 3: снижается только Здоровье, остальные потери пропадают", () => {
    const c = createCharacter();
    c.identity.name = "Искатель";
    rollTraits(c, () => 0.5);
    c.traits.base.strength = 2;
    c.traits.base.dexterity = 2;
    c.traits.base.health = 3;
    c.generation.origin = "common";
    c.generation.originRoll = [4, 4];
    c.generation.ageRoll = [6, 6];
    c.generation.baseAge = 30;
    c.age = 30;
    doubleAge(c);
    expect(c.age).toBe(60);
    expect(ageRow(c.age)).toEqual({ months: 48, loss: 3 });
    expect(ageLossRequired(c)).toBe(1);

    c.traits.ageLoss.strength = 1;
    expect(codes(c, "origin")).toContain("age_loss_invalid");
    c.traits.ageLoss.strength = 0;
    c.traits.ageLoss.dexterity = 1;
    expect(codes(c, "origin")).toContain("age_loss_invalid");
    c.traits.ageLoss.dexterity = 0;

    c.traits.ageLoss.health = 1;
    expect(codes(c, "origin")).not.toContain("age_loss_invalid");
    expect(codes(c, "origin")).not.toContain("age_loss_unallocated");
    expect(ageLossRequired(c)).toBe(1);
    expect(permanentScores(c).health).toBe(2);
    c.generation.inheritance.checked = true;
    c.generation.inheritance.age = c.age;
    rollCapital(c, () => 0.5);
    expect(codes(c, "origin")).toEqual([]);
    expect(creationStepStatus(c)).toEqual([true, true, true, true, true]);
    expect(() => finishCreation(c)).not.toThrow();
  });

  it("старый черновик с 3 потерями вместо 2: ошибка остаётся, распределение не исправляется", () => {
    const c = readyCharacter();
    doubleAge(c);
    c.generation.inheritance.checked = true;
    c.generation.inheritance.age = c.age;
    c.traits.ageLoss.strength = 2;
    c.traits.ageLoss.health = 1;
    const before = structuredClone(c);
    expect(creationIssues(c)).toContainEqual(
      expect.objectContaining({ code: "age_loss_unallocated", stage: "origin" }),
    );
    expect(codes(c, "origin")).toEqual(["age_loss_unallocated"]);
    for (const stage of creationStages) creationStageIssues(c, stage);
    expect(() => finishCreation(c)).toThrow(
      "Распределите возрастные потери физических Черт.",
    );
    expect(c.traits.ageLoss).toEqual(before.traits.ageLoss);
    expect(c).toEqual(before);

    c.traits.ageLoss.health = 0;
    expect(codes(c, "origin")).toEqual([]);
    expect(() => finishCreation(c)).not.toThrow();
  });

  it("повторный бросок возраста и происхождения после удвоения запрещён", () => {
    const c = createCharacter();
    c.identity.name = "Искатель";
    rollTraits(c, () => 0.5);
    c.generation.baseAge = 26;
    c.age = 26;
    doubleAge(c);
    expect(() => rollOrigin(c, () => 0.5)).toThrow(
      "Возраст удвоен: повторный бросок недоступен.",
    );
    expect(() => rollAge(c, () => 0.5)).toThrow(
      "Возраст удвоен: повторный бросок недоступен.",
    );
    expect(c.generation.originRoll).toBeNull();
    expect(c.generation.ageRoll).toBeNull();
    expect(c.generation.doubled).toBe(true);
  });

  it("удвоение недоступно после выбора обучения и повторно", () => {
    const withCourse = readyCharacter();
    doubleAge(withCourse);
    expect(() => doubleAge(withCourse)).toThrow(
      "Возраст удваивают один раз до завершения создания.",
    );
    const course = readyCharacter();
    trained(course, "literacy", "Общий");
    expect(() => doubleAge(course)).toThrow(
      "Удвоение возраста недоступно после выбора обучения.",
    );
    expect(course.generation.doubled).toBe(false);
    expect(course.age).toBe(26);
    const strong = readyCharacter();
    setStrengthTraining(strong, 1);
    expect(() => doubleAge(strong)).toThrow(
      "Сначала отмените повышение Силы за счёт начального образования.",
    );
  });

  it("вычет unavailableDays уменьшает срок обучения, но сами данные не обнуляются", () => {
    const c = readyCharacter();
    expect(educationBudget(c).total).toBe(1800);
    expect(educationTerm(c)).toEqual({ months: 60, restDays: 0, deduction: 0 });
    c.generation.unavailableDays = 5520;
    expect(educationBudget(c).total).toBe(1680);
    expect(educationTerm(c)).toEqual({ months: 56, restDays: 0, deduction: 120 });
    c.generation.unavailableDays = 5510;
    expect(educationTerm(c)).toEqual({ months: 56, restDays: 10, deduction: 110 });
    c.generation.unavailableDays = 5520;
    expect(codes(c, "origin")).toEqual([]);
    expect(creationIssues(c)).toEqual([]);
    expect(() => finishCreation(c)).not.toThrow();
    expect(c.generation.unavailableDays).toBe(5520);
    expect(educationTerm(c)).toEqual({ months: 56, restDays: 0, deduction: 120 });
  });
});
