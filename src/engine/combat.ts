import type { Character, Item } from "../model/character";
import type { Gear } from "../data";
import { berserkActive, modifiers, strengthCategory, scores } from "./core";
import { activeItems, itemDefinition } from "./equipment/items";
import { campaignEducation } from "./education";
import { dedicatedWeaponBonus } from "./magic/inscription";

export type RangeZone = "close" | "medium" | "far";
export type DedicationContext = "base" | "favored" | "other";
export interface AttackProfileOptions {
  targetArmor?: "light" | "medium" | "heavy" | "superheavy" | null;
  dedication?: DedicationContext;
}
export type DefenseContext =
  | "melee"
  | "heavy"
  | "ranged"
  | "piercing-close"
  | "special-piercing";
export interface WeaponContextOptions {
  item?: Item;
  throwing?: boolean;
  range?: RangeZone;
  targetArmor?: "light" | "medium" | "heavy" | "superheavy" | null;
  twoHands?: boolean;
}
export function weaponHoldsTwoHands(d: Gear, item?: Item) {
  return !!d.twoHanded || item?.hands === "two";
}
/**
 * "Counts as heavy" applies only to penetration/БЗ contests. It never changes
 * the weapon's category for the Strength penalty (mace and bastard stay grade 1).
 */
export function countsAsHeavyMelee(
  d: Gear,
  options: WeaponContextOptions = {},
) {
  if (d.category !== "weapon") return false;
  const throwing = options.throwing ?? false;
  if (d.ranged || throwing) return false;
  const twoHands = options.twoHands ?? weaponHoldsTwoHands(d, options.item);
  if ((d.grade ?? 0) >= 2) return true;
  if (d.heavyWhenTwoHands && twoHands) return true;
  return (
    d.heavyVsArmor === "superheavy" && options.targetArmor === "superheavy"
  );
}
export function isPiercingRanged(
  d: Gear,
  options: WeaponContextOptions = {},
) {
  return (
    d.category === "weapon" &&
    !!d.ranged &&
    !(options.throwing ?? false) &&
    !!d.piercing
  );
}
export function weaponDefenseContext(
  d: Gear,
  options: WeaponContextOptions = {},
): DefenseContext {
  if (isPiercingRanged(d, options))
    return (options.range ?? "close") === "close"
      ? "piercing-close"
      : "ranged";
  if (countsAsHeavyMelee(d, options)) return "heavy";
  if (d.ranged || options.throwing) return "ranged";
  return "melee";
}
export function attackProfile(
  c: Character,
  item: Item,
  throwing = false,
  range: RangeZone = "close",
  options: AttackProfileOptions = {},
) {
  const d = itemDefinition(item),
    training = campaignEducation(c).weaponModifiers;
  // Javelins are the only weapon whose training id already includes the
  // throwing prefix. Normalize so a thrown javelin uses the throwing course
  // and an untrained melee javelin stays at -1.
  const rawTraining = d.training ?? "";
  const throwingSkill = rawTraining.startsWith("throw-")
    ? rawTraining
    : "throw-" + rawTraining;
  const meleeSkill = rawTraining.startsWith("throw-")
    ? rawTraining.slice(6)
    : rawTraining;
  const twoHands = weaponHoldsTwoHands(d, item);
  const skill = throwing
    ? throwingSkill
    : d.heavyWhenTwoHands && twoHands
      ? "greatsword"
      : meleeSkill || "unarmed";
  const trained = training[skill] ?? -1;
  // Conditional "counts as heavy" never changes the category or Strength penalty.
  const strengthPenalty = -Math.max(
    0,
    (d.grade ?? 0) - strengthCategory(scores(c).strength),
  );
  const helmet =
    (d.ranged || throwing) &&
    c.combat.closedHelmet &&
    activeItems(c).some(
      (x) =>
        (itemDefinition(x).defense ?? 0) >= 3 &&
        itemDefinition(x).category === "armor",
    )
      ? -1
      : 0;
  const enchanted = item.magic.enchanted;
  const magic = enchanted ? Math.max(0, item.magic.attack) : 0,
    baseB = enchanted ? item.magic.B : 0,
    state = modifiers(c);
  const ranged = d.ranged || throwing;
  const rangePenalty = ranged
    ? range === "medium"
      ? -1
      : range === "far"
        ? -2
        : 0
    : 0;
  const mod =
    trained +
    strengthPenalty +
    magic +
    state.physical +
    (ranged ? state.ranged : 0) +
    helmet +
    rangePenalty;
  const berserk = berserkActive(c);
  const rangeText =
    !ranged || range === "close"
      ? "ближняя"
      : range === "medium"
        ? "средняя (−1)"
        : "предельная (−2)";
  const dedicated =
    !!item.magic.dedicationTarget?.trim() && baseB > 0;
  const dedication = options.dedication ?? "base";
  const woundsB =
    dedicated && dedication !== "base"
      ? dedicatedWeaponBonus(baseB, dedication === "favored")
      : baseB;
  return {
    skill,
    training: trained,
    strengthPenalty,
    heavy: countsAsHeavyMelee(d, {
      throwing,
      twoHands,
      targetArmor: options.targetArmor,
    }),
    piercing: isPiercingRanged(d, { throwing }),
    defenseContext: weaponDefenseContext(d, {
      throwing,
      range,
      twoHands,
      targetArmor: options.targetArmor,
    }),
    helmet,
    magic,
    rangePenalty,
    modifier: mod,
    wounds:
      d.id === "club" || d.id === "staff"
        ? 0
        : (berserk && !d.ranged && !throwing ? 2 : 1) + woundsB,
    dedication: {
      dedicated,
      context: dedication,
      baseB,
      favored: dedicated ? dedicatedWeaponBonus(baseB, true) : 0,
      other: dedicated ? dedicatedWeaponBonus(baseB, false) : 0,
    },
    canAttack:
      !c.combat.blind && !c.combat.paralyzed && !item.magic.profilePending,
    advantages: trained === 1 && strengthPenalty === 0,
    detail: `Владение ${trained}; сила ${strengthPenalty}; магия ${magic}; состояние ${state.physical}; закрытый шлем ${helmet}; дистанция ${rangeText} (${rangePenalty}). Б ${woundsB} прибавляется к ранениям.`,
  };
}

