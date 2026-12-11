import type { Character } from "../model/character";
import { sum } from "./core";
import {
  inventoryLoad,
  isAccessible,
  isCarrierItem,
  itemDefinition,
  owned,
  setWater,
  splitItem,
  transferItem,
  waterAmount,
} from "./equipment";

/** A projection of the load engine, including joint rounding and container attribution. */
export function loadView(c: Character, ids: string[], location?: string) {
  const selected = new Set(ids),
    rows = c.items.filter((x) => selected.has(x.id));
  const result = inventoryLoad(c, location ?? rows[0]?.location ?? "self");
  let load = 0,
    shared = false,
    included = false;
  for (const detail of result.details) {
    const part = detail.ids.filter((id) => selected.has(id));
    if (!part.length) continue;
    if (part.length === detail.ids.length) load += detail.load;
    else {
      const n = sum(part.map((id) => detail.portions[id] ?? 0));
      if (
        n === 0 &&
        rows.some((x) => x.containerId && !selected.has(x.containerId))
      )
        included = true;
      else if (Math.abs(n - Math.round(n)) < 1e-8) load += Math.round(n);
      else shared = true;
    }
  }
  const unknown = result.unknownIds.some((id) => selected.has(id));
  return {
    load: unknown || shared ? null : load,
    unknown,
    shared,
    included,
    groupLoad: sum(
      result.details
        .filter((x) => x.ids.some((id) => selected.has(id)))
        .map((x) => x.load),
    ),
  };
}
export interface TransferSelection {
  id: string;
  quantity: number;
}
/** Validate and execute a heterogeneous transfer on a draft, then commit exactly once. */
export function transferBatch(
  c: Character,
  selection: TransferSelection[],
  destination: string,
) {
  if (!selection.length) throw new Error("Выберите имущество для переноса.");
  if (new Set(selection.map((x) => x.id)).size !== selection.length)
    throw new Error("Позиция выбрана дважды.");
  if (
    !["self", "stashed", ...c.companions.map((x) => x.id)].includes(destination)
  )
    throw new Error("Носильщик отсутствует.");
  const draft = structuredClone(c);
  for (const chosen of selection) {
    const item = owned(draft).find((x) => x.id === chosen.id);
    if (
      !item ||
      isCarrierItem(item) ||
      !Number.isSafeInteger(chosen.quantity) ||
      chosen.quantity < 1 ||
      chosen.quantity > item.quantity
    )
      throw new Error("Нет выбранного количества имущества.");
  }
  // Containers carry their children. Selecting both never extracts or duplicates those children.
  const ordered = [...selection].sort(
    (a, b) =>
      Number(!!c.items.find((x) => x.id === a.id)?.containerId) -
      Number(!!c.items.find((x) => x.id === b.id)?.containerId),
  );
  for (const chosen of ordered) {
    const original = c.items.find((x) => x.id === chosen.id)!;
    const parent = selection.find((x) => x.id === original.containerId);
    if (parent) {
      if (chosen.quantity !== original.quantity)
        throw new Error(
          "При переносе ёмкости её содержимое переносится целиком.",
        );
      continue;
    }
    if (
      original.location === destination &&
      !original.containerId &&
      !original.sharedWith.length
    )
      continue;
    transferItem(draft, chosen.id, chosen.quantity, destination, "", false);
  }
  Object.assign(c, draft);
}
export function waterStock(c: Character, ids: string[]) {
  const rows = owned(c).filter(
    (x) => ids.includes(x.id) && itemDefinition(x).id === "waterskin",
  );
  return {
    quantity: sum(rows.map((x) => x.quantity)),
    full: sum(rows.filter((x) => waterAmount(x) === 1).map((x) => x.quantity)),
    empty: sum(rows.filter((x) => waterAmount(x) === 0).map((x) => x.quantity)),
    partial: sum(
      rows
        .filter((x) => waterAmount(x) > 0 && waterAmount(x) < 1)
        .map((x) => x.quantity),
    ),
    water: sum(rows.map((x) => x.quantity * waterAmount(x))),
  };
}
export function setWaterStock(
  c: Character,
  ids: string[],
  quantity: number,
  level: number,
) {
  const rows = owned(c).filter(
    (x) =>
      ids.includes(x.id) &&
      itemDefinition(x).id === "waterskin" &&
      waterAmount(x) !== level,
  );
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > sum(rows.map((x) => x.quantity)) ||
    !Number.isFinite(level) ||
    level < 0 ||
    level > 1
  )
    throw new Error(
      "Укажите имеющееся количество бурдюков и наполненность от 0 до 1.",
    );
  if (rows.some((x) => !isAccessible(c, x.location)))
    throw new Error("Носильщик сейчас недоступен.");
  const draft = structuredClone(c);
  let left = quantity;
  for (const source of rows) {
    const n = Math.min(left, source.quantity);
    if (!n) break;
    const row =
      n === source.quantity
        ? draft.items.find((x) => x.id === source.id)!
        : splitItem(draft, source.id, n);
    setWater(draft, row.id, level);
    left -= n;
  }
  Object.assign(c, draft);
}
export function carrierCatalog(c: Character, id: string) {
  const item = c.items.find((x) => x.carrierIds?.includes(id) || x.id === id);
  return item ? itemDefinition(item) : undefined;
}
export function harnessRule(c: Character, id: string) {
  const kind = carrierCatalog(c, id)?.id;
  return kind === "boat"
    ? { min: 0, max: 0, animals: [] }
    : kind === "cart"
      ? { min: 1, max: 1, animals: ["mule", "draft-horse", "warhorse"] }
      : kind === "wagon"
        ? { min: 1, max: 2, animals: ["draft-horse", "warhorse"] }
        : null;
}
export function harnessOptions(c: Character, transportId: string) {
  const rule = harnessRule(c, transportId);
  return c.companions.filter(
    (x) =>
      x.kind === "animal" &&
      isAccessible(c, x.id) &&
      !x.rider &&
      (!x.draftFor || x.draftFor === transportId) &&
      (!rule || rule.animals.includes(carrierCatalog(c, x.id)?.id ?? "")),
  );
}
export function assignHarness(
  c: Character,
  transportId: string,
  animalIds: string[],
) {  const transport = c.companions.find(
    (x) => x.id === transportId && x.kind === "transport",
  );
  if (!transport) throw new Error("Транспорт отсутствует.");
  const rule = harnessRule(c, transportId),
    unique = new Set(animalIds);
  if (unique.size !== animalIds.length)
    throw new Error("Животное выбрано дважды.");
  if (
    rule &&
    (animalIds.length > rule.max ||
      (animalIds.length > 0 && animalIds.length < rule.min))
  )
    throw new Error("Упряжка не соответствует этому транспорту.");
  const options = harnessOptions(c, transportId);
  if (animalIds.some((id) => !options.some((x) => x.id === id)))
    throw new Error("Животное несовместимо, недоступно или уже занято.");
  for (const x of c.companions) {
    if (x.draftFor === transportId && !unique.has(x.id)) {
      x.draftFor = "";
      x.assignment = "pack";
    }
    if (unique.has(x.id)) {
      x.draftFor = transportId;
      x.assignment = "draft";
      x.rider = false;
    }
  }
}
/** The harness, not the stored label, decides whether an animal is in draft. */
export function companionAssignment(c: Character, id: string) {
  const animal = c.companions.find((x) => x.id === id);
  if (!animal) throw new Error("Животное отсутствует.");
  return animal.draftFor
    ? ("draft" as const)
    : animal.assignment === "mount"
      ? ("mount" as const)
      : ("pack" as const);
}
/**
 * A single writer for the assignment label: leaving draft releases the animal
 * without pretending the transport still has a full harness.
 */
