import type { Character, Item } from "../model/character";
import { modifiers, strengthCategory } from "./core";
import { activeItems, itemDefinition, scores } from "./equipment";
import { educationResult } from "./education";

export function attackProfile(c: Character, item: Item, throwing = false) {
  const d = itemDefinition(item),
    training = educationResult(c).weaponModifiers;
  const skill = throwing
    ? "throw-" + (d.training ?? "")
    : d.id === "bastard" && item.hands === "two"
      ? "greatsword"
      : (d.training ?? "unarmed");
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
  const mod =
    trained +
    strengthPenalty +
    magic +
    state.physical +
    (d.ranged || throwing ? state.ranged : 0) +
    helmet;
  const berserk = c.vitals.conditions.some(
    (x) => x.active && x.kind === "berserk",
  );
  return {
    skill,
    training: trained,
    strengthPenalty,
    helmet,
    magic,
    modifier: mod,
    wounds:
      d.id === "club" || d.id === "staff"
        ? 0
        : (berserk && !d.ranged && !throwing ? 2 : 1) + item.magic.B,
    canAttack:
      !c.combat.blind && !c.combat.paralyzed && !item.magic.profilePending,
    advantages: trained === 1 && strengthPenalty === 0,
    detail: `Владение ${trained}; сила ${strengthPenalty}; магия ${magic}; состояние ${state.physical}; закрытый шлем ${helmet}. Б ${item.magic.B} прибавляется к ранениям.`,
  };
}
