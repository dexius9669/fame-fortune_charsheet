import { type Character, type Item, newId } from "../../model/character";
import {
  activeYellow,
  effectiveScoresWithoutNaturalMaterials,
  hasSorcery,
  initialStrainLimit,
  sum,
} from "../core";
import { activeItems } from "../equipment/items";
import { arts, traditionMultiplier } from "./knowledge";
import type { Spell } from "../../data";

export function strainLimit(c: Character) {
  const recalculated =
    activeYellow(c) ||
    activeItems(c).some(
      (x) =>
        x.magic.enchanted &&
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
  const p = item.magic;
  if (!p.enchanted) return 0;
  const limit = strainLimit(c);
  if (p.gift === "Меч заклинаний")
    return hasSorcery(c) ? Math.ceil(limit / 2) : 0;
  if (p.effectId === "Жёлтый" && p.activeMode === "yellow")
    return hasSorcery(c) ? Math.ceil(limit / 2) : 0;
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
  if (!item.magic.enchanted) return 0;
  if (!activeItems(c).some((x) => x.id === item.id)) return 0;
  const effect = item.magic.effectId || item.name,
    caster = hasSorcery(c);
  if (
    effect === "Жёлтый" &&
    (item.magic.activeMode !== "yellow" || !caster)
  )
    return 0;
  if (
    effect === "Жемчужина" &&
    (item.magic.activeMode !== "reserve" || !caster)
  )
    return 0;
  if (item.magic.gift === "Меч заклинаний" && !caster) return 0;
  if (["Лотос", "Жемчужина"].includes(effect) && !caster) return 0;
  if (effect === "Луна" && item.magic.activeMode === "discount")
    return Infinity;
  const separatePool =
    item.magic.poolKind !== "none" ||
    item.magic.gift === "Меч заклинаний" ||
    (effect === "Жёлтый" && item.magic.activeMode === "yellow");
  return separatePool
    ? Math.max(0, itemPool(c, item) - item.magic.poolUsed)
    : item.magic.usesLeft > 0
      ? item.magic.absorbs
      : 0;
}
export function spellSaveModifier(c: Character, formula: Spell) {
  return !["song", "rune"].includes(formula.group) &&
    hasSorcery(c) &&
    activeItems(c).some(
      (x) => x.magic.enchanted && x.magic.gift === "Меч заклинаний",
    )
    ? -1
    : 0;
}
export function maintenanceReference(formula: Spell): string {
  const paragraphs = formula.body
    .split(/\n\s*\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  return (
    paragraphs.find((x) => /поддержани/iu.test(x)) ?? ""
  );
}
/**
 * Curated base maintenance costs for the special maintenance conditions found
 * in formula descriptions. Kept explicit rather than parsed from prose so the
 * path correction stays predictable.
 */
export const specialMaintenanceCosts = {
  "special:ветер": {
    base: 1,
    per: "за следующий час поддержания парусов",
  },
  "common:подчинение-разума": {
    base: 1,
    per: "за каждую подчинённую цель каждые 24 часа",
  },
  "dark:управление-мёртвыми": {
    base: 1,
    per: "за каждое существо каждые 24 часа",
  },
  "song:песня-ветра": {
    base: 1,
    per: "за каждый следующий час поддержания ветра для парусов",
  },
  "common:телепатия-мысленные-удары": {
    base: 0,
    per: "дополнительное Напряжение не требуется",
  },
} as const;

/** Short path correction for a special maintenance condition; empty when unchanged. */
export function maintenanceCostNote(c: Character, formula: Spell): string {
  const entry =
    specialMaintenanceCosts[
      formula.id as keyof typeof specialMaintenanceCosts
    ];
  if (!entry) return "";
  const multiplier = traditionMultiplier(c, formula.group);
  if (multiplier === null)
    return "На выбранном колдовском пути поддержание этой формулы недоступно.";
  if (multiplier === 1 || entry.base === 0) return "";
  return `Поправка колдовского пути (×${multiplier}): поддержание — ${
    entry.base * multiplier
  } Напряжения ${entry.per} (базовая ${entry.base} × ${multiplier}).`;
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
export function enchantmentUsage(c: Character) {
  return {
    annual: sum(
      c.magic.enchantments
        .filter((x) => x.kind === "item" && !x.excluded)
        .map((x) => x.cost),
    ),
    focuses: sum(
      c.magic.enchantments
        .filter((x) => ["focus", "ward"].includes(x.kind) && x.active)
        .map((x) => x.cost),
    ),
  };
}
