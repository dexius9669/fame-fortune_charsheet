import { formatDuration, numberText } from "../presentation/text";
import { naturalMaterialTraitModifiers } from "./natural-materials";
import {
  origins,
  physicalTraits,
  traits,
  type Character,
  type Coins,
  type Dice,
  type Item,
  type Origin,
  type Trait,
} from "../model/character";

export type Random = () => number;
export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
export const plus = (n: number) => `${n > 0 ? "+" : ""}${numberText(n)}`;
export function die(random: Random = Math.random): number {
  const r = random();
  if (!Number.isFinite(r) || r < 0 || r >= 1)
    throw new Error("Источник случайности должен возвращать число от 0 до 1.");
  return Math.floor(r * 6) + 1;
}
export function roll2d6(random: Random = Math.random): Dice {
  return [die(random), die(random)];
}
/** Declared traits with a stored 2d6 result, in the XVIII order; foreign keys are ignored. */
export function rolledTraits(c: Character): Trait[] {
  return traits.filter((t) => !!c.generation.traitRolls[t]);
}
/** Declared traits without a stored 2d6 result, in the XVIII order. */
export function missingTraits(c: Character): Trait[] {
  return traits.filter((t) => !c.generation.traitRolls[t]);
}
export function rollTraits(c: Character, random: Random = Math.random) {
  if (rolledTraits(c).length)
    throw new Error(
      "Черты уже определены. Для исключения используйте ручной ввод с решением Рефери.",
    );
  for (const t of traits) {
    const result = roll2d6(random);
    c.generation.traitRolls[t] = result;
    c.traits.base[t] = sum(result);
  }
}
export function quality(value: number) {
  return value <= 2
    ? "Крайне низкое"
    : value <= 4
      ? "Низкое"
      : value <= 9
        ? "Обычное"
        : value <= 11
          ? "Высокое"
          : "Выдающееся";
}
/** Оценка Черты с согласованием по роду: Сила — высокая, Ум — высокий, Здоровье — высокое. */
export function qualityLabel(trait: Trait, value: number) {
  const base = quality(value);
  if (base === "Выдающееся")
    return trait === "mind"
      ? "Выдающийся"
      : trait === "health"
        ? "Выдающееся"
        : "Выдающаяся";
  if (trait === "health") return base;
  if (trait === "mind")
    return base.endsWith("кое")
      ? `${base.slice(0, -3)}кий`
      : `${base.slice(0, -2)}ый`;
  return base.replace(/ое$/, "ая");
}
export function originFromRoll(total: number): Origin {
  return total <= 5
    ? "poor"
    : total <= 8
      ? "common"
      : total <= 11
        ? "wealthy"
        : "noble";
}
export function rollOrigin(c: Character, random: Random = Math.random) {
  if (c.generation.originRoll || c.generation.ageRoll)
    throw new Error("Происхождение и возраст уже определены.");
  if (c.generation.doubled)
    throw new Error("Возраст удвоен: повторный бросок недоступен.");
  c.generation.originRoll = roll2d6(random);
  c.generation.origin = originFromRoll(sum(c.generation.originRoll));
  c.generation.ageRoll = roll2d6(random);
  c.generation.baseAge = sum(c.generation.ageRoll) + 18;
  c.age = c.generation.baseAge;
}
/** Age is known: rolled, or set by the referee in manual creation mode. */
export function ageDetermined(c: Character) {
  return c.generation.ageRoll !== null || c.generation.manual;
}
/** Origin is known: rolled, picked from the list, or set by the referee in manual creation mode. */
export function originDetermined(c: Character) {
  return (
    c.generation.originRoll !== null ||
    c.generation.originChosen ||
    c.generation.manual
  );
}
export const educationReadinessHint =
  "Сначала определите происхождение и возраст на шаге 2.";
/**
 * Creation education budget may be spent only when age and origin are known:
 * manual referee mode, or determined by roll/choice. Campaign education is unaffected.
 */
