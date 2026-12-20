import { type Character, type Item, newId } from "../../model/character";
import {
  owned,
  containerType,
  isAccessible,
  containerCapacity,
  containerCount,
  ammunitionType,
  itemDefinition,
  waterAmount,
  waterskinCapacity,
  isCarrierItem,
  isFeedStock,
  makeItem,
} from "./items";
import { transferItem, splitItem, mergeItems } from "./inventory";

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
    const amount = waterAmount(item);
    if (!amount) throw new Error("Бурдюк пуст.");
    const remaining = Math.max(0, amount - 1 / waterskinCapacity(item));
    const target = item.quantity > 1 ? splitItem(c, id, 1) : item;
    setWater(c, target.id, remaining);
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

/** Assign bought or received feed to one animal without creating another item. */
export function assignFeed(
  c: Character,
  id: string,
  animalId: string,
  quantity?: number,
) {
  const item = owned(c).find((x) => x.id === id);
  if (!item || !isFeedStock(item))
    throw new Error("Выберите запас фуража или полученного корма.");
  if (animalId) {
    const animal = c.companions.find(
      (x) => x.id === animalId && x.kind === "animal",
    );
    if (!animal) throw new Error("Животное отсутствует в отряде.");
  }
  const amount = quantity ?? item.quantity;
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    amount > item.quantity
  )
    throw new Error("Укажите целое количество корма в пределах запаса.");
  const target =
    amount < item.quantity ? splitItem(c, id, amount) : item;
  if (animalId) target.feedFor = animalId;
  else delete target.feedFor;
  return target.id;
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
