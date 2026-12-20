import {
  type Character,
  newId,
  type Item,
  recordRuling,
} from "../../model/character";
import {
  isCarrierItem,
  containerType,
  containerCount,
  purchaseKey,
  compatibleItems,
  owned,
  ammunitionType,
  containerCapacity,
  containerContents,
  canEquip,
  equipmentFamily,
  itemDefinition,
  isAccessible,
} from "./items";
import { refusesVoluntaryRemoval } from "../magic-items";
import { coinCount, sum } from "../core";
import { releaseTransport } from "../harness";
import { personCarrier } from "../logistics";

export function splitItem(c: Character, id: string, quantity: number) {
  const item = c.items.find((x) => x.id === id);
  if (
    !item ||
    item.status !== "owned" ||
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    quantity >= item.quantity ||
    isCarrierItem(item)
  )
    throw new Error("Укажите количество меньше имеющегося запаса.");
  if (containerType(item) && containerCount(c, id))
    throw new Error("Сначала освободите ёмкости перед разделением.");
  if (refusesVoluntaryRemoval(c, item))
    throw new Error("Зелёный талисман нельзя разделить или снять добровольно.");
  const part = structuredClone(item);
  part.id = newId();
  item.purchaseId = part.purchaseId = purchaseKey(item);
  const ratio = quantity / item.quantity;
  part.paidBronze = Math.floor(item.paidBronze * ratio);
  part.purchasePacks = item.purchasePacks * ratio;
  item.paidBronze -= part.paidBronze;
  item.purchasePacks -= part.purchasePacks;
  if (item.loadOverride !== null) {
    part.loadOverride = item.loadOverride * ratio;
    item.loadOverride -= part.loadOverride;
  }
  part.quantity = quantity;
  item.quantity -= quantity;
  part.equipped = false;
  part.primary = false;
  c.items.push(part);
  return part;
}
export function mergeItems(c: Character, id: string) {
  const item = c.items.find((x) => x.id === id);
  if (!item) return;
  for (const other of [...c.items]) {
    // Different paid receipts remain separate, but the load engine pools compatible remnants.
    if (
      other.id === id ||
      (purchaseKey(item) !== purchaseKey(other) &&
        (item.paidBronze || other.paidBronze)) ||
      !compatibleItems(item, other)
    )
      continue;
    item.quantity += other.quantity;
    item.paidBronze += other.paidBronze;
    item.purchasePacks += other.purchasePacks;
    c.items = c.items.filter((x) => x.id !== other.id);
  }
}
export function transferItem(
  c: Character,
  id: string,
  quantity: number,
  location: string,
  containerId = "",
  merge = true,
) {
  const item = c.items.find((x) => x.id === id);
  if (
    !item ||
    item.status !== "owned" ||
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    quantity > item.quantity ||
    isCarrierItem(item)
  )
    throw new Error("Нет такого количества имущества.");
  if (!["self", "stashed", ...c.companions.map((x) => x.id)].includes(location))
    throw new Error("Носильщик отсутствует.");
  if (
    location !== "self" &&
    item.location === "self" &&
    refusesVoluntaryRemoval(c, item)
  )
    throw new Error(
      "Зелёный талисман удерживает носителя без колдовства: добровольно снять его нельзя. Принудительное снятие фиксируется решением Рефери в карточке предмета.",
    );
  if (item.sharedWith.length && quantity < item.quantity)
    throw new Error(
      "Сначала согласуйте разделение совместно переносимого груза.",
    );
  if (containerId) {
    const target = owned(c).find((x) => x.id === containerId);
    if (
      !target ||
      target.location !== location ||
      !containerType(target) ||
      containerType(target) !== ammunitionType(item)
    )
      throw new Error("Эта ёмкость не подходит для боеприпасов.");
    const current = item.containerId === containerId ? quantity : 0;
    if (
      containerCount(c, containerId) + quantity - current >
      containerCapacity(target)
    )
      throw new Error("В ёмкости недостаточно места.");
  }
  const moving = quantity === item.quantity ? item : splitItem(c, id, quantity);
  moving.location = location;
  moving.containerId = containerId;
  moving.sharedWith = [];
  if (location !== "self") {
    moving.equipped = false;
    moving.primary = false;
    if (c.combat.activeWeaponId === moving.id) c.combat.activeWeaponId = "";
  }
  // Moving a special container carries its actual contents with it, without duplication.
  for (const contents of containerContents(c, moving.id)) {
    contents.location = location;
    contents.sharedWith = [];
    contents.equipped = false;
    contents.primary = false;
  }
  if (merge) mergeItems(c, moving.id);
  return moving.id;
}
export function equip(c: Character, id: string, on: boolean) {
  let item = c.items.find((x) => x.id === id);
  if (!item) return;
  if (!canEquip(item) || item.location !== "self" || item.status !== "owned")
    throw new Error("Эту вещь нельзя надеть или использовать здесь.");
  if (!on && refusesVoluntaryRemoval(c, item))
    throw new Error(
      "Зелёный талисман удерживает носителя без колдовства: добровольно снять его нельзя. Принудительное снятие фиксируется решением Рефери.",
    );
  const family = equipmentFamily(item);
  if (on && family && item.quantity > 1) item = splitItem(c, id, 1);
  if (on && family)
    for (const other of c.items)
      if (other.id !== item.id && equipmentFamily(other) === family)
        other.equipped = false;
  item.equipped = on;
  if (itemDefinition(item).category === "armor")
    c.combat.closedHelmet = on && (itemDefinition(item).defense ?? 0) >= 3;
}
export function makePrimary(c: Character, id: string) {
  const item = owned(c).find((x) => x.id === id);
  if (
    !item ||
    item.location !== "self" ||
    itemDefinition(item).category !== "weapon" ||
    !!ammunitionType(item)
  )
    throw new Error("Основным может быть одно обычное оружие при себе.");
  for (const x of c.items) x.primary = x.id === id;
  item.equipped = true;
}
export function useWeapon(c: Character, id: string) {
  if (
    id &&
    !owned(c).some(
      (x) =>
        x.id === id &&
        x.location === "self" &&
        itemDefinition(x).category === "weapon",
    )
  )
    throw new Error("Оружие недоступно.");
  c.combat.activeWeaponId = id;
}
export function clearFeedAssignments(
  c: Character,
  carrierIds: Iterable<string>,
) {
  const ids = new Set(carrierIds);
  if (!ids.size) return;
  for (const item of c.items)
    if (item.feedFor && ids.has(item.feedFor)) delete item.feedFor;
}
/** XVIII-09: есть ли у носильщика вещи, доли, кошелёк или монеты. */
export function carrierHasCargo(c: Character, id: string) {
  const carrier = c.companions.find((x) => x.id === id);
  return (
    c.items.some((x) => x.location === id || x.sharedWith.includes(id)) ||
    c.moneyLocation === id ||
    (c.coinPiles ?? []).some(
      (x) => x.location === id && coinCount(x.coins) > 0,
    ) ||
    (!!carrier && coinCount(carrier.coins) > 0)
  );
}
export function removeCarrier(
  c: Character,
  id: string,
  destination: string,
  lost = false,
) {
  const carrier = c.companions.find((x) => x.id === id);
  if (!carrier) return;
  if (
    destination === id ||
    !["self", "stashed", ...c.companions.map((x) => x.id)].includes(destination)
  )
    throw new Error("Укажите нового носильщика груза.");
  for (const item of c.items) {
    if (item.location === id) {
      item.location = destination;
      item.equipped = false;
      item.primary = false;
      if (lost) item.status = "lost";
      item.sharedWith =
        destination === "stashed"
          ? []
          : item.sharedWith.filter((x) => x !== id && x !== destination);
    } else if (item.sharedWith.includes(id)) {
      item.sharedWith = item.sharedWith.filter((x) => x !== id);
    }
    if (item.carrierIds?.includes(id)) {
      item.carrierIds = item.carrierIds.filter((x) => x !== id);
      item.quantity = item.carrierIds.length;
      if (!item.quantity) item.status = "given";
    }
  }
  for (const pile of c.coinPiles ?? [])
    if (pile.location === id) pile.location = destination;
  if (c.moneyLocation === id) c.moneyLocation = destination;
  if (coinCount(carrier.coins)) {
    c.coinPiles ??= [];
    c.coinPiles.push({
      id: newId(),
      location: destination,
      coins: { ...carrier.coins },
    });
  }
  clearFeedAssignments(c, [id]);
  c.companions = c.companions.filter((x) => x.id !== id);
  releaseTransport(c, id);
}
export function mountCarrier(c: Character, id: string, riding: boolean) {
  const carrier = c.companions.find((x) => x.id === id);
  if (carrier && personCarrier(carrier.kind))
    throw new Error(
      "На человека нельзя сесть верхом: выберите животное или транспорт.",
    );
  if (!carrier || !isAccessible(c, id))
    throw new Error("Носильщик сейчас недоступен.");
  if (riding && carrier.draftFor)
    throw new Error("Сначала распрягите животное.");
  // Люди не бывают верховыми: их сохранённые признаки не переписываются.
  if (riding)
    for (const other of c.companions)
      if (!personCarrier(other.kind)) other.rider = false;
  carrier.rider = riding;
  if (riding) carrier.assignment = "mount";
  else if (carrier.assignment === "mount") carrier.assignment = "pack";
}
export function coinWallets(c: Character, location: string) {
  const wallets = c.moneyLocation === location ? [c.money] : [];
  wallets.push(
    ...(c.coinPiles ?? [])
      .filter((x) => x.location === location)
      .map((x) => x.coins),
  );
  const companion = c.companions.find((x) => x.id === location);
  if (companion) wallets.push(companion.coins);
  return wallets;
}
export function moveCoins(
  c: Character,
  source: string,
  destination: string,
  metal: "gold" | "silver" | "bronze",
  quantity: number,
) {
  const from = coinWallets(c, source);
  if (
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    sum(from.map((x) => x[metal])) < quantity ||
    source === destination ||
    !["self", "stashed", ...c.companions.map((x) => x.id)].includes(destination)
  )
    throw new Error("Укажите имеющиеся монеты и другого носильщика.");
  let to = coinWallets(c, destination)[0];
  if (!to) {
    to = { gold: 0, silver: 0, bronze: 0 };
    c.coinPiles ??= [];
    c.coinPiles.push({ id: newId(), location: destination, coins: to });
  }
  let left = quantity;
  for (const wallet of from) {
    const amount = Math.min(left, wallet[metal]);
    wallet[metal] -= amount;
    left -= amount;
  }
  to[metal] += quantity;
}
export function transferStock(
  c: Character,
  ids: string[],
  quantity: number,
  location: string,
  containerId = "",
) {
  const rows = [...new Set(ids)]
    .map((id) => owned(c).find((x) => x.id === id))
    .filter((x): x is Item => !!x);
  if (
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    sum(rows.map((x) => x.quantity)) < quantity
  )
    throw new Error("Укажите количество имеющегося запаса.");
  // Validate on a draft first so callers outside React also get an atomic command.
  const draft = structuredClone(c);
  let left = quantity;
  for (const item of rows) {
    const amount = Math.min(left, item.quantity);
    if (amount)
      transferItem(draft, item.id, amount, location, containerId, false);
    left -= amount;
  }
  Object.assign(c, draft);
}

