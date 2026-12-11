import { releaseTransport } from "./harness";
import {
  savingBonus,
  releaseMagicContact,
  refusesVoluntaryRemoval,
} from "./magic-items";
import { gearById, type Gear } from "../data";
import {
  magicProperties,
  recordRuling,
  newId,
  type Character,
  type Item,
  type Trait,
} from "../model/character";
import {
  coinCount,
  plus,
  creditMoney,
  effectiveScores,
  modifiers,
  payMoney,
  strengthCategory,
  sum,
  woundLimit,
} from "./core";

export const itemDefinition = (item: Item): Gear =>
  item.custom ?? gearById[item.catalogId];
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
    releaseMagicContact(c, moving.id);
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
export function fillContainer(
  c: Character,
  id: string,
  sourceLocation = "self",
) {
  const target = owned(c).find((x) => x.id === id);
  if (!target || !containerType(target))
    throw new Error("Ёмкость отсутствует.");
  if (!isAccessible(c, sourceLocation) || !isAccessible(c, target.location))
    throw new Error(
      "Этот запас сейчас недоступен. Уточните обстоятельства с Рефери.",
    );
  let space = containerCapacity(target) - containerCount(c, id),
    moved = 0;
  for (const source of [...owned(c)]) {
    if (space <= 0) break;
    if (
      source.location !== sourceLocation ||
      source.containerId ||
      source.sharedWith.length ||
      ammunitionType(source) !== containerType(target)
    )
      continue;
    const amount = Math.min(space, source.quantity);
    transferItem(c, source.id, amount, target.location, id);
    space -= amount;
    moved += amount;
  }
  return moved;
}
function autoFill(c: Character, kind: string) {
  for (const target of [...owned(c)])
    if (target.location === "self" && containerType(target) === kind)
      fillContainer(c, target.id);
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
  if (!on) releaseMagicContact(c, item.id);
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
export function buyItem(
  c: Character,
  catalogId: string,
  packs = 1,
  destination = "self",
  wear = false,
) {
  if (!Number.isSafeInteger(packs) || packs <= 0 || packs > 10000)
    throw new Error("Укажите положительное целое число комплектов.");
  const d = gearById[catalogId];
  if (!d || d.priceBronze === null)
    throw new Error("Цена требует решения Рефери.");
  if (c.mode === "creation" && d.category === "service")
    throw new Error("Услуги приобретаются только во время кампании.");
  if (
    !["self", "stashed", ...c.companions.map((x) => x.id)].includes(destination)
  )
    throw new Error("Носильщик отсутствует.");
  const item = makeItem(catalogId),
    cost = d.priceBronze * packs;
  item.quantity = d.packSize * packs;
  item.paidBronze = cost;
  item.purchasePacks = packs;
  item.purchaseId = item.id;
  item.containerId = "";
  item.location = destination;
  payMoney(c.money, cost);
  if (d.category === "service") {
    item.status = "used";
    item.location = "stashed";
  }
  c.items.push(item);
  if (["animal", "transport"].includes(d.category)) {
    item.carrierIds = [];
    item.location = "stashed";
    for (let i = 0; i < packs; i++) {
      const carrierId = i === 0 ? item.id : newId();
      item.carrierIds.push(carrierId);
      c.companions.push({
        id: carrierId,
        name: d.name + (packs > 1 ? ` ${i + 1}` : ""),
        kind: d.category,
        capacity: d.capacity ?? 0,
        speed: d.speed ?? 0,
        roundSpeed: ["draft-horse", "warhorse", "camel"].includes(d.id)
          ? 24
          : 18,
        feed: d.feed ?? 0,
        water: d.water ?? 0,
        presence: "party",
        assignment: "pack",
        rider: false,
        passengers: 0,
        coins: { gold: 0, silver: 0, bronze: 0 },
        notes: d.body,
      });
    }
    return item.id;
  }
  const newItems = [item];
  if (containerType(item))
    while (item.quantity > 1) newItems.push(splitItem(c, item.id, 1));
  if (destination === "self" && (c.mode === "creation" || wear)) {
    for (const bought of newItems) {
      const family = equipmentFamily(bought);
      const conflict =
        family &&
        owned(c).some(
          (x) =>
            x.id !== bought.id &&
            x.location === "self" &&
            x.equipped &&
            equipmentFamily(x) === family,
        );
      if (
        canEquip(bought) &&
        (!conflict || wear) &&
        (d.category !== "weapon" || !ammunitionType(bought))
      )
        equip(c, bought.id, true);
      if (wear && d.category === "weapon") useWeapon(c, bought.id);
      if (
        d.category === "weapon" &&
        !ammunitionType(bought) &&
        !owned(c).some((x) => x.primary && x.location === "self")
      )
        makePrimary(c, bought.id);
    }
  }
  if (ammunitionType(item) && destination === "self")
    autoFill(c, ammunitionType(item));
  if (containerType(item) && destination === "self")
    autoFill(c, containerType(item));
  return item.id;
}
export function returnPurchase(c: Character, id: string) {
  const item = c.items.find((x) => x.id === id);
  if (!item) return;
  const reason = purchaseReturnReason(c, id);
  if (reason) throw new Error(reason);
  const receipt = c.items.filter((x) => purchaseKey(x) === purchaseKey(item));
  const carrierIds = new Set(
    receipt.flatMap((x) => x.carrierIds ?? (isCarrierItem(x) ? [x.id] : [])),
  );
  const removed = new Set(receipt.map((x) => x.id));
  // Cancelling an empty-container purchase must never delete separately bought ammunition.
  for (const contents of c.items)
    if (contents.containerId && removed.has(contents.containerId))
      contents.containerId = "";
  creditMoney(c.money, sum(receipt.map((x) => x.paidBronze)));
  c.items = c.items.filter((x) => !removed.has(x.id));
  c.companions = c.companions.filter((x) => !carrierIds.has(x.id));
  for (const x of c.companions)
    if (x.draftFor && carrierIds.has(x.draftFor))
      releaseTransport(c, x.draftFor);
  if (removed.has(c.combat.activeWeaponId ?? "")) c.combat.activeWeaponId = "";
  if (receipt.some((x) => itemDefinition(x).category === "armor" && x.equipped))
    c.combat.closedHelmet = activeItems(c).some(
      (x) =>
        itemDefinition(x).category === "armor" &&
        (itemDefinition(x).defense ?? 0) >= 3,
    );
}

/** Historical receipts, never inheritance or subsequently received stock. */
export function purchaseReturnReason(c: Character, id: string): string {
  if (c.mode !== "creation") return "В кампании укажите реальную цену продажи.";
  const item = c.items.find((x) => x.id === id);
  if (!item) return "Покупка уже отменена.";
  const receipt = c.items.filter((x) => purchaseKey(x) === purchaseKey(item));
  if (receipt.some((x) => refusesVoluntaryRemoval(c, x)))
    return "Зелёный талисман нельзя снять добровольно.";
  const packs = sum(receipt.map((x) => x.purchasePacks));
  if (packs <= 0) return "Эта вещь получена вне начальной закупки.";
  const expected = packs * itemDefinition(item).packSize;
  if (
    receipt.some((x) => x.status !== "owned" || x.purchaseAltered) ||
    Math.abs(sum(receipt.map((x) => x.quantity)) - expected) > 1e-6
  )
    return "Покупка израсходована, передана, утрачена или изменена; безопасная отмена невозможна.";
  const carriers = new Set(
    receipt.flatMap((x) => x.carrierIds ?? (isCarrierItem(x) ? [x.id] : [])),
  );
  if (
    c.items.some(
      (x) =>
        carriers.has(x.location) || x.sharedWith.some((y) => carriers.has(y)),
    ) ||
    carriers.has(c.moneyLocation) ||
    (c.coinPiles ?? []).some(
      (x) => carriers.has(x.location) && coinCount(x.coins),
    ) ||
    c.companions.some((x) => carriers.has(x.id) && coinCount(x.coins))
  )
    return "Сначала переместите груз и монеты с этого носильщика.";
  if (
    isCarrierItem(item) &&
    sum(receipt.map((x) => x.carrierIds?.length ?? 0)) !== expected
  )
    return "Часть купленных носильщиков уже отсутствует.";
  return "";
}

/** One check shared by the counter, receipt view and mutation. */
export function purchasePackReturnReason(c: Character, id: string): string {
  const reason = purchaseReturnReason(c, id);
  if (reason) return reason;
  const item = c.items.find((x) => x.id === id)!;
  const receipt = c.items.filter((x) => purchaseKey(x) === purchaseKey(item));
  const packs = sum(receipt.map((x) => x.purchasePacks));
  const paid = sum(receipt.map((x) => x.paidBronze));
  if (
    Math.abs(packs - Math.round(packs)) > 1e-6 ||
    !Number.isInteger(paid / Math.round(packs))
  )
    return "Эту покупку можно отменить только целиком через историю закупки.";
  return "";
}

/** Cancel one paid pack, including packs split over different locations. */
export function undoPurchasePack(c: Character, id: string) {
  const reason = purchasePackReturnReason(c, id);
  if (reason) throw new Error(reason);
  const item = c.items.find((x) => x.id === id)!;
  const receipt = c.items.filter((x) => purchaseKey(x) === purchaseKey(item));
  const packs = sum(receipt.map((x) => x.purchasePacks));
  const paid = sum(receipt.map((x) => x.paidBronze));
  if (Math.round(packs) === 1) return returnPurchase(c, id);
  const refund = paid / Math.round(packs);
  let left = itemDefinition(item).packSize;
  const removed = new Set<string>();
  // Spare units go first; the existing main weapon is preserved where possible.
  const parts = [...receipt].sort(
    (a, b) => Number(a.equipped || a.primary) - Number(b.equipped || b.primary),
  );
  for (const part of parts) {
    const quantity = Math.min(left, part.quantity);
    if (!quantity) continue;
    if (isCarrierItem(part)) {
      const ids = part.carrierIds ?? [part.id];
      const returned = ids.slice(-quantity);
      c.companions = c.companions.filter((x) => !returned.includes(x.id));
      for (const carrier of c.companions)
        if (returned.includes(carrier.draftFor ?? ""))
          releaseTransport(c, carrier.draftFor!);
      part.carrierIds = ids.filter((x) => !returned.includes(x));
    }
    part.quantity -= quantity;
    left -= quantity;
    if (!part.quantity) removed.add(part.id);
  }
  for (const x of c.items)
    if (removed.has(x.containerId ?? "")) x.containerId = "";
  c.items = c.items.filter((x) => !removed.has(x.id));
  if (removed.has(c.combat.activeWeaponId ?? "")) c.combat.activeWeaponId = "";
  const remaining = receipt.filter((x) => !removed.has(x.id));
  const units = sum(remaining.map((x) => x.quantity));
  let rest = paid - refund;
  remaining.forEach((x, i) => {
    x.purchasePacks = x.quantity / itemDefinition(x).packSize;
    x.paidBronze =
      i === remaining.length - 1
        ? rest
        : Math.floor(((paid - refund) * x.quantity) / units);
    rest -= x.paidBronze;
  });
  creditMoney(c.money, refund);
}
export function changePurchasePacks(c: Character, id: string, packs: number) {
  const item = c.items.find((x) => x.id === id);
  if (!item) return;
  if (c.mode !== "creation" || !Number.isSafeInteger(packs) || packs < 0)
    throw new Error(
      "В начале меняйте целое количество приобретаемых комплектов.",
    );
  const d = itemDefinition(item);
  if (d.priceBronze === null || isCarrierItem(item))
    throw new Error("Измените покупку через отмену и повторную закупку.");
  if (
    item.purchaseAltered ||
    c.items.filter((x) => purchaseKey(x) === purchaseKey(item)).length !== 1 ||
    item.quantity !== item.purchasePacks * d.packSize
  )
    throw new Error(
      "Покупка уже разделена или израсходована. Отмените исходную покупку целиком.",
    );
  const delta = packs - item.purchasePacks;
  if (d.category === "service" && delta > 0)
    throw new Error("Услуги приобретаются только во время кампании.");
  if (delta < 0) {
    const reason = purchasePackReturnReason(c, id);
    if (reason) throw new Error(reason);
  }
  const unitPrice =
    delta < 0 ? item.paidBronze / item.purchasePacks : d.priceBronze;
  const cost = Math.abs(delta) * unitPrice;
  if (delta > 0) payMoney(c.money, cost);
  else creditMoney(c.money, cost);
  item.quantity += delta * d.packSize;
  item.purchasePacks = packs;
  item.paidBronze += delta * unitPrice;
  if (!item.quantity) {
    item.status = "used";
    item.equipped = false;
    item.primary = false;
  } else if (item.equipped && equipmentFamily(item) && item.quantity > 1)
    equip(c, item.id, true);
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
    }
    item.sharedWith = item.sharedWith.filter((x) => x !== id);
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
  c.companions = c.companions.filter((x) => x.id !== id);
  releaseTransport(c, id);
}
export function sellItem(c: Character, id: string, price: number) {
  const item = c.items.find((x) => x.id === id);
  if (!item || item.status !== "owned") return;
  if (item.location === "self" && refusesVoluntaryRemoval(c, item))
    throw new Error(
      "Зелёный талисман удерживает носителя без колдовства: добровольно продать или передать его нельзя.",
    );
  if (!Number.isSafeInteger(price) || price < 0)
    throw new Error("Укажите фактическую неотрицательную цену.");
  if (isCarrierItem(item)) {
    const carrierIds = item.carrierIds ?? [id];
    for (const carrierId of carrierIds) {
      if (
        c.items.some(
          (x) => x.location === carrierId || x.sharedWith.includes(carrierId),
        ) ||
        c.moneyLocation === carrierId ||
        (c.coinPiles ?? []).some(
          (x) => x.location === carrierId && coinCount(x.coins) > 0,
        ) ||
        c.companions.some((x) => x.id === carrierId && coinCount(x.coins))
      )
        throw new Error("Сначала распределите груз и монеты животного.");
    }
    for (const carrierId of [...carrierIds])
      removeCarrier(c, carrierId, "stashed");
  }
  if (c.combat.activeWeaponId === id) c.combat.activeWeaponId = "";
  for (const contents of containerContents(c, id)) contents.containerId = "";
  creditMoney(c.money, price);
  releaseMagicContact(c, item.id);
  item.status = "given";
  item.equipped = false;
  item.primary = false;
}
export function scores(c: Character): Record<Trait, number> {
  return effectiveScores(c);
}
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
        d.loadGroup === "rations" ? "Дневные рационы" : item.name,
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
export function sailSpeedMultiplier(c: Character, id: string) {
  return c.magic.effects.some(
    (e) =>
      e.active &&
      e.application === "sails" &&
      e.carrierId === id &&
      !e.reviewRequired?.length,
  )
    ? 2
    : 1;
}
export function carrierLoads(c: Character) {
  const loads = c.companions.map((carrier) => {
    const cargo = inventoryLoad(c, carrier.id);
    const rider = carrier.rider ? 10 + inventoryLoad(c, "self", true).load : 0;
    const load = cargo.load + rider + carrier.passengers * 10;
    const state = encumbrance(load, carrier.capacity);
    return {
      ...carrier,
      load,
      unknown: cargo.unknown,
      riderLoad: rider,
      encumbranceName: state.name,
      rank: state.rank,
      factor: state.factor,
      actualSpeed:
        (carrier.presence ?? "party") !== "party"
          ? 0
          : carrier.speed * state.factor,
      actualRoundSpeed: carrier.roundSpeed * state.factor,
      run: state.rank >= 2 ? null : carrier.roundSpeed * 2 * state.factor,
      present: (carrier.presence ?? "party") === "party",
      unsafe: carrier.kind === "transport" && load > carrier.capacity,
    };
  });
  for (const transport of loads.filter((x) => x.kind === "transport")) {
    const definition = c.items.find(
      (x) => x.carrierIds?.includes(transport.id) || x.id === transport.id,
    );
    const kind = definition ? itemDefinition(definition).id : "";
    if (kind === "boat") {
      transport.actualSpeed = transport.present
        ? (transport.upstream ? 2 : transport.speed) *
          transport.factor *
          sailSpeedMultiplier(c, transport.id)
        : 0;
      continue;
    }
    const allowed =
      kind === "cart"
        ? ["mule", "draft-horse", "warhorse"]
        : kind === "wagon"
          ? ["draft-horse", "warhorse"]
          : null;
    const draft = loads.filter(
      (x) =>
        x.kind === "animal" &&
        x.present &&
        !x.rider &&
        x.draftFor === transport.id &&
        (!allowed ||
          c.items.some(
            (i) =>
              (i.carrierIds?.includes(x.id) || i.id === x.id) &&
              allowed.includes(itemDefinition(i).id),
          )),
    );
    const invalid =
      (kind === "cart" && draft.length !== 1) ||
      (kind === "wagon" && (draft.length < 1 || draft.length > 2));
    transport.actualSpeed =
      !draft.length || invalid
        ? 0
        : Math.min(transport.actualSpeed, ...draft.map((x) => x.actualSpeed));
    transport.actualRoundSpeed =
      !draft.length || invalid
        ? 0
        : Math.min(
            transport.actualRoundSpeed,
            ...draft.map((x) => x.actualRoundSpeed),
          );
  }
  return loads;
}
export type DefenseContext =
  | "melee"
  | "heavy"
  | "ranged"
  | "piercing-close"
  | "special-piercing";
