import { describe, it, expect } from "vitest";
import { blankTraits } from "../src/model/character";
import {
  ageLossRequired,
  ageRow,
  canRaiseWounds,
  coinCount,
  deprivationDamage,
  doubleAge,
  educationBudget,
  fatigueState,
  fmtDays,
  healthModifier,
  intellectMultiplier,
  modifiers,
  moneyValue,
  originFromRoll,
  payMoney,
  permanentScores,
  quality,
  raiseNaturalWounds,
  roll2d6,
  rollCapital,
  rollOrigin,
  rollTraits,
  strengthCategory,
  strengthTrainingCost,
  traitTrainingDays,
  weakened,
  woundFormula,
  woundLimit,
} from "../src/engine/core";
import {
  changeStrengthTraining,
  changeTrait,
  finishCreation,
  setStrengthTraining,
} from "../src/engine/character";
import { educationResult } from "../src/engine/education";
import {
  addWounds,
  healWounds,
  healthStatus,
  movement,
} from "../src/engine/equipment";
import { person, randomDice } from "./helpers";

describe("Честные независимые 2к6", () => {
  it("имеют треугольное распределение всех 36 равновероятных пар", () => {
    const counts = Array(13).fill(0);
    for (let a = 1; a <= 6; a++)
      for (let b = 1; b <= 6; b++) {
        const d = roll2d6(randomDice(a, b));
        expect(d).toEqual([a, b]);
        counts[a + b]++;
      }
    expect(counts.slice(2)).toEqual([1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1]);
  });
  it("сохраняют исходные броски отдельно и блокируют повторную генерацию", () => {
    const c = person();
    rollTraits(c, randomDice(1, 1, 6, 6));
    expect(c.traits.base.strength).toBe(2);
    expect(c.traits.base.dexterity).toBe(12);
    c.traits.permanent.strength = 1;
    expect(c.generation.traitRolls.strength).toEqual([1, 1]);
    expect(() => rollTraits(c)).toThrow();
  });
  it.each([
    [2, "Крайне низкое"],
    [4, "Низкое"],
    [9, "Обычное"],
    [11, "Высокое"],
    [12, "Выдающееся"],
  ])("характеристика %s", (n, label) => expect(quality(Number(n))).toBe(label));
});
describe("Происхождение, возраст и образование", () => {
  it.each([
    [2, "poor", 48],
    [5, "poor", 48],
    [6, "common", 60],
    [8, "common", 60],
    [9, "wealthy", 84],
    [11, "wealthy", 84],
    [12, "noble", 108],
  ])("происхождение %s", (roll, id, months) => {
    const c = person();
    c.generation.origin = originFromRoll(Number(roll));
    expect(c.generation.origin).toBe(id);
    expect(educationBudget(c).total).toBe(Number(months) * 30);
  });
  it.each([
    [20, 0, 0],
    [29, 0, 0],
    [30, 12, 0],
    [39, 12, 0],
    [40, 24, 1],
    [49, 24, 1],
    [50, 36, 2],
    [59, 36, 2],
    [60, 48, 3],
    [69, 48, 3],
  ])("возрастная строка %s", (age, months, loss) =>
    expect(ageRow(age)).toEqual({ months, loss }),
  );
  it("определяет крайние возрасты 20 и 30, удваивает только один раз", () => {
    const c = person();
    rollOrigin(c, randomDice(6, 6, 1, 1));
    expect(c.age).toBe(20);
    doubleAge(c);
    expect(c.age).toBe(40);
    expect(() => doubleAge(c)).toThrow();
    const d = person();
    rollOrigin(d, randomDice(1, 1, 6, 6));
    expect(d.age).toBe(30);
    doubleAge(d);
    expect(d.age).toBe(60);
  });
  it("не накапливает возрастные строки и не опускает Черту ниже 2", () => {
    const c = person();
    c.age = 52;
    c.traits.ageLoss.strength = 1;
    expect(ageLossRequired(c)).toBe(2);
    c.traits.base = blankTraits(2);
    expect(ageLossRequired(c)).toBe(0);
  });
  it("ограничивает образование реально прожитым учебным временем", () => {
    const c = person();
    c.age = 20;
    c.generation.origin = "noble";
    c.generation.unavailableDays = 4800;
    expect(educationBudget(c).total).toBe(240);
  });
  it.each([
    [2, 2],
    [3, 1.5],
    [4, 1.5],
    [5, 1],
    [9, 1],
    [10, 0.75],
    [11, 0.75],
    [12, 0.5],
  ])("множитель Ума %s", (mind, m) =>
    expect(intellectMultiplier(mind)).toBe(m),
  );
  it("нормализует учебный календарь 360/30 без округления дробных ранений", () => {
    expect(fmtDays(360 + 60 + 8)).toBe("1 год 2 месяца 8 дней");
    expect(fmtDays(0.5)).toBe("0,5 дня");
  });
});
describe("Исторические пределы, Ослабление и гибель", () => {
  it("проверяет минимум, максимум и Кенхельма", () => {
    expect(woundFormula(2, 2, 2)).toBe(2);
    expect(woundFormula(12, 12, 12)).toBe(5);
    expect(woundFormula(11, 9, 8)).toBe(4);
  });
  it("фиксирует предел при завершении и не пересчитывает его после изменения Черт", () => {
    const c = person();
    Object.assign(c.traits.base, { strength: 11, health: 9, dexterity: 8 });
    finishCreation(c);
    expect(woundLimit(c)).toBe(4);
    changeTrait(c, "strength", -8);
    expect(woundLimit(c)).toBe(4);
  });
  it("позволяет однократно поднять исходные 2 до 3 при сумме 73", () => {
    const c = person();
    c.mode = "campaign";
    c.vitals.initialWoundLimit = 2;
    Object.assign(c.traits.base, { strength: 5, health: 4, dexterity: 7 });
    expect(canRaiseWounds(c)).toBe(false);
    c.traits.temporary.strength = 10;
    expect(canRaiseWounds(c)).toBe(false);
    c.traits.permanent.strength = 1;
    expect(canRaiseWounds(c)).toBe(true);
    raiseNaturalWounds(c);
    expect(woundLimit(c)).toBe(3);
    expect(() => raiseNaturalWounds(c)).toThrow();
  });
  it("считает дробные ранения и Ослабление по текущему пределу", () => {
    const c = person();
    c.vitals.initialWoundLimit = 4;
    addWounds(c, 1.5);
    expect(weakened(c)).toBe(false);
    addWounds(c, 0.5);
    expect(weakened(c)).toBe(true);
    expect(healthStatus(c)).toBe("Ранен");
    c.vitals.woundAdjustment = -1;
    expect(woundLimit(c)).toBe(3);
    expect(weakened(c)).toBe(true);
  });
  it("не ослабляет нераненое существо с пределом 1", () => {
    const c = person();
    c.vitals.initialWoundLimit = 1;
    expect(weakened(c)).toBe(false);
    addWounds(c, 0.25);
    expect(weakened(c)).toBe(true);
  });
  it("достижение и превышение предела означают смерть, обычное лечение не воскрешает", () => {
    for (const wounds of [4, 4.5, 8]) {
      const c = person();
      c.vitals.initialWoundLimit = 4;
      addWounds(c, wounds);
      expect(healthStatus(c)).toBe("Погиб");
      expect(() => healWounds(c, 1)).toThrow();
    }
  });
  it("складывает штрафы Усталости и Ослабления, берёт худшую скорость", () => {
    const c = person();
    c.vitals.initialWoundLimit = 4;
    c.vitals.wounds = 2;
    c.vitals.fatigue = "exhausted";
    expect(modifiers(c).physical).toBe(-4);
    expect(modifiers(c).speed).toBe(0.25);
    expect(modifiers(c).defense).toBe(0);
  });
  it.each([
    [2, -2],
    [4, -1],
    [9, 0],
    [11, 1],
    [12, 2],
    [15, null],
  ])("поправка Здоровья %s", (h, m) => expect(healthModifier(h)).toBe(m));
  it.each([
    [2, 60],
    [4, 60],
    [5, 90],
    [7, 180],
    [9, 360],
    [11, 720],
    [12, null],
  ])("срок упражнений при Силе %s", (s, d) =>
    expect(traitTrainingDays(s)).toBe(d),
  );
  it("считает лишения независимо и удваивает сроки половинной нормы", () => {
    const c = person();
    c.vitals.foodRate = "none";
    c.vitals.foodLackHours = 72;
    expect(fatigueState(c)).toBe(1);
    c.vitals.waterRate = "half";
    c.vitals.waterLackHours = 96;
    expect(fatigueState(c)).toBe(2);
    expect(deprivationDamage(168, "food", "none")).toBe(1);
    expect(deprivationDamage(335, "food", "half")).toBe(0);
    expect(deprivationDamage(336, "food", "half")).toBe(1);
  });
});
describe("Повышение Силы за счёт начального образования", () => {
  it("пример книги 5→7 за 6 месяцев влияет на предел ранений и Вместимость", () => {
    const c = person();
    Object.assign(c.traits.base, { strength: 5, health: 5, dexterity: 5 });
    c.generation.origin = "common";
    expect(woundLimit(c)).toBe(2);
    expect(movement(c).capacity).toBe(9);
    setStrengthTraining(c, 2);
    expect(c.generation.strengthTraining).toEqual({ levels: 2, days: 180 });
    expect(strengthTrainingCost(c)).toBe(180);
    expect(permanentScores(c).strength).toBe(7);
    expect(woundLimit(c)).toBe(3);
    expect(movement(c).capacity).toBe(11);
    const edu = educationResult(c);
    expect(edu.strengthTrainingDays).toBe(180);
    expect(edu.spent).toBe(180);
    expect(edu.remaining).toBe(educationBudget(c).total - 180);
    finishCreation(c);
    expect(c.vitals.initialWoundLimit).toBe(3);
    expect(() => changeStrengthTraining(c, 1)).toThrow();
    expect(() => setStrengthTraining(c, 0)).toThrow();
  });
  it("соблюдает границы 2–12 и отмену повышений", () => {
    const c = person();
    c.traits.base.strength = 2;
    setStrengthTraining(c, 10);
    expect(c.generation.strengthTraining).toEqual({
      levels: 10,
      days: 2160,
    });
    expect(permanentScores(c).strength).toBe(12);
    expect(() => changeStrengthTraining(c, 1)).toThrow();
    changeStrengthTraining(c, -10);
    expect(c.generation.strengthTraining).toBeUndefined();
    expect(permanentScores(c).strength).toBe(2);
    const maxed = person();
    maxed.traits.base.strength = 12;
    expect(() => changeStrengthTraining(maxed, 1)).toThrow();
    expect(() => changeStrengthTraining(maxed, -1)).toThrow();
    expect(() => setStrengthTraining(person(), -1)).toThrow();
  });
  it("запрещает повышение Силы при удвоенном возрасте и после завершения", () => {
    const c = person();
    setStrengthTraining(c, 1);
    expect(() => doubleAge(c)).toThrow(/Отмените|отмените/);
    c.generation.doubled = true;
    expect(() => changeStrengthTraining(c, 1)).toThrow(/удвоен/);
    changeStrengthTraining(c, -1);
    expect(c.generation.strengthTraining).toBeUndefined();
  });
});

