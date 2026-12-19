import { type Character } from "../../model/character";
import {
  owned,
  itemDefinition,
  equipmentFamily,
  ammunitionType,
  containerType,
  containerCount,
  containerCapacity,
  containerContents,
  waterAmount,
  activeItems,
} from "./items";
import { coinCount, sum, scores, strengthCategory, modifiers } from "../core";

export function inventoryLoad(
  c: Character,
  location = "self",
  riderGear = false,
) {
  const rows = owned(c).filter(
    (x) => x.location === location || x.sharedWith.includes(location),
  );
  const grouped = new Map<
    string,
    {
      name: string;
      quantity: number;
      ids: string[];
      portions: Record<string, number>;
    }
  >();
  const details: {
    name: string;
    load: number;
    ids: string[];
    portions: Record<string, number>;
  }[] = [];
  const unknownIds: string[] = [];
  const unknown: string[] = [];
  let freeBag = false,
    freeWeapon = false;
  const wornFamilies = new Set<string>();
  const add = (
    name: string,
    load: number,
    ids: string[],
    portions = Object.fromEntries(ids.map((id, i) => [id, i === 0 ? load : 0])),
  ) => details.push({ name, load, ids, portions });
  const group = (key: string, name: string, quantity: number, id: string) => {
    const value = grouped.get(key) ?? {
      name,
      quantity: 0,
      ids: [],
      portions: {},
    };
    value.quantity += quantity;
    value.ids.push(id);
    value.portions[id] = (value.portions[id] ?? 0) + quantity;
    grouped.set(key, value);
  };
  for (const item of rows) {
    const d = itemDefinition(item);
    if (!d) {
      unknown.push(item.name);
      unknownIds.push(item.id);
      continue;
    }
    if (["animal", "transport", "service"].includes(d.category)) continue;
    if (item.sharedWith.length) {
      const carriers = new Set([item.location, ...item.sharedWith]);
      const raw =
        item.loadOverride ??
        (d.load === null
          ? null
          : Math.ceil(item.quantity / d.packSize) * d.load);
      if (raw === null) {
        unknown.push(item.name);
        unknownIds.push(item.id);
      } else
        add(item.name + " (совместно)", Math.ceil(raw / carriers.size), [
          item.id,
        ]);
      continue;
    }
    if (item.loadOverride !== null) {
      add(item.name, item.loadOverride, [item.id]);
      continue;
    }
    if (d.category === "clothing" && item.equipped && location === "self") {
      const family = equipmentFamily(item);
      const free = wornFamilies.has(family) ? 0 : 1;
      wornFamilies.add(family);
      add(item.name, Math.max(0, item.quantity - free) * (d.load ?? 1), [
        item.id,
      ]);
      continue;
    }
    const ammo = ammunitionType(item);
    if (
      !riderGear &&
      location === "self" &&
      item.primary &&
      d.category === "weapon" &&
      !ammo &&
      !freeWeapon
    ) {
      freeWeapon = true;
      add(
        item.name + " (основное)",
        Math.max(0, item.quantity - 1) * (d.load ?? 1),
        [item.id],
      );
      continue;
    }
    if (d.id === "backpack" || d.id === "sack") {
      let q = item.quantity;
      if (!riderGear && location === "self" && item.equipped && !freeBag) {
        freeBag = true;
        q = Math.max(0, q - 1);
      }
      if (d.id === "sack")
        group("empty-sacks", "Запасные мешки", q / 6, item.id);
      else add(item.name, q, [item.id]);
      continue;
    }
    if (containerType(item)) {
      add(
        item.name +
          ` (${containerCount(c, item.id)}/${containerCapacity(item)})`,
        item.quantity,
        [item.id, ...containerContents(c, item.id).map((x) => x.id)],
      );
      continue;
    }
    if (ammo) {
      const target = rows.find(
        (x) =>
          x.id === item.containerId &&
          containerType(x) === ammo &&
          x.location === item.location,
      );
      if (target) continue;
      // Significant ammunition properties never disappear through load pooling.
      const properties = JSON.stringify([
        item.name,
        item.custom ?? null,
        item.magic,
        item.notes,
        item.sharedWith,
      ]);
      group(
        ammo + properties,
        item.name + " (запас)",
        item.quantity / (ammo === "bolts" ? 30 : ammo === "javelins" ? 10 : 20),
        item.id,
      );
      continue;
    }
    if (d.id === "waterskin") {
      if (waterAmount(item) > 0) add(item.name, item.quantity, [item.id]);
      else group("empty-skins", "Пустые бурдюки", item.quantity / 6, item.id);
      continue;
    }
    if (d.load === null) {
      unknown.push(item.name);
      unknownIds.push(item.id);
      continue;
    }
    if (item.magic.material === "Цветной металл" && d.category === "weapon") {
      group(
        "light-swords",
        "Оружие из цветного металла",
        item.quantity / 2,
        item.id,
      );
      continue;
    }
    if (d.loadGroup)
      group(
        d.loadGroup + JSON.stringify(item.magic),
        d.loadGroup === "rations"
          ? "Дневные рационы"
          : d.loadGroup === "natural:gemstones"
            ? "Обычные самоцветы"
            : item.name,
        (item.quantity / (d.loadGroup === "rations" ? 7 : d.packSize)) * d.load,
        item.id,
      );
    else add(item.name, item.quantity * d.load, [item.id]);
  }
  for (const value of grouped.values())
    add(value.name, Math.ceil(value.quantity), value.ids, value.portions);
  const coins = location === c.moneyLocation ? coinCount(c.money) : 0;
  const carrier = c.companions.find((x) => x.id === location);
  const coinLoad = Math.ceil(
    (coins +
      (carrier ? coinCount(carrier.coins) : 0) +
      sum(
        (c.coinPiles ?? [])
          .filter((x) => x.location === location)
          .map((x) => coinCount(x.coins)),
      )) /
      200,
  );
  if (coinLoad) add("Монеты", coinLoad, []);
  return {
    load: sum(details.map((x) => x.load)),
    unknown,
    unknownIds,
    details,
  };
}
export function encumbrance(load: number, capacity: number) {
  return load >= capacity * 2
    ? { name: "Перегрузка", factor: 0.25, rank: 2 }
    : load > capacity
      ? { name: "Обременение", factor: 0.5, rank: 1 }
      : { name: "Обычное", factor: 1, rank: 0 };
}
export function movement(c: Character) {
  const t = scores(c),
    capacity = t.strength + 4,
    inv = inventoryLoad(c);
  const burden = encumbrance(inv.load, capacity);
  const tooHeavyArmor = activeItems(c).some(
    (x) =>
      itemDefinition(x).category === "armor" &&
      (itemDefinition(x).grade ?? 0) > strengthCategory(t.strength),
  );
  const factor = Math.min(
    burden.factor,
    modifiers(c).speed,
    tooHeavyArmor ? 0.5 : 1,
  );
  return {
    ...inv,
    capacity,
    ...burden,
    factor,
    round: 12 * factor,
    run: factor <= 0.25 ? null : 24 * factor,
    day: 2 * factor,
    tooHeavyArmor,
  };
}