/** Base defense never inherits opponent facts from a saved character. Contextual bonuses require explicit arguments. */
export function defense(
  c: Character,
  context: DefenseContext = "melee",
  weaponId = c.combat.activeWeaponId,
  attackerHasMagic = false,
) {
  const active = activeItems(c),
    str = strengthCategory(scores(c).strength);
  const armor = active.find((x) => itemDefinition(x).category === "armor");
  const shield = active.find((x) => itemDefinition(x).category === "shield");
  const main = owned(c).find(
    (x) =>
      x.location === "self" &&
      (weaponId === undefined ? x.primary : x.id === weaponId),
  );
  const mainDef = main ? itemDefinition(main) : null;
  const twoHands = main && (main.hands === "two" || mainDef?.twoHanded);
  const armorDef = armor ? (itemDefinition(armor).defense ?? 0) : 0;
  const armorApplies =
    !!armor &&
    !c.combat.knockedDown &&
    !c.combat.blind &&
    !c.combat.paralyzed &&
    !(armorDef === 1 && context !== "melee") &&
    !(armorDef === 2 && context === "piercing-close");
  const shieldApplies =
    !!shield &&
    !twoHands &&
    !c.combat.paralyzed &&
    (itemDefinition(shield).grade ?? 0) <= str &&
    !(
      shield.catalogId === "buckler" &&
      ["ranged", "piercing-close"].includes(context)
    );
  const shieldReason = !shield
    ? "Щит не подготовлен"
    : twoHands
      ? "Выбранное оружие требует двух рук"
      : c.combat.paralyzed
        ? "Паралич не позволяет использовать щит"
        : (itemDefinition(shield).grade ?? 0) > str
          ? "Недостаточная Сила для этого щита"
          : !shieldApplies
            ? "Щит не защищает от этого вида атаки"
            : "";
  const equipmentState = {
    armorId: armor?.id,
    shieldId: shield?.id,
    shieldApplies,
    shieldReason,
  };
  const physicalActive = active.filter(
    (x) =>
      (x !== shield || shieldApplies) &&
      (itemDefinition(x).category !== "weapon" || x === main),
  );
  const magicDefense = Math.max(
    0,
    ...physicalActive.map((x) =>
      Math.max(
        x.magic.defense,
        attackerHasMagic && x.magic.effectId === "Колокольчики" ? 2 : 0,
      ),
    ),
  );
  const magicalRight = physicalActive.some((x) => x.magic.grantsDefense);
  const magicSave = savingBonus(c, "magic").bonus;
  if (context === "special-piercing") {
    const magicalArmor = [armor, shieldApplies ? shield : undefined].filter(
      (x): x is Item => !!x && x.magic.enchanted,
    );
    return {
      ...equipmentState,
      components:
        magicDefense > 0
          ? magicalArmor
              .filter(
                (x) =>
                  x.magic.M ===
                  Math.max(0, ...magicalArmor.map((x) => x.magic.M)),
              )
              .map((x) => ({
                name: x.name + " (М)",
                modifier: x.magic.M,
                id: x.id,
              }))
          : [],
      right: magicalArmor.length > 0,
      modifier: Math.max(0, ...magicalArmor.map((x) => x.magic.M)),
      magicSave,
      detail:
        "Особое пробитие: только наибольшая М зачарованного доспеха/щита, включая М 0.",
    };
  }
  const helmet = armorDef >= 3 && !c.combat.closedHelmet ? -1 : 0;
  const heavy = ["heavy", "piercing-close"].includes(context) ? -1 : 0;
  const axe = main?.catalogId === "greataxe" ? -1 : 0;
  const armorBonus = armorApplies ? armorDef + helmet : 0;
  const shieldBonus = shieldApplies
    ? (itemDefinition(shield!).defense ?? 0)
    : 0;
  const components: { name: string; modifier: number; id?: string }[] = [];
  if (armorApplies && armor)
    components.push({ name: armor.name, modifier: armorDef, id: armor.id });
  if (armorApplies && helmet)
    components.push({ name: "Без закрытого шлема", modifier: helmet });
  if (shieldBonus && shield)
    components.push({
      name: shield.name,
      modifier: shieldBonus,
      id: shield.id,
    });
  if (magicDefense) {
    const source = physicalActive.find(
      (x) =>
        Math.max(
          x.magic.defense,
          attackerHasMagic && x.magic.effectId === "Колокольчики" ? 2 : 0,
        ) === magicDefense,
    );
    components.push({
      name: source?.name ?? "Магическая защита",
      modifier: magicDefense,
      id: source?.id,
    });
  }
  if (heavy)
    components.push({ name: "Тяжёлое оружие противника", modifier: heavy });
  if (axe) components.push({ name: "Двуручный топор в руках", modifier: axe });
  if (modifiers(c).defense)
    components.push({
      name: "Состояние персонажа",
      modifier: modifiers(c).defense,
    });
  return {
    ...equipmentState,
    components,
    right: armorApplies || shieldApplies || magicalRight,
    modifier:
      armorBonus +
      shieldBonus +
      magicDefense +
      heavy +
      axe +
      modifiers(c).defense,
    magicSave,
    detail:
      (components.length
        ? components.map((x) => `${x.name}: ${plus(x.modifier)}`).join("; ") +
          "."
        : "Нет применимых прибавок к защите.") +
      " Ослабление и Усталость не уменьшают БЗ.",
  };
}
export function lifeSavior(c: Character) {
  return activeItems(c).some((x) => x.magic.gift === "Спаситель жизни");
}
export function addWounds(c: Character, amount: number) {
  if (!Number.isFinite(amount) || amount < 0)
    throw new Error("Укажите неотрицательное число ранений.");
  if (amount > 0 && c.vitals.lifeSaviorTriggered) c.vitals.dead = true;
  c.vitals.wounds += amount;
  if (
    c.vitals.wounds >= woundLimit(c) &&
    woundLimit(c) > 0 &&
    lifeSavior(c) &&
    !c.vitals.dead
  )
    c.vitals.lifeSaviorTriggered = true;
  else if (c.vitals.wounds >= woundLimit(c) && !c.vitals.lifeSaviorTriggered)
    c.vitals.dead = true;
}
export function healWounds(c: Character, amount: number) {
  if (healthStatus(c) === "Погиб")
    throw new Error(
      "Обычное лечение не возвращает погибшего к жизни. Особое восстановление оформите решением Рефери.",
    );
  c.vitals.wounds = Math.max(0, c.vitals.wounds - amount);
  if (c.vitals.wounds < woundLimit(c)) c.vitals.lifeSaviorTriggered = false;
}
export function healthStatus(c: Character) {
  if (c.vitals.dead || woundLimit(c) <= 0) return "Погиб";
  if (c.vitals.lifeSaviorTriggered)
    return lifeSavior(c) ? "Жив благодаря мечу; недееспособен" : "Погиб";
  return c.vitals.wounds >= woundLimit(c)
    ? "Погиб"
    : c.vitals.wounds > 0
      ? "Ранен"
      : "Здоров";
}
export function equipmentWarnings(c: Character) {
  const warnings: string[] = [];
  const category = strengthCategory(scores(c).strength),
    worn = activeItems(c);
  for (const item of worn) {
    const d = itemDefinition(item);
    if ((d.grade ?? 0) > category)
      warnings.push(
        `${item.name}: категория выше допустимой. ${d.category === "weapon" ? "Штраф −1 к БА за каждую лишнюю категорию; особые преимущества недоступны." : d.category === "armor" ? "Защита сохраняется; скорость не выше половины. −2 к действиям, требующим движения, определяет Рефери." : "Обычный БЗ щита недоступен; возможно переносимое укрытие."}`,
      );
  }
  for (const item of owned(c))
    if (item.magic.profilePending)
      warnings.push(
        `${item.name}: конкретный профиль клинка ещё не определён с Рефери.`,
      );
  const primary = worn.find((x) =>
    c.combat.activeWeaponId === undefined
      ? x.primary
      : x.id === c.combat.activeWeaponId,
  );
  if (
    primary &&
    (itemDefinition(primary).twoHanded || primary.hands === "two") &&
    worn.some((x) => itemDefinition(x).category === "shield")
  )
    warnings.push(
      "Двуручный хват занимает обе руки: щит не предоставляет обычной защиты.",
    );
  if (movement(c).unknown.length)
    warnings.push(
      "Не определена Нагрузка: " +
        movement(c).unknown.join(", ") +
        ". Укажите Нагрузку всей строки или условия перевозки.",
    );
  for (const carrier of carrierLoads(c))
    if (carrier.unsafe)
      warnings.push(
        `${carrier.name}: превышена безопасная вместимость транспорта.`,
      );
  if (sum(c.companions.map((x) => (x.rider ? 1 : 0))) > 1)
    warnings.push("Одновременно выбран более чем один скакун для персонажа.");
  return warnings;
}

