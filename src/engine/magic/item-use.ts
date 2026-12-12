import { preparationState } from "../../model/preparation";
import type { Character } from "../../model/character";
import {
  requireResolvedEvents,
  endMagicEffect,
  makeEffect,
  resolveEffect,
} from "./effects";
import { modifiers } from "../core";
import { owned, activeItems } from "../equipment/items";
import { spellById } from "../../data";
import { arts, traditionMultiplier } from "./knowledge";
import { languageList } from "../education";
import {
  itemProperties,
  amuletActions,
  linkedItemDescription,
} from "../magic-items";
import { ticks } from "./clock";
import { strainLimit } from "./resources";

export function useScroll(
  c: Character,
  itemId: string,
  formulaId: string,
  cost: number,
) {
  requireResolvedEvents(c);
  if (modifiers(c).blocksMagic)
    throw new Error("Текущее состояние препятствует подготовке магии.");
  const item = owned(c).find((x) => x.id === itemId),
    formula = spellById[formulaId];
  if (!item || !formula)
    throw new Error("Выберите имеющийся свиток и записанную формулу.");
  if (
    !arts(c).some((x) => x.id === "sorcery") ||
    !languageList(c).some(
      (x) => x.name.toLowerCase() === "магический" && x.spoken,
    )
  )
    throw new Error(
      "Для чтения свитка необходимы колдовство и Магический язык.",
    );
  if (traditionMultiplier(c, formula.group) === null)
    throw new Error("Записанные Чары недоступны по принадлежности.");
  const mode = formula.modes.find((x) => x.cost === cost);
  if (!mode) throw new Error("Неверная стоимость записанной формулы.");
  if (preparationState(c.magic.preparation) === "preparing")
    throw new Error("Сначала завершите текущую подготовку.");
  c.magic.preparation = {
    formulaId,
    baseCost: cost,
    actualCost: 0,
    ownCost: 0,
    saveModifier: 0,
    rounds: mode.rounds,
    remaining: mode.rounds,
    target: "Свиток",
    state: "preparing",
    itemId,
    kind: "scroll",
    timingVersion: 1,
  };
}
export function activateTalisman(
  c: Character,
  itemId: string,
  mode: string,
  fast = false,
  target = "",
) {
  requireResolvedEvents(c);
  const item = owned(c).find((x) => x.id === itemId && x.location === "self");
  if (!item || item.magic.useKind !== "talisman")
    throw new Error("Талисман недоступен.");
  const property = itemProperties(c, item).find(
    (x) => x.id === mode || x.name === mode,
  );
  if (!property)
    throw new Error(
      "Выберите доступное свойство талисмана; ограничения носителя указаны в описании.",
    );
  if (property.requiresContext)
    throw new Error("Укажите контекст: схватка идёт или носитель вне схватки.");
  if (
    target.trim() &&
    item.magic.resistanceHistory?.some(
      (x) =>
        x.target === target.trim() &&
        x.property === property.id &&
        (x.untilHour === null || ticks(x.untilHour) > ticks(c.magic.timeHours)),
    )
  )
    throw new Error(
      "Цель невосприимчива к этому свойству данного экземпляра талисмана.",
    );
  if (modifiers(c).blocksMagic)
    throw new Error("Текущее состояние препятствует сосредоточению.");
  if (preparationState(c.magic.preparation) === "preparing")
    throw new Error("Сначала завершите текущую подготовку.");
  if (fast && !arts(c).some((x) => x.id === "sorcery"))
    throw new Error("Ускоренное пробуждение доступно Заклинателю.");
  const cost = fast ? 2 : 0;
  if (cost > 0 && c.magic.strain + cost > strainLimit(c))
    throw new Error("Недостаточно свободного Предела Напряжения.");
  c.magic.strain += cost;
  item.equipped = true;
  c.magic.preparation = {
    formulaId: "",
    baseCost: cost,
    actualCost: cost,
    ownCost: cost,
    saveModifier: 0,
    rounds: fast ? 1 : 3,
    remaining: fast ? 1 : 3,
    target: property.id,
    property: property.id,
    applicationTarget: target,
    state: "preparing",
    itemId,
    kind: "talisman",
    timingVersion: 1,
  };
}
export function activateRenewable(
  c: Character,
  itemId: string,
  formulaId: string,
  baseCost: number,
) {
  requireResolvedEvents(c);
  if (modifiers(c).blocksMagic)
    throw new Error("Текущее состояние препятствует подготовке магии.");
  const item = owned(c).find((x) => x.id === itemId && x.location === "self"),
    formula = spellById[formulaId];
  if (!item || !formula || !item.magic.formulaIds.includes(formulaId))
    throw new Error("Предмет или заключённая формула недоступны.");
  if (
    item.magic.lastUsedHour !== null &&
    c.magic.timeHours - item.magic.lastUsedHour < 24
  )
    throw new Error(
      "Формула возобновляется через 24 местных часа. Намеренная ранняя активация уничтожает зачарование и требует спасброска от Чар стоимостью 15; при провале — гибель. Последствия определяет Рефери.",
    );
  if (preparationState(c.magic.preparation) === "preparing")
    throw new Error("Сначала завершите текущую подготовку.");
  if (!formula.modes.some((x) => x.cost === baseCost))
    throw new Error("Недопустимый режим формулы.");
  c.magic.preparation = {
    formulaId,
    baseCost,
    actualCost: 0,
    ownCost: 0,
    saveModifier: 0,
    rounds: 1,
    remaining: 1,
    target: "Возобновляемая формула",
    state: "preparing",
    itemId,
    kind: "renewable",
    timingVersion: 1,
  };
}
export function triggerWard(c: Character, itemId: string) {
  const item = owned(c).find((x) => x.id === itemId);
  if (!item || item.magic.usesLeft < 1)
    throw new Error("Охранный узор не заряжен.");
  item.magic.usesLeft = 0;
  item.magic.lastUsedHour = c.magic.timeHours;
}
export function rechargeWard(c: Character, itemId: string) {
  requireResolvedEvents(c);
  const item = owned(c).find((x) => x.id === itemId && x.location === "self");
  if (!item || item.magic.useKind !== "ward")
    throw new Error("Охранный узор недоступен.");
  if (c.magic.strain + 1 > strainLimit(c))
    throw new Error("Недостаточно свободного Предела Напряжения.");
  c.magic.strain++;
  item.magic.usesLeft = 1;
}

