import { type Character, newId } from "../../model/character";
import {
  owned,
  containerType,
  makeItem,
  equipmentFamily,
  canEquip,
  ammunitionType,
  purchaseKey,
  isCarrierItem,
  itemDefinition,
  activeItems,
  containerContents,
} from "./items";
import { fillContainer } from "./supplies";
import { gearById } from "../../data";
import { payMoney, creditMoney, creditBronze, sum, coinCount } from "../core";
import {
  splitItem,
  equip,
  useWeapon,
  makePrimary,
  removeCarrier,
  clearFeedAssignments,
} from "./inventory";
import { releaseTransport } from "../harness";
import { refusesVoluntaryRemoval } from "../magic-items";
import { personCarrier } from "../logistics";

function autoFill(c: Character, kind: string) {
  for (const target of [...owned(c)])
    if (target.location === "self" && containerType(target) === kind)
      fillContainer(c, target.id);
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
        ...(d.armorLoad !== undefined ? { armorLoad: d.armorLoad } : {}),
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
  clearFeedAssignments(c, carrierIds);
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
      clearFeedAssignments(c, returned);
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
  // «Фактически получено бронзовых монет» — зачисляем ровно эти монеты, без размена.
  creditBronze(c.money, price);
  item.status = "given";
  item.equipped = false;
  item.primary = false;
}
/**
 * Продажа носильщика: груз и монеты переносятся к новому месту, введённые
 * бронзовые зачисляются как есть. Сумма проверяется до любых изменений листа.
 * Единственный путь для диалога удаления животного или транспорта: людей не
 * продают, их удаляет removeCarrier без выручки.
 */
export function sellCarrier(
  c: Character,
  id: string,
  destination: string,
  lost = false,
  price = 0,
) {
  const carrier = c.companions.find((x) => x.id === id);
  if (carrier && personCarrier(carrier.kind))
    throw new Error("Людей не продают: удалите носильщика без выручки.");
  if (!Number.isSafeInteger(price) || price < 0)
    throw new Error("Укажите фактическую неотрицательную цену.");
  removeCarrier(c, id, destination, lost);
  creditBronze(c.money, price);
}
