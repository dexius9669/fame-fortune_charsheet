import {
  type Item,
  type Character,
  newId,
  magicProperties,
} from "../../model/character";
import { type Gear, gearById } from "../../data";
import { sum } from "../core";
import {
  naturalMaterialGear,
  naturalMaterialOf,
} from "../natural-materials";

export const itemDefinition = (item: Item): Gear => {
  if (item.custom) return item.custom;
  if (Object.hasOwn(gearById, item.catalogId)) return gearById[item.catalogId];
  const material = naturalMaterialOf(item);
  return material ? naturalMaterialGear(material) : (undefined as unknown as Gear);
};
export const owned = (c: Character) =>
  c.items.filter((x) => x.status === "owned" && x.quantity > 0);
export const activeItems = (c: Character) =>
  owned(c).filter((x) => x.location === "self" && x.equipped);
export function makeItem(catalogId: string): Item {
  const d = gearById[catalogId];
  if (!d) throw new Error("Товар отсутствует в каталоге.");
  return {
    id: newId(),
    catalogId,
    name: d.name,
    quantity: d.packSize,
    location: "self",
    equipped: false,
    primary: false,
    hands: d.twoHanded ? "two" : "one",
    status: "owned",
    paidBronze: 0,
    purchasePacks: 0,
    containerId: "",
    full: false,
    loadOverride: null,
    magic: magicProperties(),
    notes: "",
    sharedWith: [],
  };
}
// A receipt survives splitting and consumption; cancellation removes its fragments once.
export const purchaseKey = (item: Item) => item.purchaseId || item.id;
export const isCarrierItem = (item: Item) =>
  ["animal", "transport"].includes(itemDefinition(item).category);
export function ammunitionType(
  item: Item,
): "arrows" | "bolts" | "stones" | "javelins" | "" {
  const d = itemDefinition(item);
  const id = d.ammunitionType ?? d.id;
  return ["arrows", "bolts", "stones", "javelins"].includes(String(id))
    ? (id as "arrows" | "bolts" | "stones" | "javelins")
    : "";
}
export function containerType(item: Item) {
  const id = itemDefinition(item).id;
  return id === "quiver" ? "arrows" : id === "boltcase" ? "bolts" : "";
}
export const containerCapacity = (item: Item) =>
  containerType(item) === "arrows"
    ? 20 * item.quantity
    : containerType(item) === "bolts"
      ? 30 * item.quantity
      : 0;
export const containerContents = (c: Character, id: string) =>
  owned(c).filter((x) => x.containerId === id);
export const containerCount = (c: Character, id: string) =>
  sum(containerContents(c, id).map((x) => x.quantity));
export const waterAmount = (item: Item) =>
  item.waterLevel ?? (item.full ? 1 : 0);
export const waterskinCapacity = (item: Item) =>
  item.magic.householdWater ? 2 : 1;
export const waterDailySupplies = (item: Item) =>
  waterAmount(item) * waterskinCapacity(item);
export const isAccessible = (c: Character, location: string) =>
  location === "self" ||
  !!c.companions.find(
    (x) => x.id === location && (x.presence ?? "party") === "party",
  );
export function equipmentFamily(item: Item): string {
  const d = itemDefinition(item);
  if (["armor", "shield"].includes(d.category)) return d.category;
  if (["backpack", "sack"].includes(d.id)) return "bag";
  if (d.category === "clothing") {
    if (["boots", "shoes"].includes(d.id)) return "footwear";
    return d.id.replace(/-(linen|silk|fine)$/, "");
  }
  return "";
}
export function canEquip(item: Item) {
  const d = itemDefinition(item);
  return (
    ["clothing", "armor", "shield", "weapon", "amulet", "talisman"].includes(
      d.category,
    ) ||
    !!containerType(item) ||
    ["backpack", "sack"].includes(d.id) ||
    (item.magic.enchanted && !isCarrierItem(item))
  );
}
// All descriptive/extension fields participate. Unique or enchanted things keep their IDs.
export function compatibleItems(a: Item, b: Item) {
  if (
    a.magic.enchanted ||
    b.magic.enchanted ||
    isCarrierItem(a) ||
    containerType(a) ||
    a.loadOverride !== null ||
    b.loadOverride !== null
  )
    return false;
  const signature = (x: Item) => {
    const value = { ...x } as Record<string, unknown>;
    for (const key of [
      "id",
      "quantity",
      "paidBronze",
      "purchasePacks",
      "purchaseId",
      "purchaseAltered",
    ])
      delete value[key];
    const canonical = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(canonical)
        : v && typeof v === "object"
          ? Object.fromEntries(
              Object.entries(v)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([k, val]) => [k, canonical(val)]),
            )
          : v;
    return JSON.stringify(canonical(value));
  };
  return signature(a) === signature(b);
}

/** A view of compatible stock. Receipts stay independent and are never copied. */
export function inventoryGroups(items: Item[]) {
  const groups: Item[][] = [];
  for (const item of items) {
    const comparable = (x: Item) =>
      itemDefinition(x).id === "waterskin"
        ? { ...x, full: false, waterLevel: 0 }
        : x;
    const group = groups.find((x) =>
      compatibleItems(comparable(x[0]), comparable(item)),
    );
    if (group) group.push(item);
    else groups.push([item]);
  }
  return groups;
}
export function inventoryName(item: Item) {
  return item.name;
}
/** Bought fodder and previously recorded animal feed share one inventory role. */
export function isFeedStock(item: Item) {
  const definition = itemDefinition(item);
  return (
    definition.id === "fodder" ||
    item.custom?.id === "animal-feed" ||
    !!item.feedFor
  );
}