export function releaseHarness(c: Character, id: string) {
  const animal = c.companions.find((x) => x.id === id);
  if (!animal) throw new Error("Животное отсутствует.");
  animal.draftFor = "";
  if (animal.assignment === "draft") animal.assignment = "pack";
}
export function setCompanionAssignment(
  c: Character,
  id: string,
  assignment: "pack" | "mount" | "draft",
  transportId = "",
) {
  const animal = c.companions.find((x) => x.id === id);
  if (!animal || animal.kind !== "animal")
    throw new Error("Назначение доступно только животному.");
  if (assignment === "draft") {
    const transports = c.companions.filter(
      (x) =>
        x.kind === "transport" &&
        harnessOptions(c, x.id).some((a) => a.id === animal.id),
    );
    const target = transportId || (transports.length === 1 ? transports[0].id : "");
    if (!transports.some((x) => x.id === target))
      throw new Error(
        transports.length
          ? "Выберите транспорт для упряжки."
          : "Нет доступного транспорта для этого животного.",
      );
    assignHarness(c, target, [
      ...c.companions
        .filter((x) => x.draftFor === target && x.id !== animal.id)
        .map((x) => x.id),
      animal.id,
    ]);
    return;
  }
  if (animal.draftFor) animal.draftFor = "";
  animal.assignment = assignment;
  animal.rider = assignment === "mount" ? animal.rider : false;}
export { logisticsRecommendations as recommendations } from "./equipment";