export function setWater(c: Character, id: string, level: number) {
  const item = owned(c).find((x) => x.id === id);
  if (
    !item ||
    itemDefinition(item).id !== "waterskin" ||
    !Number.isFinite(level) ||
    level < 0 ||
    level > 1
  )
    throw new Error("Укажите наполненность бурдюка от 0 до 1.");
  item.waterLevel = level;
  item.full = level > 0;
}
export function consumeSupply(c: Character, id: string) {
  const item = c.items.find((x) => x.id === id);
  if (!item || item.quantity <= 0 || item.status !== "owned")
    throw new Error("Запас израсходован.");
  if (!isAccessible(c, item.location))
    throw new Error("Этот запас сейчас недоступен.");
  if (itemDefinition(item).id === "waterskin") {
    if (!waterAmount(item)) throw new Error("Бурдюк пуст.");
    const empty = item.quantity > 1 ? splitItem(c, id, 1) : item;
    setWater(c, empty.id, 0);
  } else {
    if (item.purchasePacks > 0) item.purchaseAltered = true;
    item.quantity--;
    if (!item.quantity) {
      item.status = "used";
      item.equipped = false;
      item.primary = false;
    }
  }
}

export function stockAdditionReason(
  c: Character,
  id: string,
  quantity = 1,
): string {
  const item = c.items.find((x) => x.id === id);
  if (!item || !["owned", "used"].includes(item.status))
    return "Запас утрачен или передан.";
  if (c.mode === "creation")
    return "Во время создания количество покупок меняется в магазине.";
  if (
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    !Number.isSafeInteger(item.quantity + quantity)
  )
    return "Укажите положительное целое количество.";
  if (item.location !== "stashed" && !isAccessible(c, item.location))
    return "Этот запас сейчас недоступен.";
  if (item.containerId) {
    const container = owned(c).find((x) => x.id === item.containerId);
    if (
      !container ||
      container.location !== item.location ||
      containerType(container) !== ammunitionType(item)
    )
      return "Уточните место хранения боеприпасов.";
    if (
      containerCount(c, container.id) + quantity >
      containerCapacity(container)
    )
      return "Ёмкость заполнена. Запишите полученное отдельным запасом или освободите место.";
  }
  return "";
}

