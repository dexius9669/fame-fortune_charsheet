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
      count: number;
      divisor: number;
      load: number;
      round: "ceil" | "floor";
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
  // Whole compatible units of one carrier are summed first and divided once, so
  // the result never depends on the order of equal stock rows.
  const group = (
    key: string,
    name: string,
    count: number,
    id: string,
    divisor: number,
    load: number,
    round: "ceil" | "floor" = "ceil",
  ) => {
    const groupKey = `${key}|${divisor}|${load}|${round}`;
    const value = grouped.get(groupKey) ?? {
      name,
      count: 0,
      divisor,
      load,
      round,
      ids: [],
      portions: {},
    };
    value.count += count;
    value.ids.push(id);
    value.portions[id] = (value.portions[id] ?? 0) + (count * load) / divisor;
    grouped.set(groupKey, value);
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
        (d.loadDash
          ? Math.floor(item.quantity / 2)
          : d.load === null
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
        group("empty-sacks", "Запасные мешки", q, item.id, 6, 1);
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
        item.quantity,
        item.id,
        ammo === "bolts" ? 30 : ammo === "javelins" ? 10 : 20,
        d.load ?? 1,
      );
      continue;
    }
    if (d.id === "waterskin") {
      if (waterAmount(item) > 0) add(item.name, item.quantity, [item.id]);
      else group("empty-skins", "Пустые бурдюки", item.quantity, item.id, 6, 1);
      continue;
    }
    if (d.loadDash) {
      // A dashed row counts per item name: one item is free; two or three
      // occupy one item of load, four or five occupy two, and so on.
      group(
        "dash:" + d.id + "|" + item.name + JSON.stringify(item.magic),
        item.name,
        item.quantity,
        item.id,
        2,
        1,
        "floor",
      );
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
        item.quantity,
        item.id,
        2,
        1,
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
        item.quantity,
        item.id,
        d.loadGroup === "rations" ? 7 : d.packSize,
        d.load,
      );
    else add(item.name, item.quantity * d.load, [item.id]);
  }
  for (const value of grouped.values())
    add(
      value.name,
      value.round === "floor"
        ? Math.floor((value.count * value.load) / value.divisor)
        : Math.ceil((value.count * value.load) / value.divisor),
      value.ids,
      value.portions,
    );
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
export interface SpeedLimit {
  /** Действующий множитель скорости: совпадает с movement().factor. */
  factor: number;
  /** Действующая степень: 0 обычное, 1 обременён, 2 перегрузка. */
  rank: number;
  /** Подпись действующей степени: «Обычное», «Обременение», «Перегрузка», «Обременён из-за доспеха». */
  name: string;
  /** Что ограничивает скорость сильнее всего. */
  cause: "none" | "burden" | "armor" | "condition";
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
  const condition = modifiers(c).speed,
    armor = tooHeavyArmor ? 0.5 : 1;
  const factor = Math.min(burden.factor, condition, armor);
  // S06: единственный писатель состояния. rank/name — действующая степень и её
  // подпись (перегрузка строже половины доспеха, доспех называет причину);
  // степень по одному переносимому грузу остаётся в burdenRank/burdenName.
  const speedLimit: SpeedLimit =
    burden.factor < 1
      ? { factor, rank: burden.rank, name: burden.name, cause: "burden" }
      : tooHeavyArmor
        ? {
            factor,
            rank: 1,
            name: "Обременён из-за доспеха",
            cause: "armor",
          }
        : {
            factor,
            rank: 0,
            name: burden.name,
            cause: condition < 1 ? "condition" : "none",
          };
  return {
    ...inv,
    capacity,
    burdenRank: burden.rank,
    burdenName: burden.name,
    rank: speedLimit.rank,
    name: speedLimit.name,
    factor,
    round: 12 * factor,
    run: factor <= 0.25 ? null : 24 * factor,
    day: 2 * factor,
    tooHeavyArmor,
    speedLimit,
  };
}