/** Modes belong to one physical weapon, never to the entire character. */
export interface WeaponRangeProfile {
  zone: RangeZone;
  /** Дальность в метрах из каталога: ближняя, средняя, предельная. */
  meters: number | null;
  penalty: number;
  modifier: number;
  defenseContext: DefenseContext;
}
/** Три значения БА одной дистанции оружия: метры, поправка, итог и защита цели. */
export function weaponRangeProfiles(
  c: Character,
  item: Item,
  throwing: boolean,
  options: AttackProfileOptions = {},
): WeaponRangeProfile[] {
  const meters = itemDefinition(item).ranges ?? [];
  return (["close", "medium", "far"] as RangeZone[]).map((zone, index) => {
    const profile = attackProfile(c, item, throwing, zone, options);
    return {
      zone,
      meters: meters[index] ?? null,
      penalty: profile.rangePenalty,
      modifier: profile.modifier,
      defenseContext: profile.defenseContext,
    };
  });
}
export function weaponUse(
  c: Character,
  item: Item,
  options: AttackProfileOptions = {},
) {
  const d = itemDefinition(item),
    throwable = !d.ranged && !!d.ranges?.length;
  const training = campaignEducation(c).weaponModifiers;
  const raw = d.training ?? "",
    thrown = raw.startsWith("throw-") ? raw : "throw-" + raw,
    melee = raw.startsWith("throw-") ? raw.slice(6) : raw;
  const preferred =
    raw.startsWith("throw-") ||
    (training[thrown] ?? -1) > (training[melee] ?? -1)
      ? "throw"
      : "melee";
  const mode = d.ranged
    ? "ranged"
    : throwable
      ? (c.combat.weaponModes?.[item.id] ?? preferred)
      : "melee";
  const range = c.combat.weaponRanges?.[item.id] ?? "close";
  return {
    mode,
    range,
    throwable,
    ranged: mode !== "melee",
    // Сохранённая дистанция — только предпочтение: основной БА от неё не зависит.
    profile: attackProfile(c, item, mode === "throw", "close", options),
    rangeProfiles: weaponRangeProfiles(c, item, mode === "throw", options),
  };
}
export function setWeaponMode(
  c: Character,
  id: string,
  mode: "melee" | "throw",
) {
  const item = c.items.find(
    (x) =>
      x.id === id &&
      x.quantity > 0 &&
      x.status === "owned" &&
      x.location === "self",
  );
  if (!item || !weaponUse(c, item).throwable)
    throw new Error("У этого оружия нет отдельного применения метанием.");
  c.combat.weaponModes ??= {};
  c.combat.weaponModes[id] = mode;
}
export function setWeaponRange(c: Character, id: string, range: RangeZone) {
  if (!["close", "medium", "far"].includes(range))
    throw new Error("Выберите допустимую дистанцию.");
  const item = c.items.find(
    (x) =>
      x.id === id &&
      x.quantity > 0 &&
      x.status === "owned" &&
      x.location === "self",
  );
  if (!item || !weaponUse(c, item).ranged)
    throw new Error("Для ближнего боя дистанционная поправка не применяется.");
  c.combat.weaponRanges ??= {};
  c.combat.weaponRanges[id] = range;
}