/** Situational amulet actions record a result without granting spellcasting. */
export function applyAmuletProperty(
  c: Character,
  id: string,
  propertyId: string,
  target: string,
) {
  const item = activeItems(c).find((x) => x.id === id);
  if (!item)
    throw new Error("Амулет должен находиться при носителе и использоваться.");
  const property = amuletActions(c, item).find((x) => x.id === propertyId);
  if (!property) throw new Error("Это свойство недоступно носителю.");
  if (
    item.magic.effectId === "Воздух" &&
    property.id === "flight" &&
    item.magic.lastUsedHour !== null &&
    c.magic.timeHours - item.magic.lastUsedHour < 168
  )
    throw new Error("Перелёт доступен раз в семь местных дней.");
  if (item.magic.effectId === "Топаз" && property.id === "animal")
    for (const e of c.magic.effects.filter(
      (x) => x.active && x.property === "animal" && x.sourceItemId === id,
    ))
      endMagicEffect(c, e.id, "Выбрано другое животное");
  if (
    item.magic.effectId === "Чеснок" &&
    property.id === "dispel" &&
    target.trim() &&
    c.magic.effects.some(
      (e) =>
        e.sourceItemId === id &&
        e.property === "dispel" &&
        e.target === target.trim(),
    )
  )
    throw new Error("Против каждого воздействия допускается одно состязание.");
  const effect = makeEffect(
    c,
    item.name + " · " + property.name,
    "",
    0,
    property.duration,
    property.amount,
  );
  effect.sourceItemId = id;
  effect.property = property.id;
  effect.target = target || "Не указана";
  effect.contact = property.contact ?? true;
  effect.notes = linkedItemDescription(item, property);
  effect.canEnd = true;
  // Timing of the two-minute rite and sources of water are confirmed with its result.

  return effect.id;
}

/** The outcome of a transaction stays with the Referee; this records the item's annual allowance. */
export function recordEmeraldProfit(
  c: Character,
  effectId: string,
  silver: number,
  result: string,
) {
  const e = c.magic.effects.find((x) => x.id === effectId),
    item = c.items.find((x) => x.id === e?.sourceItemId);
  if (
    !e ||
    e.status !== "pending" ||
    e.property !== "profit" ||
    item?.magic.effectId !== "Изумруд"
  )
    throw new Error("Нет ожидающей сделки Изумруда.");
  if (!Number.isFinite(silver) || silver < 0)
    throw new Error("Укажите фактическую дополнительную прибыль в серебряных.");
  const used = (item.magic.profitHistory ?? [])
    .filter((x) => ticks(x.hour) > ticks(c.magic.timeHours - 365 * 24))
    .reduce((n, x) => n + x.silver, 0);
  if (used + silver > 10000)
    throw new Error(
      "Изумруд не может принести более 10 000 дополнительных серебряных за 365 местных дней.",
    );
  resolveEffect(c, e.id, true, result);
  item.magic.profitHistory ??= [];
  item.magic.profitHistory.push({ hour: c.magic.timeHours, silver });
}
