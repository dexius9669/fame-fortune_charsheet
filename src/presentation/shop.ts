import { catalogs, type Gear } from "../data";
import type { Character } from "../model/character";
import { educationResult } from "../engine/education";
import { moneyValue, sum } from "../engine/core";
import {
  purchaseKey,
  purchaseReturnReason,
  purchasePackReturnReason,
} from "../engine/equipment";

export const masteryFilterApplies = (category: string) =>
  !category || category === "weapon";

export const proficiencyLabel = (modifier: number) =>
  modifier === 1
    ? "Владение +1"
    : modifier === 0
      ? "Подготовка 0"
      : "Без подготовки";

/** Reorder only weapon slots, leaving the other categories in their source order. */
export function shopGoods(
  c: Character,
  query = "",
  category = "",
  masteredOnly = false,
  affordableOnly = false,
) {
  const { weaponModifiers } = educationResult(c);
  const rows = catalogs.gear.filter(
    (g) =>
      (c.mode !== "creation" || g.category !== "service") &&
      (!category || g.category === category) &&
      g.name.toLocaleLowerCase("ru").includes(query.toLocaleLowerCase("ru")) &&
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