export function creationEducationReady(c: Character) {
  return (
    c.mode !== "creation" ||
    c.generation.manual ||
    (ageDetermined(c) && originDetermined(c))
  );
}
/** Creation age is fixed once the inheritance check has recorded its result. */
export function creationAgeLocked(c: Character) {
  return c.mode === "creation" && c.generation.inheritance.checked;
}
export const ageLockedHint = "Возраст зафиксирован после проверки наследства.";
/** Manual creation age edits baseAge and derives current age from doubling. */
export function setCreationAge(c: Character, baseAge: number) {
  if (c.mode !== "creation")
    throw new Error(
      "Ручная правка возраста в генераторе доступна только при создании.",
    );
  if (creationAgeLocked(c)) throw new Error(ageLockedHint);
  if (!Number.isFinite(baseAge) || baseAge < 0)
    throw new Error("Укажите неотрицательный возраст.");
  c.generation.baseAge = baseAge;
  c.age = c.generation.doubled ? baseAge * 2 : baseAge;
}
export function inheritanceAgeMismatch(c: Character) {
  return (
    c.mode === "creation" &&
    c.generation.doubled &&
    c.generation.inheritance.checked &&
    c.age !== c.generation.inheritance.age
  );
}
export function inheritanceAgeMismatchMessage(c: Character) {
  return `Возраст при проверке наследства: ${c.generation.inheritance.age}; текущий возраст: ${c.age}.`;
}
/** Restore the age recorded by the inheritance check without touching rewards. */
export function restoreInheritanceAge(c: Character) {
  if (!c.generation.inheritance.checked)
    throw new Error("Наследство ещё не проверено.");
  const age = c.generation.inheritance.age;
  c.age = age;
  c.generation.baseAge = c.generation.doubled ? age / 2 : age;
}
export function rollAge(c: Character, random: Random = Math.random) {
  if (c.generation.ageRoll) throw new Error("Возраст уже определён.");
  if (c.generation.doubled)
    throw new Error("Возраст удвоен: повторный бросок недоступен.");
  c.generation.ageRoll = roll2d6(random);
  c.generation.baseAge = sum(c.generation.ageRoll) + 18;
  c.age = c.generation.baseAge;
}
export function doubleAge(c: Character) {
  if (c.mode !== "creation" || c.generation.doubled)
    throw new Error("Возраст удваивают один раз до завершения создания.");
  if ((c.generation.strengthTraining?.levels ?? 0) > 0)
    throw new Error(
      "Сначала отмените повышение Силы за счёт начального образования.",
    );
  if (c.education.length > 0)
    throw new Error("Удвоение возраста недоступно после выбора обучения.");
  c.generation.doubled = true;
  c.age = c.generation.baseAge * 2;
}
export function strengthTrainingStart(c: Character) {
  return (
    c.traits.base.strength +
    c.traits.permanent.strength -
    c.traits.ageLoss.strength
  );
}
export function strengthTrainingLevels(c: Character) {
  return c.generation.strengthTraining?.levels ?? 0;
}
export function strengthTrainingCostFor(
  start: number,
  levels: number,
): number | null {
  if (!Number.isInteger(levels) || levels < 0) return null;
  if (levels === 0) return 0;
  if (!Number.isFinite(start) || !Number.isInteger(start) || start < 2 || start > 12)
    return null;
  let strength = start,
    days = 0;
  for (let i = 0; i < levels; i++) {
    const cost = traitTrainingDays(strength);
    if (cost === null) return null;
    days += cost;
    strength++;
  }
  return days;
}
export function strengthTrainingCost(c: Character): number | null {
  return strengthTrainingCostFor(
    strengthTrainingStart(c),
    strengthTrainingLevels(c),
  );
}
export function strengthTrainingDays(c: Character) {
  const stored = c.generation.strengthTraining;
  if (c.mode !== "creation" && stored && stored.levels > 0) {
    if (stored.days > 0) return stored.days;
    if (stored.startStrength !== undefined)
      return strengthTrainingCostFor(stored.startStrength, stored.levels) ?? 0;
  }
  return strengthTrainingCost(c) ?? 0;
}
export function ageRow(age: number) {
  if (age < 20 || age >= 70) return null;
  const decades = Math.floor((age - 20) / 10);
  return { months: decades * 12, loss: Math.max(0, decades - 1) };
}
export function ageLossRequired(c: Character) {
  const row = ageRow(c.age);
  const possible = sum(
    physicalTraits.map((t) =>
      Math.max(0, c.traits.base[t] + c.traits.permanent[t] - 2),
    ),
  );
  return Math.min(
    row?.loss ?? sum(physicalTraits.map((t) => c.traits.ageLoss[t])),
    possible,
  );
}
/** Valid age-loss allocation for the one-time inheritance check and its guards. */
export function ageLossAllocationValid(c: Character) {
  return (
    sum(physicalTraits.map((t) => c.traits.ageLoss[t])) ===
      ageLossRequired(c) &&
    physicalTraits.every(
      (t) =>
        c.traits.ageLoss[t] >= 0 &&
        c.traits.base[t] + c.traits.permanent[t] - c.traits.ageLoss[t] >= 2,
    )
  );
}
export function educationBudget(c: Character) {
  const social = origins[c.generation.origin].months * 30;
  const ageBonus = (ageRow(c.age)?.months ?? 0) * 30;
  const lifetime = Math.max(
    0,
    (c.age - 6) * 360 - c.generation.unavailableDays,
  );
  return {
    social,
    ageBonus,
    lifetime,
    total: Math.min(social + ageBonus, lifetime),
  };
}
/** Display term: whole months of education and the days removed by unavailableDays. */
export function educationTerm(c: Character) {
  const budget = educationBudget(c);
  const months = Math.floor(budget.total / 30);
  const restDays = budget.total - months * 30;
  const deduction =
    Math.min(
      budget.social + budget.ageBonus,
      Math.max(0, (c.age - 6) * 360),
    ) - budget.total;
  return { months, restDays, deduction };
}
export function permanentScores(c: Character): Record<Trait, number> {
  const result = Object.fromEntries(
    traits.map((t) => [
      t,
      c.traits.base[t] + c.traits.permanent[t] - c.traits.ageLoss[t],
    ]),
  ) as Record<Trait, number>;
  // Initial education may raise Strength before derived stats are calculated.
  result.strength += strengthTrainingLevels(c);
  return result;
}
export function baseScores(c: Character): Record<Trait, number> {
  const p = permanentScores(c);
  return Object.fromEntries(
    traits.map((t) => [t, p[t] + c.traits.temporary[t]]),
  ) as Record<Trait, number>;
}
/** A worn magical item that can supply temporary or passive properties. */
export function isActiveEnchantedItem(x: Item): boolean {
  return (
    x.location === "self" &&
    x.status === "owned" &&
    x.quantity > 0 &&
    x.equipped &&
    x.magic.enchanted
  );
}
/** Caster-only item properties require the sorcery art (including creation education). */
export function hasSorcery(c: Character): boolean {
  return (
    c.magic.arts.some((x) => x.id === "sorcery") ||
    (c.mode === "creation" &&
      c.education.some((x) => x.courseId === "sorcery" && x.completed))
  );
}
function effectiveScoresCore(
  c: Character,
  includeNaturalMaterials: boolean,
): Record<Trait, number> {
  const result = baseScores(c),
    items = c.items.filter(isActiveEnchantedItem);
  const has = (name: string) => items.some((x) => x.magic.effectId === name);
  const activated = (name: string, mode: string) =>
    items.some((x) => x.magic.effectId === name && x.magic.activeMode === mode);
  const blood = has("Кровь");
  if (has("Пепел") || blood) result.strength = Math.ceil(result.strength * 1.2);
  if (blood) {
    result.dexterity = Math.ceil(result.dexterity * 1.2);
    result.health = Math.ceil(result.health * 1.2);
    result.mind = Math.max(2, result.mind - 1);
  }
  if (has("Ворон")) result.mind = Math.ceil(result.mind * 1.2);
  if (activated("Бык", "strength")) result.strength *= 2;
  if (activated("Изумруд", "mind")) result.mind *= 2;
  if (includeNaturalMaterials) {
    const material = naturalMaterialTraitModifiers(c, permanentScores(c));
    for (const t of traits) result[t] += material[t];
  }
  if (activated("Жёлтый", "yellow") && hasSorcery(c))
    for (const t of traits) result[t] = Math.max(12, result[t]);
  return result;
}
export function effectiveScores(c: Character): Record<Trait, number> {
  return effectiveScoresCore(c, true);
}
/** Derived limits ignore temporary natural-material trait bonuses. */
export function effectiveScoresWithoutNaturalMaterials(
  c: Character,
): Record<Trait, number> {
  return effectiveScoresCore(c, false);
}
export function scores(c: Character): Record<Trait, number> {
  return effectiveScores(c);
}
export function activeYellow(c: Character) {
  return (
    hasSorcery(c) &&
    c.items.some(
      (x) =>
        isActiveEnchantedItem(x) &&
        x.magic.effectId === "Жёлтый" &&
        x.magic.activeMode === "yellow",
    )
  );
}
export function strengthCategory(strength: number) {
  return strength < 5 ? 0 : strength < 10 ? 1 : 2;
}
export const strengthNames = ["Слабый", "Средний", "Сильный"];
export function woundFormula(
  strength: number,
  health: number,
  dexterity: number,
) {
  return Math.max(
    2,
    Math.ceil((6 * strength + 4 * health + 3 * dexterity) / 36),
  );
}
export function woundLimit(c: Character) {
  const t = permanentScores(c);
  const current = effectiveScoresWithoutNaturalMaterials(c);
  const initial = activeYellow(c)
    ? woundFormula(current.strength, current.health, current.dexterity)
    : (c.vitals.initialWoundLimit ??
      woundFormula(t.strength, t.health, t.dexterity));
  return Math.max(
    0,
    initial +
      (c.vitals.naturalRaised && !activeYellow(c) ? 1 : 0) +
      c.vitals.woundAdjustment,
  );
}
export function canRaiseWounds(c: Character) {
  const t = permanentScores(c);
  return (
    c.mode === "campaign" &&
    c.vitals.initialWoundLimit === 2 &&
    !c.vitals.naturalRaised &&
    6 * t.strength + 4 * t.health + 3 * t.dexterity >= 73
  );
}
export function raiseNaturalWounds(c: Character) {
  if (!canRaiseWounds(c))
    throw new Error(
      "Естественное повышение доступно однократно: исходный предел 2 и взвешенная сумма постоянных физических Черт не ниже 73.",
    );
  c.vitals.naturalRaised = true;
}
export function weakened(c: Character) {
  const limit = woundLimit(c);
  return c.vitals.wounds > 0 && limit - c.vitals.wounds <= Math.ceil(limit / 3);
}
/** An active condition of kind berserk; the only source of truth for Ярость. */
export function berserkActive(c: Character) {
  return c.vitals.conditions.some((x) => x.active && x.kind === "berserk");
}
/**
 * Действующее Ослабление: ранения достигли порога, и Ярость его не снимает.
 * Сводка и строка состояния показывают ограничение только при true.
 */
