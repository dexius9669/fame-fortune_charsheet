import { gearById, type Gear } from "../data";
import { educationResult } from "./education";
import {
  magicProperties,
  newId,
  type Character,
  type Item,
  type Trait,
} from "../model/character";
import {
  coinCount,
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
    full: false,
    loadOverride: null,
    magic: magicProperties(),
    notes: "",
    sharedWith: [],
  };
}
export function buyItem(c: Character, catalogId: string, packs = 1) {
  if (!Number.isSafeInteger(packs) || packs <= 0)
    throw new Error("Укажите положительное целое число комплектов.");
  const d = gearById[catalogId];
  if (!d || d.priceBronze === null)
    throw new Error("Цена требует решения Рефери.");
  const cost = d.priceBronze * packs;
  payMoney(c.money, cost);
  const existing = owned(c).find(
    (x) =>
      x.catalogId === catalogId &&
      x.paidBronze >= 0 &&
      !x.magic.enchanted &&
      x.location === "self" &&
      !["animal", "transport"].includes(d.category),
  );
  if (existing) {
    existing.quantity += d.packSize * packs;
    existing.paidBronze += cost;
    existing.purchasePacks += packs;
    return;
  }
  const item = makeItem(catalogId);
  item.quantity = d.packSize * packs;
  item.paidBronze = cost;
  item.purchasePacks = packs;
  if (d.category === "service") {
    item.status = "used";
    item.location = "stashed";
  }
  c.items.push(item);
  if (["animal", "transport"].includes(d.category)) {
    item.carrierIds = [];
    item.location = "stashed";
    // Animals and vehicles are individual carriers, even if bought together.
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
        rider: false,
        passengers: 0,
        coins: { gold: 0, silver: 0, bronze: 0 },
        notes: d.body,
      });
    }
  }
}
export function returnPurchase(c: Character, id: string) {
  const item = c.items.find((x) => x.id === id);
  if (!item) return;
  if (c.mode !== "creation")
    throw new Error("В кампании укажите реальную цену продажи.");
  const carrierIds = new Set([id, ...(item.carrierIds ?? [])]);
  if (
    c.items.some(
      (x) =>
        carrierIds.has(x.location) ||
        x.sharedWith.some((carrier) => carrierIds.has(carrier)),
    )
  )
    throw new Error("Сначала переместите груз с этого носильщика.");
  creditMoney(c.money, item.paidBronze);
  c.items = c.items.filter((x) => x.id !== id);
  c.companions = c.companions.filter((x) => !carrierIds.has(x.id));
}
export function changePurchasePacks(c: Character, id: string, packs: number) {
  const item = c.items.find((x) => x.id === id);
  if (!item) return;
  if (c.mode !== "creation" || !Number.isSafeInteger(packs) || packs < 0)
    throw new Error(
      "В начале меняйте целое количество приобретаемых комплектов.",
    );
  const d = itemDefinition(item);
  if (d.priceBronze === null) throw new Error("Не определена цена.");
  const delta = packs - item.purchasePacks,
    cost = Math.abs(delta) * d.priceBronze;
  if (delta > 0) payMoney(c.money, cost);
  else creditMoney(c.money, cost);
  item.quantity += delta * d.packSize;
  item.purchasePacks = packs;
  item.paidBronze += delta * d.priceBronze;
  if (item.quantity === 0) {
    item.status = "used";
    item.equipped = false;
    item.primary = false;
  }
}
export function sellItem(c: Character, id: string, price: number) {
  const item = c.items.find((x) => x.id === id);
  if (!item) return;
  creditMoney(c.money, price);
  item.status = "given";
  item.equipped = false;
  item.primary = false;
}
export function equip(c: Character, id: string, on: boolean) {
  const item = c.items.find((x) => x.id === id);
  if (!item) return;
  const d = itemDefinition(item);
  if (item.location !== "self" || item.status !== "owned")
    throw new Error("Экипировать можно только имеющуюся при себе вещь.");
  if (on && ["armor", "shield"].includes(d.category)) {
    for (const other of c.items)
      if (other.id !== id && itemDefinition(other)?.category === d.category)
        other.equipped = false;
  }
  item.equipped = on;
  if (d.category === "armor")
    c.combat.closedHelmet = on && (d.defense ?? 0) >= 3;
}
export function makePrimary(c: Character, id: string) {
  const item = c.items.find((x) => x.id === id);
  if (!item) return;
  if (
    itemDefinition(item).category !== "weapon" ||
    item.catalogId === "javelins"
  )
    throw new Error(
      "Комплект боеприпасов или метательного оружия не является основным оружием.",
    );
  for (const x of c.items) x.primary = x.id === id;
  item.equipped = true;
  item.location = "self";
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
  const grouped = new Map<string, number>();
  let load = 0,
    arrows = 0,
    quivers = 0,
    bolts = 0,
    cases = 0,
    freeBag = false;
  const unknown: string[] = [];
  const group = (id: string, q: number) =>
    grouped.set(id, (grouped.get(id) ?? 0) + q);
  for (const item of rows) {
    const d = itemDefinition(item);
    if (!d) {
      unknown.push(item.name);
      continue;
    }
    if (item.sharedWith.length) {
      const carriers = new Set([item.location, ...item.sharedWith]);
      const raw =
        item.loadOverride ??
        (d.load === null
          ? null
          : Math.ceil(item.quantity / d.packSize) * d.load);
      if (raw === null) unknown.push(item.name);
      else load += Math.ceil(raw / carriers.size);
      continue;
    }
    if (item.loadOverride !== null) {
      load += item.loadOverride;
      continue;
    }
    if (["animal", "transport", "service"].includes(d.category)) continue;
    if (d.category === "clothing" && item.equipped) continue;
    if (
      !riderGear &&
      location === "self" &&
      item.primary &&
      d.category === "weapon"
    ) {
      load += Math.max(0, item.quantity - 1) * (d.load ?? 1);
      continue;
    }
    if (d.id === "backpack" || d.id === "sack") {
      let q = item.quantity;
      if (!riderGear && location === "self" && item.equipped && !freeBag) {
        freeBag = true;
        q = Math.max(0, q - 1);
      }
      if (d.id === "sack") group("empty-sacks", q / 6);
      else load += q;
      continue;
    }
    if (d.id === "arrows") {
      arrows += item.quantity;
      continue;
    }
    if (d.id === "quiver") {
      quivers += item.quantity;
      continue;
    }
    if (d.id === "bolts") {
      bolts += item.quantity;
      continue;
    }
    if (d.id === "boltcase") {
      cases += item.quantity;
      continue;
    }
    if (d.id === "waterskin") {
      if (item.full) load += item.quantity;
      else group("empty-skins", item.quantity / 6);
      continue;
    }
    if (d.load === null) {
      unknown.push(item.name);
      continue;
    }
    if (item.magic.material === "Цветной металл" && d.category === "weapon") {
      group("light-swords", item.quantity / 2);
      continue;
    }
    if (d.loadGroup)
      group(
        d.loadGroup,
        (item.quantity / (d.loadGroup === "rations" ? 7 : d.packSize)) *
          (d.load ?? 1),
      );
    else load += item.quantity * (d.load ?? 1);
  }
  load +=
    Math.max(Math.ceil(arrows / 20), quivers) +
    Math.max(Math.ceil(bolts / 30), cases);
  for (const q of grouped.values()) load += Math.ceil(q);
  const coins = location === c.moneyLocation ? coinCount(c.money) : 0;
  const carrier = c.companions.find((x) => x.id === location);
  load += Math.ceil((coins + (carrier ? coinCount(carrier.coins) : 0)) / 200);
  return { load, unknown };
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
    day: 3 * factor,
    tooHeavyArmor,
  };
}
export function carrierLoads(c: Character) {
  return c.companions.map((carrier) => {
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
      actualSpeed: carrier.speed * state.factor,
      unsafe: carrier.kind === "transport" && load > carrier.capacity,
    };
  });
}
export type DefenseContext =
  | "melee"
  | "heavy"
  | "ranged"
  | "piercing-close"
  | "special-piercing";
