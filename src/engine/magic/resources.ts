import { type Character, type Item, newId } from "../../model/character";
import {
  activeYellow,
  effectiveScoresWithoutNaturalMaterials,
  initialStrainLimit,
  sum,
} from "../core";
import { activeItems } from "../equipment/items";
import { arts, traditionMultiplier } from "./knowledge";
import { type Spell, spellById } from "../../data";
import type { MagicEffect } from "./effects";
import { ticks } from "./clock";

export function strainLimit(c: Character) {
  const recalculated =
    activeYellow(c) ||
    activeItems(c).some(
      (x) =>
        (x.magic.effectId || x.name) === "Изумруд" &&
        x.magic.activeMode === "mind",
    );
  const initial =
    recalculated && arts(c).length
      ? initialStrainLimit(effectiveScoresWithoutNaturalMaterials(c).mind)
      : Math.max(0, ...arts(c).map((x) => x.initialLimit));
  return Math.max(
    0,
    initial +
      sum(c.magic.increases.filter((x) => x.effective).map((x) => x.amount)) +
      c.magic.adjustment,
  );
}
export function itemPool(c: Character, item: Item) {
  const limit = strainLimit(c),
    p = item.magic;
  if (p.gift === "Меч заклинаний")
    return arts(c).some((x) => x.id === "sorcery") ? Math.ceil(limit / 2) : 0;
  return p.poolKind === "half"
    ? Math.ceil(limit / 2)
    : p.poolKind === "fifth"
      ? Math.ceil(limit * 0.2)
      : p.poolKind === "tenth"
        ? Math.ceil(limit * 0.1)
        : p.poolKind === "lotus"
          ? Math.ceil(6 + (limit + 6) * 0.2)
          : p.poolKind === "fixed"
            ? p.poolFixed
            : 0;
}
export function assistanceAvailable(c: Character, item: Item) {
  if (!activeItems(c).some((x) => x.id === item.id)) return 0;
  const effect = item.magic.effectId || item.name;
  if (effect === "Жёлтый" && item.magic.activeMode !== "yellow") return 0;
  if (effect === "Жемчужина" && !item.magic.activeMode) return 0;
  if (
    item.magic.gift === "Меч заклинаний" &&
    !arts(c).some((x) => x.id === "sorcery")
  )
    return 0;
  if (
    ["Лотос", "Жемчужина"].includes(effect) &&
    !arts(c).some((x) => x.id === "sorcery")
  )
    return 0;
  if (effect === "Луна" && item.magic.activeMode === "discount")
    return Infinity;
  return item.magic.poolKind !== "none" || item.magic.gift === "Меч заклинаний"
    ? Math.max(0, itemPool(c, item) - item.magic.poolUsed)
    : item.magic.usesLeft > 0
      ? item.magic.absorbs
      : 0;
}
export function spellSaveModifier(c: Character, formula: Spell) {
  return !["song", "rune"].includes(formula.group) &&
    arts(c).some((x) => x.id === "sorcery") &&
    activeItems(c).some((x) => x.magic.gift === "Меч заклинаний")
    ? -1
    : 0;
}
export function recoverStrain(c: Character) {
  c.magic.strain = 0;
  c.magic.lastRestHour = c.magic.timeHours;
  for (const increase of c.magic.increases) increase.effective = true;
  for (const item of c.items)
    if (item.location === "self" && item.status === "owned") {
      item.magic.poolUsed = 0;
      item.magic.usesLeft = item.magic.usesMax;
    }
}
export function maintenanceCost(c: Character, effect: MagicEffect) {
  if (!effect.maintenance) return 0;
  if (effect.sourceItemId) return effect.maintenance.cost;
  const formula = spellById[effect.formulaId];
  const multiplier = formula ? traditionMultiplier(c, formula.group) : null;
  const base =
    spellById[effect.formulaId]?.name === "Управление мёртвыми" &&
    effect.undeadTargets
      ? effect.undeadTargets.length
      : effect.maintenance.cost;
  return multiplier === null ? null : base * multiplier;
}
/** At a boundary only targets whose own due hour arrived are charged. */
export function maintenanceDueCost(
  c: Character,
  effect: MagicEffect,
): number | null {
  if (!effect.maintenance) return 0;
  if (
    spellById[effect.formulaId]?.name === "Управление мёртвыми" &&
    effect.undeadTargets
  ) {
    const due = effect.undeadTargets.filter(
      (t) => ticks(t.nextDueHour) <= ticks(c.magic.timeHours),
    ).length;
    if (!due) return 0;
    if (effect.sourceItemId) return due;
    const formula = spellById[effect.formulaId];
    const multiplier = formula ? traditionMultiplier(c, formula.group) : null;
    return multiplier === null ? null : due * multiplier;
  }
  return maintenanceCost(c, effect);
}
/** Cost of the nearest upcoming payment for one effect. */
export function maintenanceNextCost(
  c: Character,
  effect: MagicEffect,
): number | null {
  if (!effect.maintenance) return 0;
  if (
    spellById[effect.formulaId]?.name === "Управление мёртвыми" &&
    effect.undeadTargets?.length
  ) {
    const earliest = Math.min(
      ...effect.undeadTargets.map((t) => ticks(t.nextDueHour)),
    );
    const count = effect.undeadTargets.filter(
      (t) => ticks(t.nextDueHour) === earliest,
    ).length;
    if (effect.sourceItemId) return count;
    const formula = spellById[effect.formulaId];
    const multiplier = formula ? traditionMultiplier(c, formula.group) : null;
    return multiplier === null ? null : count * multiplier;
  }
  return maintenanceCost(c, effect);
}
export function maintenanceSupport(c: Character, effect: MagicEffect) {
  if (effect.sourceItemId) return [];
  const group = spellById[effect.formulaId]?.group;
  return activeItems(c).filter(
    (item) =>
      item.magic.effectId !== "Луна" &&
      assistanceAvailable(c, item) > 0 &&
      !(
        item.magic.gift === "Меч заклинаний" &&
        ["song", "rune"].includes(group ?? "")
      ),
  );
}
export function addStrainIncrease(c: Character, reason: string) {
  if (!reason.trim())
    throw new Error("Запишите завершённую подготовку и решение Рефери.");
  if (!arts(c).length)
    throw new Error("Сначала необходимо освоить сверхъестественное искусство.");
  c.magic.increases.push({
    id: newId(),
    amount: 3,
    effective: false,
    reason,
    at: new Date().toISOString(),
  });
}
export function enchantmentUsage(c: Character, day = c.magic.timeHours / 24) {
  return {
    annual: sum(
      c.magic.enchantments
        .filter(
          (x) =>
            x.kind === "item" &&
            x.completionDay <= day &&
            x.completionDay > day - 365,
        )
        .map((x) => x.cost),
    ),
    focuses: sum(
      c.magic.enchantments
        .filter((x) => ["focus", "ward"].includes(x.kind) && x.active)
        .map((x) => x.cost),
    ),
  };
}