export function weakenedActive(c: Character) {
  return weakened(c) && !berserkActive(c);
}
export function traitTrainingDays(strength: number) {
  return strength < 5
    ? 60
    : strength < 7
      ? 90
      : strength < 9
        ? 180
        : strength < 11
          ? 360
          : strength < 12
            ? 720
            : null;
}
export function intellectMultiplier(mind: number) {
  return mind <= 2
    ? 2
    : mind <= 4
      ? 1.5
      : mind <= 9
        ? 1
        : mind <= 11
          ? 0.75
          : 0.5;
}
export function initialStrainLimit(mind: number) {
  return mind < 10 ? 0 : mind < 11 ? 3 : mind < 12 ? 4 : 5;
}
export function healthModifier(health: number) {
  return health > 12
    ? null
    : health <= 2
      ? -2
      : health <= 4
        ? -1
        : health <= 9
          ? 0
          : health <= 11
            ? 1
            : 2;
}
export const fmtDays = formatDuration;
export function moneyValue(coins: Coins) {
  return coins.gold * 10000 + coins.silver * 100 + coins.bronze;
}
export function coinCount(coins: Coins) {
  return coins.gold + coins.silver + coins.bronze;
}
export function formatMoney(value: number) {
  if (!Number.isFinite(value)) return "Не определена";
  const gold = Math.floor(value / 10000),
    silver = Math.floor((value % 10000) / 100),
    bronze = value % 100;
  return (
    [
      gold ? `${gold} зол.` : "",
      silver ? `${silver} сер.` : "",
      bronze ? `${bronze} бронз.` : "",
    ]
      .filter(Boolean)
      .join(" ") || "0 сер."
  );
}
export function creditMoney(coins: Coins, value: number) {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error("Сумма должна быть целым числом бронзовых монет.");
  // An explicit receipt adds the denomination of the receipt, never normalizes existing coins.
  if (value % 10000 === 0) coins.gold += value / 10000;
  else if (value % 100 === 0) coins.silver += value / 100;
  else coins.bronze += value;
}
/** Поступление бронзовых монет ровно в том номинале, в каком их получили. */
export function creditBronze(coins: Coins, value: number) {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error("Сумма должна быть целым числом бронзовых монет.");
  coins.bronze += value;
}
export function payMoney(coins: Coins, cost: number) {
  if (!Number.isSafeInteger(cost) || cost < 0)
    throw new Error("Некорректная цена.");
  if (moneyValue(coins) < cost)
    throw new Error("Недостаточно денег для покупки.");
  let due = cost;
  const bronze = Math.min(coins.bronze, due);
  coins.bronze -= bronze;
  due -= bronze;
  const silver = Math.min(coins.silver, Math.ceil(due / 100));
  coins.silver -= silver;
  due -= silver * 100;
  if (due > 0) {
    const gold = Math.ceil(due / 10000);
    coins.gold -= gold;
    due -= gold * 10000;
  }
  if (due < 0) {
    const change = -due;
    coins.silver += Math.floor(change / 100);
    coins.bronze += change % 100;
  }
}
export function rollCapital(c: Character, random: Random = Math.random) {
  if (c.generation.capitalRoll)
    throw new Error("Начальный капитал уже определён.");
  const result = roll2d6(random);
  c.generation.capitalRoll = result;
  c.money.silver += sum(result) * 10;
}
export function fatigueState(c: Character) {
  const deprivation = (
    hours: number,
    rate: string,
    first: number,
    second: number,
    lastFactor: number,
  ) => {
    const factor = rate === "half" ? 2 : rate === "full" ? lastFactor : 1;
    return hours >= second * factor ? 2 : hours >= first * factor ? 1 : 0;
  };
  return Math.max(
    c.vitals.fatigue === "exhausted" ? 2 : c.vitals.fatigue === "tired" ? 1 : 0,
    deprivation(
      c.vitals.foodLackHours,
      c.vitals.foodRate,
      72,
      144,
      c.vitals.foodFactor,
    ),
    deprivation(
      c.vitals.waterLackHours,
      c.vitals.waterRate,
      24,
      48,
      c.vitals.waterFactor,
    ),
  );
}
export function modifiers(c: Character) {
  const grouped = new Map<string, Character["vitals"]["conditions"][number]>();
  for (const entry of c.vitals.conditions.filter((x) => x.active)) {
    const key = entry.kind + ":" + entry.name,
      previous = grouped.get(key);
    if (!previous) grouped.set(key, { ...entry });
    else {
      for (const field of ["action", "physical", "ranged", "defense"] as const)
        previous[field] = Math.min(previous[field], entry[field]);
      previous.speed = Math.min(previous.speed, entry.speed);
      previous.blocksMagic = previous.blocksMagic || entry.blocksMagic;
    }
  }
  const active = [...grouped.values()];
  const weak = weakenedActive(c) ? -2 : 0,
    fatigue = -fatigueState(c);
  return {
    weak,
    fatigue,
    action: weak + sum(active.map((x) => x.action)),
    physical: weak + fatigue + sum(active.map((x) => x.action + x.physical)),
    ranged: sum(active.map((x) => x.ranged)),
    defense: sum(active.map((x) => x.defense)),
    speed: Math.min(
      c.combat.paralyzed ? 0 : 1,
      weakenedActive(c) ? 0.5 : 1,
      fatigue === -2 ? 0.25 : fatigue === -1 ? 0.5 : 1,
      ...active.map((x) => x.speed),
    ),
    blocksMagic: c.combat.paralyzed || active.some((x) => x.blocksMagic),
  };
}
