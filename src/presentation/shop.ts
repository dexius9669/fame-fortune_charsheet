import { catalogs, type Availability, type Gear } from "../data";
import type { Character } from "../model/character";
import { campaignEducation, educationResult } from "../engine/education";
import { moneyValue, sum } from "../engine/core";
import {
  purchaseKey,
  purchaseReturnReason,
  purchasePackReturnReason,
} from "../engine/equipment";

export const availabilityNames: Record<Availability, string> = {
  common: "Обычный",
  uncommon: "Необычный",
  rare: "Редкий",
  "very-rare": "Очень редкий",
  unavailable: "Недоступный",
};
export const availabilityOf = (g: Gear): Availability =>
  g.availability ?? "common";
export const availabilityName = (g: Gear) =>
  availabilityNames[availabilityOf(g)];
export function availabilityThreshold(availability: Availability) {
  return availability === "common"
    ? "без броска"
    : availability === "uncommon"
      ? "2к6: 7+"
      : availability === "rare"
        ? "2к6: 9+"
        : availability === "very-rare"
          ? "2к6: 10+"
          : "нет в продаже";
}
/** Reference-only reorder price for a missing weapon: +50%, rounded up to a bronze coin. */
export function weaponOrderPrice(g: Gear) {
  return g.category === "weapon" && g.priceBronze !== null
    ? Math.ceil(g.priceBronze * 1.5)
    : null;
}

/** Поиск магазина считает «ё» и «е» равнозначными — как поиск обучения. */
export const normalizeShopSearch = (value: string) =>
  value.toLocaleLowerCase("ru").replace(/ё/g, "е");

export const masteryFilterApplies = (category: string) =>
  !category || category === "weapon";

export const proficiencyLabel = (modifier: number) =>
  modifier === 1
    ? "Владение +1"
    : modifier === 0
      ? "Подготовка 0"
      : "Без подготовки";

export function shopWeaponModifiers(c: Character) {
  return (c.mode === "creation" ? educationResult(c) : campaignEducation(c))
    .weaponModifiers;
}

/** Reorder only weapon slots, leaving the other categories in their source order. */
export function shopGoods(
  c: Character,
  query = "",
  category = "",
  masteredOnly = false,
  affordableOnly = false,
  weaponModifiers = shopWeaponModifiers(c),
) {
  const needle = normalizeShopSearch(query).trim();
  const rows = catalogs.gear.filter(
    (g) =>
      (c.mode !== "creation" || g.category !== "service") &&
      (!category || g.category === category) &&
      normalizeShopSearch(g.name).includes(needle) &&
      (!masteredOnly ||
        !masteryFilterApplies(category) ||
        (g.category === "weapon" && weaponModifiers[g.training ?? ""] === 1)) &&
      (!affordableOnly ||
        (g.priceBronze !== null && g.priceBronze <= moneyValue(c.money))),
  );
  const modifier = (g: Gear) => weaponModifiers[g.training ?? ""] ?? -1;
  const weapons = rows
    .filter((g) => g.category === "weapon")
    .sort((a, b) => modifier(b) - modifier(a));
  let next = 0;
  return rows.map((g) => (g.category === "weapon" ? weapons[next++] : g));
}

export function purchaseReceipts(c: Character, catalogId?: string) {
  const keys = [
    ...new Set(
      c.items
        .filter(
          (x) =>
            (!catalogId || x.catalogId === catalogId) &&
            (x.purchasePacks > 0 || x.paidBronze > 0),
        )
        .map(purchaseKey),
    ),
  ];
  const byKey = new Map<string, Character["items"]>();
  for (const item of c.items) {
    const key = purchaseKey(item);
    const parts = byKey.get(key) ?? [];
    if (!byKey.has(key)) byKey.set(key, parts);
    parts.push(item);
  }
  return keys.map((key) => {
    const parts = byKey.get(key)!;
    return {
      id: parts[0].id,
      parts,
      packs: Math.round(sum(parts.map((x) => x.purchasePacks)) * 1e8) / 1e8,
      quantity: sum(parts.map((x) => x.quantity)),
      paidBronze: sum(parts.map((x) => x.paidBronze)),
      reason: purchaseReturnReason(c, parts[0].id),
      packReason: purchasePackReturnReason(c, parts[0].id),
    };
  });
}