export function defense(c: Character, context: DefenseContext = "melee") {
  const active = activeItems(c),
    str = strengthCategory(scores(c).strength);
  const armor = active.find((x) => itemDefinition(x).category === "armor");
  const shield = active.find((x) => itemDefinition(x).category === "shield");
  const main = owned(c).find(
    (x) => x.primary && x.equipped && x.location === "self",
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
  const magicDefense = Math.max(0, ...active.map((x) => x.magic.defense));
  const magicalRight = active.some((x) => x.magic.grantsDefense);
  const magicSave = Math.max(
    0,
    ...active.flatMap((x) => [
      x.magic.M,
      x.magic.gift === "Меч заклинаний" &&
      (c.magic.arts.some((a) => a.id === "sorcery") ||
        (c.mode === "creation" && educationResult(c).known.has("sorcery")))
        ? 0
        : x.magic.gift === "Меч заклинаний"
          ? 1
          : x.magic.save,
    ]),
  );
  if (context === "special-piercing") {
    const magicalArmor = [armor, shield].filter(
      (x): x is Item => !!x && x.magic.enchanted,
    );
    return {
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
  return {
    right: armorApplies || shieldApplies || magicalRight,
    modifier:
      armorBonus +
      shieldBonus +
      magicDefense +
      heavy +
      axe +
      modifiers(c).defense,
    magicSave,
    detail: `Доспех ${armorBonus}, щит ${shieldBonus}, магия ${magicDefense}, оружие противника ${heavy}, свой топор ${axe}. Ослабление и Усталость не уменьшают БЗ.`,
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
        `${item.name}: категория выше допустимой. ${d.category === "weapon" ? "Штраф −1 к БА за каждую лишнюю категорию; особые преимущества недоступны." : d.category === "armor" ? "Защита сохраняется; обременение и −2 к действиям с движением." : "Обычный БЗ щита недоступен; возможно переносимое укрытие."}`,
      );
  }
  for (const item of owned(c))
    if (item.magic.profilePending)
      warnings.push(
        `${item.name}: конкретный профиль клинка ещё не определён с Рефери.`,
      );
  const primary = worn.find((x) => x.primary);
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

export function consumeSupply(c: Character, id: string) {
  const item = c.items.find((x) => x.id === id);
  if (!item || item.quantity <= 0 || item.status !== "owned")
    throw new Error("Запас израсходован.");
  if (itemDefinition(item).id === "waterskin") {
    if (!item.full) throw new Error("Бурдюк пуст.");
    if (item.quantity > 1) {
      item.quantity--;
      const empty = makeItem("waterskin");
      empty.quantity = 1;
      empty.full = false;
      empty.location = item.location;
      c.items.push(empty);
    } else item.full = false;
  } else {
    item.quantity--;
    if (!item.quantity) item.status = "used";
  }
}
