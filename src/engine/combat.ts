import type { Character, Item } from "../model/character";
import { modifiers, strengthCategory } from "./core";
import { activeItems, itemDefinition, scores } from "./equipment";
import { educationResult } from "./education";

export type RangeZone = "close" | "medium" | "far";
export function attackProfile(
  c: Character,
  item: Item,
  throwing = false,
  range: RangeZone = "close",
) {
  const d = itemDefinition(item),
    training = educationResult(c).weaponModifiers;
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
  const skill = throwing
    ? throwingSkill
    : d.id === "bastard" && item.hands === "two"
      ? "greatsword"
      : meleeSkill || "unarmed";
  const trained = training[skill] ?? -1;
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
  const magic = Math.max(0, item.magic.attack),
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
  const berserk = c.vitals.conditions.some(
    (x) => x.active && x.kind === "berserk",
  );
  const rangeText =
    !ranged || range === "close"
      ? "ближняя"
      : range === "medium"
        ? "средняя (−1)"
        : "предельная (−2)";
  return {
    skill,
    training: trained,
    strengthPenalty,
    helmet,
    magic,
    rangePenalty,
    modifier: mod,
    wounds:
      d.id === "club" || d.id === "staff"
        ? 0
        : (berserk && !d.ranged && !throwing ? 2 : 1) + item.magic.B,
    canAttack:
      !c.combat.blind && !c.combat.paralyzed && !item.magic.profilePending,
    advantages: trained === 1 && strengthPenalty === 0,
    detail: `Владение ${trained}; сила ${strengthPenalty}; магия ${magic}; состояние ${state.physical}; закрытый шлем ${helmet}; дистанция ${rangeText} (${rangePenalty}). Б ${item.magic.B} прибавляется к ранениям.`,
  };
}