describe("Физические монеты и целочисленная оплата", () => {
  it("вычитает точную сумму и не делает самопроизвольной конвертации", () => {
    const coins = { gold: 2, silver: 20, bronze: 12 };
    payMoney(coins, 102);
    expect(coins).toEqual({ gold: 2, silver: 19, bronze: 10 });
    expect(coinCount(coins)).toBe(31);
    expect(moneyValue(coins)).toBe(21910);
  });
  it("разменивает только необходимые монеты", () => {
    const coins = { gold: 1, silver: 0, bronze: 0 };
    payMoney(coins, 150);
    expect(coins).toEqual({ gold: 0, silver: 98, bronze: 50 });
  });
  it("не разрешает отрицательный баланс", () => {
    const coins = { gold: 0, silver: 1, bronze: 0 };
    expect(() => payMoney(coins, 101)).toThrow();
    expect(coins.silver).toBe(1);
    payMoney(coins, 100);
    expect(moneyValue(coins)).toBe(0);
  });
  it("капитал 2к6 × 10 определяется один раз", () => {
    const c = person();
    rollCapital(c, randomDice(1, 6));
    expect(c.money.silver).toBe(70);
    expect(() => rollCapital(c)).toThrow();
  });
  it.each([
    [4, 0],
    [5, 1],
    [9, 1],
    [10, 2],
  ])("категория Силы %s", (s, cat) => expect(strengthCategory(s)).toBe(cat));
});