/** Validates any voluntary editor change, including removal and property changes. */
export function validateInventoryTransition(
  before: Character,
  after: Character,
) {
  for (const item of before.items) {
    if (!refusesVoluntaryRemoval(before, item)) continue;
    const next = after.items.find((x) => x.id === item.id);
    if (
      !next ||
      next.quantity !== item.quantity ||
      next.status !== item.status ||
      next.location !== item.location ||
      !next.equipped ||
      next.containerId !== item.containerId ||
      JSON.stringify(next.sharedWith) !== JSON.stringify(item.sharedWith) ||
      next.magic.effectId !== item.magic.effectId ||
      next.magic.useKind !== item.magic.useKind ||
      next.magic.enchanted !== item.magic.enchanted
    )
      throw new Error(
        "Зелёный талисман нельзя снять добровольно. Зафиксируйте принудительное снятие или утрату по решению Рефери.",
      );
  }
}
export function editInventoryItem(
  c: Character,
  id: string,
  edit: (item: Item) => void,
) {
  const draft = structuredClone(c),
    item = draft.items.find((x) => x.id === id);
  if (!item) throw new Error("Предмет отсутствует.");
  edit(item);
  validateInventoryTransition(c, draft);
  Object.assign(c, draft);
}
export function setItemStatus(
  c: Character,
  id: string,
  status: Item["status"],
  reason = "",
) {
  const item = c.items.find((x) => x.id === id);
  if (!item) return;
  if (refusesVoluntaryRemoval(c, item)) {
    if (!reason.trim())
      throw new Error(
        "Укажите решение Рефери о принудительной утрате или уничтожении Зелёного талисмана.",
      );
    recordRuling(c, "Зелёный талисман: фактическая утрата", reason);
  }
  if (isCarrierItem(item)) {
    if (!reason.trim())
      throw new Error(
        "Распределите груз транспорта через удаление носильщика и укажите решение Рефери.",
      );
    throw new Error("Сначала удалите носильщика с распределением его груза.");
  }
  for (const content of containerContents(c, id)) content.containerId = "";
  item.status = status;
  item.equipped = false;
  item.primary = false;
}
