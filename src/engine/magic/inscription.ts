import { newId, type Character, type Item } from "../../model/character";
import { enchantmentUsage, strainLimit } from "./resources";

export const permanentConsecrationCost = 4;

export const householdEnchantmentCosts = {
  cloak: 1,
  rope: 2,
  lantern: 2,
  waterskin: 5,
  tent: 5,
} as const;

export interface EnchantmentInput {
  name: string;
  kind: "item" | "focus" | "ward";
  cost: number;
  pattern?: string;
  notes: string;
  completionDay?: number;
}

/** Shared journal command: validates the completed work against the current limits. */
export function recordEnchantment(c: Character, input: EnchantmentInput) {
  if (!input.name.trim()) throw new Error("Укажите название зачарования.");
  if (!input.notes.trim())
    throw new Error("Запишите способ, условия и завершённый обряд.");
  if (
    !Number.isFinite(input.cost) ||
    input.cost < 1 ||
    !Number.isInteger(input.cost)
  )
    throw new Error("Назначенная стоимость должна быть целым положительным числом.");
  const day = input.completionDay ?? 0;
  if (!Number.isFinite(day) || day < 0)
    throw new Error("Укажите допустимый день завершения.");
  const use = enchantmentUsage(c);
  if (
    (input.kind === "item" ? use.annual : use.focuses) + input.cost >
    strainLimit(c)
  )
    throw new Error("Новая работа превышает соответствующий предел изготовления.");
  const id = newId();
  c.magic.enchantments.push({
    id,
    name: input.name.trim(),
    kind: input.kind,
    cost: input.cost,
    completionDay: day,
    active: true,
    excluded: false,
    notes: input.notes.trim(),
    pattern: input.pattern?.trim() ?? "",
  });
  return id;
}

/** Manual exclusion from the annual item total; the record stays in the journal. */
export function setEnchantmentExcluded(
  c: Character,
  id: string,
  excluded: boolean,
) {
  const record = c.magic.enchantments.find((x) => x.id === id);
  if (!record) throw new Error("Запись зачарования не найдена.");
  record.excluded = excluded;
  return record;
}

/** Active flag only affects focus/ward upkeep accounting, not the annual item total. */
export function setEnchantmentActive(
  c: Character,
  id: string,
  active: boolean,
) {
  const record = c.magic.enchantments.find((x) => x.id === id);
  if (!record) throw new Error("Запись зачарования не найдена.");
  record.active = active;
  return record;
}

export function recordPermanentConsecration(
  c: Character,
  target = "",
  notes = "",
  kind: "item" | "focus" = "item",
  completionDay = 0,
) {
  return recordEnchantment(c, {
    name:
      "Постоянное Освящение" +
      (target.trim() ? ": " + target.trim() : ""),
    kind,
    completionDay,
    cost: permanentConsecrationCost,
    pattern: "Освящение",
    notes:
      notes.trim() ||
      "Постоянное свойство; режим постоянного свойства. Результат спасброска существа сохраняется 24 часа, затем спасбросок повторяют при нахождении в области или новой попытке проникнуть в неё.",
  });
}

/** Dedicated weapon: Б doubles against chosen foes and is halved upward otherwise. */
export function dedicatedWeaponBonus(baseB: number, favored: boolean) {
  if (!Number.isFinite(baseB) || baseB <= 0) return 0;
  return favored ? baseB * 2 : Math.ceil(baseB / 2);
}

/** Assigned annual cost: 3 × Б, doubled when the weapon is dedicated. */
export function weaponAnnualCost(baseB: number, dedicated = false) {
  if (!Number.isFinite(baseB) || baseB <= 0) return 0;
  return baseB * 3 * (dedicated ? 2 : 1);
}

export function weaponDedicationSummary(item: Item) {
  const enchanted = item.magic.enchanted;
  const target = enchanted ? (item.magic.dedicationTarget?.trim() ?? "") : "";
  const baseB = enchanted ? item.magic.B : 0;
  const dedicated = !!target && baseB > 0;
  return {
    target,
    dedicated,
    baseB,
    favored: dedicatedWeaponBonus(baseB, true),
    other: dedicatedWeaponBonus(baseB, false),
    baseAnnualCost: weaponAnnualCost(baseB, false),
    annualCost: weaponAnnualCost(baseB, dedicated),
  };
}