/** Record an explicit receipt of units in this exact stock; never buy or transfer. */
export function recordReceivedStock(c: Character, id: string, quantity = 1) {
  const reason = stockAdditionReason(c, id, quantity);
  if (reason) throw new Error(reason);
  const item = c.items.find((x) => x.id === id)!;
  if (
    itemDefinition(item).id === "waterskin" ||
    containerType(item) ||
    isCarrierItem(item)
  )
    throw new Error("Для этой вещи используйте специальное действие.");
  if (item.purchasePacks > 0) item.purchaseAltered = true;
  item.quantity += quantity;
  item.status = "owned";
}
/** Bookkeeping and storage do not define ammunition properties. Extensions do. */
export function ammunitionSignature(item: Item): string {
  const properties = { ...item } as Record<string, unknown>;
  for (const key of [
    "id",
    "catalogId",
    "custom",
    "quantity",
    "location",
    "containerId",
    "paidBronze",
    "purchasePacks",
    "purchaseId",
    "purchaseAltered",
    "status",
    "equipped",
    "primary",
    "hands",
    "sharedWith",
    "carrierIds",
  ])
    delete properties[key];
  if (!properties.material) delete properties.material;
  const definition = { ...itemDefinition(item) } as Record<string, unknown>;
  for (const key of ["id", "name", "priceBronze", "priceText", "line"])
    delete definition[key];
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => [k, canonical(v)]),
      );
    return value;
  };
  return JSON.stringify(canonical({ properties, definition }));
}
export function ammunitionVariants(c: Character, kind: string) {
  const variants = new Map<
    string,
    { key: string; items: Item[]; quantity: number }
  >();
  const stock = owned(c)
    .filter((x) => ammunitionType(x) === kind && x.location === "self")
    .sort((a, b) => Number(!!b.containerId) - Number(!!a.containerId));
  for (const item of stock) {
    const key = ammunitionSignature(item);
    const variant = variants.get(key) ?? { key, items: [], quantity: 0 };
    variant.items.push(item);
    variant.quantity += item.quantity;
    variants.set(key, variant);
  }
  return [...variants.values()];
}
export function spendAmmunition(c: Character, kind: string, id?: string) {
  const variants = ammunitionVariants(c, kind);
  if (!id && variants.length > 1)
    throw new Error("Выберите разновидность расходуемых боеприпасов.");
  const stock = variants.flatMap((x) => x.items);
  const item = id
    ? stock.find((x) => x.id === id)
    : (stock.find((x) => !!x.containerId) ?? stock[0]);
  if (!item) throw new Error("Нет доступных боеприпасов.");
  consumeSupply(c, item.id);
}
export function recoverAmmunition(
  c: Character,
  kind: string,
  quantity: number,
  templateId?: string,
) {
  if (!Number.isSafeInteger(quantity) || quantity <= 0)
    throw new Error("Укажите фактически подобранное количество.");
  if (templateId) {
    const stock = c.items.find((x) => x.id === templateId);
    if (!stock || ammunitionType(stock) !== kind)
      throw new Error("Указанный запас боеприпасов отсутствует.");
    return recordReceivedStock(c, templateId, quantity);
  }
  const item = makeItem(kind);
  item.id = newId();
  item.purchaseId = item.id;
  item.purchasePacks = 0;
  item.paidBronze = 0;
  item.quantity = quantity;
  item.status = "owned";
  item.location = "self";
  item.containerId = "";
  item.equipped = false;
  item.primary = false;
  item.sharedWith = [];
  if (!ammunitionType(item))
    throw new Error("Это не боеприпасы или метательное оружие.");
  c.items.push(item);
  mergeItems(c, item.id);
}
export function mountCarrier(c: Character, id: string, riding: boolean) {
  const carrier = c.companions.find((x) => x.id === id);
  if (!carrier || !isAccessible(c, id))
    throw new Error("Носильщик сейчас недоступен.");
  if (riding && carrier.draftFor)
    throw new Error("Сначала распрягите животное.");
  if (riding) for (const other of c.companions) other.rider = false;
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
export function logistics(c: Character) {
  const available = owned(c).filter((x) => isAccessible(c, x.location));
  const food = sum(
    available
      .filter((x) => itemDefinition(x).loadGroup === "rations")
      .map((x) => x.quantity),
  );
  const water = sum(
    available
      .filter((x) => itemDefinition(x).id === "waterskin")
      .map((x) => x.quantity * waterAmount(x)),
  );
  const animals = c.companions.filter(
    (x) => x.kind === "animal" && isAccessible(c, x.id),
  );
  const personalFood = c.vitals.foodFactor,
    personalWater = c.vitals.waterFactor;
  const consumers = [
    {
      id: "self",
      name: c.identity.name || "Персонаж",
      foodRate: personalFood,
      waterRate: personalWater,
      foodDays: Math.floor(food / personalFood),
    },
  ];
  for (const animal of animals) {
    const feed = sum(
      available.filter((x) => x.feedFor === animal.id).map((x) => x.quantity),
    );
    consumers.push({
      id: animal.id,
      name: animal.name,
      foodRate: animal.feed,
      waterRate: animal.water * c.vitals.waterFactor,
      foodDays: animal.feed ? Math.floor(feed / animal.feed) : 0,
    });
  }
  const waterRate = sum(consumers.map((x) => x.waterRate));
  return {
    food,
    water,
    waterRate,
    waterDays: Math.floor(water / waterRate),
    consumers,
    available,
  };
}
export function logisticsWarnings(c: Character) {
  return logisticsRecommendations(c).map((x) => x.text);
}
export function partyMovement(c: Character) {
  const loads = carrierLoads(c).filter((x) => x.present);
  const riding = loads.find((x) => x.rider);
  const speeds = [riding ? riding.actualSpeed : movement(c).day];
  const restrictions: string[] = [];
  for (const carrier of loads) {
    let speed = carrier.actualSpeed;
    if (carrier.kind === "transport") {
      const item = c.items.find((x) => x.carrierIds?.includes(carrier.id));
      if (itemDefinitionSafe(item)?.id === "boat") {
        if (carrier.upstream)
          speed = 2 * carrier.factor * sailSpeedMultiplier(c, carrier.id);
        restrictions.push("Лодке нужен водный маршрут.");
      } else {
        const draft = loads.filter((x) => x.draftFor === carrier.id);
        if (!draft.length) {
          speed = 0;
          restrictions.push(`${carrier.name}: не указана упряжка.`);
        } else speed = Math.min(speed, ...draft.map((x) => x.actualSpeed));
        restrictions.push("Транспорту нужен проходимый путь.");
      }
      if (carrier.unsafe)
        restrictions.push(`${carrier.name}: превышена безопасная вместимость.`);
    }
    speeds.push(speed);
  }
  return { day: Math.min(...speeds), restrictions: [...new Set(restrictions)] };
}
function itemDefinitionSafe(item?: Item) {
  return item ? itemDefinition(item) : undefined;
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
export function inventoryName(item: Item) {
  return item.name;
}

export interface Recommendation {
  id: string;
  context: string;
  text: string;
}
export function logisticsRecommendations(c: Character): Recommendation[] {
  const out: Recommendation[] = [],
    items = owned(c),
    available = items.filter((x) => isAccessible(c, x.location)),
    l = logistics(c);
  const add = (id: string, text: string, context = "travel") =>
    out.push({ id, text, context });
  const has = (id: string) =>
    available.some((x) => itemDefinition(x).id === id);
  const absent = (id: string) =>
    items.some(
      (x) => itemDefinition(x).id === id && !isAccessible(c, x.location),
    );
  if (!has("torches") && !has("lantern"))
    add(
      "light",
      absent("torches") || absent("lantern")
        ? "Источники света находятся у отсутствующего носильщика."
        : "Нет источника света: предусмотрите факел или фонарь.",
    );
  if (has("lantern") && !has("oil"))
    add("oil", "Для фонаря нужен доступный запас масла.");
  const skins = available.filter((x) => itemDefinition(x).id === "waterskin"),
    capacity = sum(skins.map((x) => x.quantity));
  if (!capacity)
    add("water", "Нет доступных бурдюков: предусмотрите запас воды.");
  else if (!l.water) add("water", "Бурдюки пусты: наполните их перед дорогой.");
  else if (l.water < l.waterRate)
    add(
      "water",
      capacity < l.waterRate
        ? "Вместимость бурдюков меньше суточной потребности отряда."
        : "Запас воды не покрывает суточную потребность отряда: наполните бурдюки.",
    );
  if (!l.food)
    add(
      "food",
      items.some((x) => itemDefinition(x).loadGroup === "rations")
        ? "Дорожная пища находится у отсутствующего носильщика."
        : "Нет доступной дорожной пищи.",
    );
  for (const kind of ["arrows", "bolts"]) {
    const weapon = available.some((x) =>
      kind === "bolts"
        ? itemDefinition(x).training === "crossbow"
        : /bow$/.test(itemDefinition(x).training ?? "") &&
          itemDefinition(x).training !== "crossbow",
    );
    const ammo = available.filter((x) => ammunitionType(x) === kind),
      self = ammo.filter((x) => x.location === "self"),
      boxes = available.filter((x) => containerType(x) === kind);
    if (weapon && !ammo.length)
      add(
        "ammo:" + kind,
        `Нет доступных ${kind === "arrows" ? "стрел" : "болтов"}${items.some((x) => ammunitionType(x) === kind) ? ": запас у отсутствующего носильщика" : ""}.`,
      );
    else if (weapon && ammo.length && !self.length)
      add(
        "combat:" + kind,
        "Боеприпасы есть в экспедиции; перед схваткой переложите их к Персонажу.",
        "combat",
      );
    if (ammo.length && !boxes.length)
      add(
        "container:" + kind,
        kind === "arrows"
          ? "Стрелы есть, но нет колчана."
          : "Болты есть, но нет чехла.",
      );
    if (
      boxes.some(
        (x) =>
          x.location === "self" &&
          containerCount(c, x.id) < containerCapacity(x),
      ) &&
      self.some((x) => !x.containerId)
    )
      add(
        "refill:" + kind,
        kind === "arrows"
          ? "В колчане есть место: пополните его из запасных стрел."
          : "В чехле есть место: пополните его из запасных болтов.",
        "combat",
      );
  }
  for (const a of l.consumers.slice(1))
    if (!a.foodDays)
      add(
        "feed:" + a.id,
        `${a.name}: нет суточного запаса корма. Выпас определяет Рефери.`,
      );
  for (const t of carrierLoads(c).filter(
    (x) => x.kind === "transport" && x.present,
  )) {
    const item = c.items.find(
      (x) => x.carrierIds?.includes(t.id) || x.id === t.id,
    );
    const kind = item ? itemDefinition(item).id : "";
    if (kind !== "boat" && t.actualSpeed === 0)
      add(
        "harness:" + t.id,
        `${t.name}: не назначена совместимая доступная упряжка.`,
      );
  }
  const personal = movement(c);
  if (personal.rank)
    add(
      "burden:self",
      personal.rank === 2
        ? "Персонаж перегружен: перераспределите груз."
        : "Персонаж обременён: можно перераспределить груз.",
    );
  for (const a of carrierLoads(c))
    if (a.unsafe || a.rank)
      add(
        "burden:" + a.id,
        `${a.name}: ${a.unsafe ? "превышена безопасная вместимость транспорта" : a.encumbranceName}.`,
      );
  return out;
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
  if (!item.equipped || item.status !== "owned" || item.quantity <= 0)
    releaseMagicContact(draft, id);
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
  releaseMagicContact(c, id);
  for (const content of containerContents(c, id)) content.containerId = "";
  item.status = status;
  item.equipped = false;
  item.primary = false;
}
