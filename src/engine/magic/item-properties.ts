import { type Character, type Item } from "../../model/character";
import { hasSorcery, isActiveEnchantedItem } from "../core";
import { assistanceAvailable, itemPool } from "./resources";

/**
 * Temporary item modes that really change game values. Reference-only properties
 * stay in the item description and never become an active mode.
 */
export interface AffectingItemMode {
  effectId: string;
  mode: string;
  name: string;
  casterOnly?: boolean;
}
export const affectingItemModes: readonly AffectingItemMode[] = [
  { effectId: "Бык", mode: "strength", name: "Удвоение Силы" },
  { effectId: "Изумруд", mode: "mind", name: "Разум" },
  {
    effectId: "Жёлтый",
    mode: "yellow",
    name: "Усиление Заклинателя",
    casterOnly: true,
  },
  { effectId: "Алмаз", mode: "protection", name: "Защитное воздействие" },
  {
    effectId: "Жемчужина",
    mode: "reserve",
    name: "Запас для одной известной формулы",
    casterOnly: true,
  },
  {
    effectId: "Луна",
    mode: "discount",
    name: "Уменьшение стоимости одной известной формулы",
  },
];
export function affectingItemMode(
  effectId: string,
  mode: string,
): AffectingItemMode | undefined {
  return affectingItemModes.find(
    (x) => x.effectId === effectId && x.mode === mode,
  );
}
export function affectingModesForItem(item: Item): AffectingItemMode[] {
  return affectingItemModes.filter((x) => x.effectId === item.magic.effectId);
}

export interface AppliedItemProperty {
  itemId: string;
  itemName: string;
  effectId: string;
  mode: string;
  activeMode: string;
  propertyName: string;
  pool?: {
    kind: "pool";
    used: number;
    max: number;
    available: number;
  };
  uses?: {
    left: number;
    max: number;
    absorbs: number;
  };
}

/**
 * Engine data for the main sheet: only properties of worn enchanted items that
 * actually apply (a valid affecting mode, a separate pool or limited uses).
 */
export function appliedItemProperties(c: Character): AppliedItemProperty[] {
  const result: AppliedItemProperty[] = [];
  const caster = hasSorcery(c);
  for (const item of c.items) {
    if (!isActiveEnchantedItem(item)) continue;
    const p = item.magic;
    const requestedMode = affectingItemMode(p.effectId, p.activeMode);
    const blocked =
      requestedMode?.casterOnly === true && !caster;
    const mode = blocked ? undefined : requestedMode;
    const hasPool =
      !blocked &&
      (p.poolKind !== "none" ||
        p.gift === "Меч заклинаний" ||
        (p.effectId === "Жёлтый" && p.activeMode === "yellow"));
    const maxPool = hasPool ? itemPool(c, item) : 0;
    const available = hasPool
      ? p.effectId === "Жёлтый" && p.activeMode === "yellow"
        ? Math.max(0, maxPool - p.poolUsed)
        : assistanceAvailable(c, item)
      : 0;
    const pool = hasPool
      ? {
          kind: "pool" as const,
          used: p.poolUsed,
          max: maxPool,
          available,
        }
      : undefined;
    const uses =
      p.usesMax > 0
        ? { left: p.usesLeft, max: p.usesMax, absorbs: p.absorbs }
        : undefined;
    if (!mode && !pool && !uses) continue;
    const propertyName =
      mode?.name ??
      (p.gift === "Меч заклинаний"
        ? p.gift
        : pool
          ? "Отдельный запас Напряжения"
          : "Применения предмета");
    result.push({
      itemId: item.id,
      itemName: item.name,
      effectId: p.effectId,
      mode: mode?.mode ?? "",
      activeMode: p.activeMode,
      propertyName,
      ...(pool ? { pool } : {}),
      ...(uses ? { uses } : {}),
    });
  }
  return result;
}
