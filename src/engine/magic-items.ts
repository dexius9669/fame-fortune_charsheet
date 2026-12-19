import { preparationState, setPreparationState } from "../model/preparation";
import { catalogs } from "../data";
import { recordRuling, type Character, type Item } from "../model/character";
import { naturalMaterialSavingEffect } from "./natural-materials";
export type DurationKind =
  | "rounds"
  | "minutes"
  | "hours"
  | "days"
  | "encounter"
  | "concentration"
  | "condition"
  | "permanent"
  | "instant";
export interface ItemProperty {
  id: string;
  name: string;
  duration: DurationKind;
  amount?: number;
  casterOnly?: boolean;
  resolution?: boolean;
  maintain?: number;
  contact?: boolean;
  description?: string;
  generalDuration?: boolean;
  requiresContext?: boolean;
  formulaName?: string;
}
const property = (
  id: string,
  name: string,
  duration: DurationKind = "encounter",
  extra: Partial<ItemProperty> = {},
): ItemProperty => ({ id, name, duration, ...extra });
/** Executable modes. Every condition and exception remains available in the source body. */
export const talismanProperties: Record<string, ItemProperty[]> = {
  Жемчужина: [
    property("trance", "Транс", "rounds", { amount: 10, resolution: true }),
    property("reserve", "Запас для одной известной формулы", "condition", {
      casterOnly: true,
    }),
  ],
  Ящерица: [
    property("heat", "Нестерпимый жар", "instant", { resolution: true }),
  ],
  Красный: [
    property("force", "Конус сокрушительной силы", "instant", {
      casterOnly: true,
      resolution: true,
    }),
  ],
  Зелёный: [
    property("peace", "Область покоя", "rounds", {
      amount: 12,
      casterOnly: true,
      resolution: true,
    }),
  ],
  Петух: [
    property("dispel", "Рассеивание постоянных Чар Тьмы", "instant", {
      resolution: true,
    }),
    property("basilisk", "Воздействие на василиска", "instant", {
      resolution: true,
    }),
  ],
  Железо: [
    property("iron", "Воздействие на уязвимых к железу", "instant", {
      resolution: true,
    }),
  ],
  Луна: [
    property("water", "Подчинение водных существ", "concentration", {
      resolution: true,
      maintain: 2,
    }),
    property(
      "discount",
      "Уменьшение стоимости одной известной формулы",
      "condition",
    ),
  ],
  Кристалл: [
    property("future", "Знание будущего", "hours", {
      amount: 24,
      resolution: true,
      formulaName: "Знание будущего",
    }),
  ],
  Алмаз: [
    property("poison", "Яд", "condition", {
      resolution: true,
      formulaName: "Яд",
    }),
    property("protection", "Защитное воздействие"),
  ],
  Аметист: [
    property("reaction", "Реакция собеседника и Красноречие", "encounter", {
      resolution: true,
    }),
  ],
  Синий: [
    property("madness", "Безумие", "permanent", {
      resolution: true,
      formulaName: "Безумие",
    }),
  ],
  Жёлтый: [
    property("yellow", "Усиление Заклинателя", "encounter", {
      casterOnly: true,
      generalDuration: false,
    }),
    property("hatred", "Ненависть", "condition", {
      resolution: true,
      formulaName: "Ненависть",
    }),
  ],
  Кабан: [
    property("death", "Смертельное воздействие", "instant", {
      resolution: true,
    }),
    property("destruction", "Разрушение", "instant", {
      resolution: true,
      formulaName: "Разрушение",
    }),
  ],
  Бык: [property("strength", "Удвоение Силы", "rounds", { amount: 3 })],
  Свинец: [
    property("death", "Смертельное воздействие", "instant", {
      resolution: true,
    }),
  ],
  Изумруд: [
    property("languages", "Языки", "minutes", { amount: 2 }),
    property("profit", "Прибыль", "instant", { resolution: true }),
    property("mind", "Разум", "rounds", { amount: 3 }),
  ],
  Турмалин: [property("darkness", "Поглощение света", "rounds", { amount: 3 })],
  Змеевик: [
    property("rot", "Гниение", "condition", {
      resolution: true,
      contact: false,
    }),
  ],
};
export function hasSorcery(c: Character) {
  return (
    c.magic.arts.some((x) => x.id === "sorcery") ||
    (c.mode === "creation" &&
      c.education.some((x) => x.courseId === "sorcery" && x.completed))
  );
}
/** Зелёный talisman holds a bearer without sorcery: no voluntary removal. */
export function refusesVoluntaryRemoval(c: Character, item: Item) {
  return (
    item.magic.effectId === "Зелёный" &&
    item.magic.useKind === "talisman" &&
    item.status === "owned" &&
    item.quantity > 0 &&
    item.location === "self" &&
    item.equipped &&
    !hasSorcery(c)
  );
}
/** Forced removal is a Referee decision, recorded with its reason. */
export function releaseGreenTalisman(c: Character, id: string, reason: string) {
  const item = c.items.find((x) => x.id === id);
  if (!item || !refusesVoluntaryRemoval(c, item))
    throw new Error("Талисман не удерживает носителя.");
  if (!reason.trim())
    throw new Error("Зафиксируйте решение Рефери о принудительном снятии.");
  recordRuling(c, "Принудительное снятие Зелёного талисмана", reason);
  releaseMagicContact(c, id);
  item.equipped = false;
}
export function magicDefinition(item: Item) {
  // A name alone never converts a custom object to a standard one.
  const id = item.magic.effectId;
  return id ? catalogs.magicItems.find((x) => x.name === id) : undefined;
}
export function itemProperties(c: Character, item: Item) {
  const name = item.magic.effectId,
    definition = magicDefinition(item);
  let choices = talismanProperties[name] ?? [];
  if (!definition && item.magic.useKind === "talisman")
    choices = [
      property("custom", "Свойство по решению Рефери", "condition", {
        resolution: true,
      }),
    ];
  return choices
    .filter((x) => !x.casterOnly || hasSorcery(c))
    .map((x) => {
      if (
        name === "Луна" &&
        x.id === "water" &&
        Math.max(0, ...c.magic.arts.map((a) => a.initialLimit)) +
          c.magic.adjustment +
          c.magic.increases
            .filter((a) => a.effective)
            .reduce((n, a) => n + a.amount, 0) <=
          0
      )
        return { ...x, duration: "rounds" as const, amount: 1, maintain: 0 };
      if (
        x.duration === "encounter" &&
        x.generalDuration !== false &&
        c.combat.inEncounter !== true
      )
        return {
          ...x,
          duration: "minutes" as const,
          amount: 1,
          requiresContext: c.combat.inEncounter === undefined,
        };
      return x;
    });
}
export function passiveDescription(c: Character, item: Item) {
  const id = item.magic.effectId;
  if (id === "Красный" && !hasSorcery(c))
    return "Постоянно усиливает сильные чувства существ в радиусе 12 м. Изменения чувств сохраняются; каждое чувство усиливается однократно.";
  if (id === "Зелёный" && !hasSorcery(c))
    return "Постоянное мирное созерцание. Носитель не может добровольно снять талисман.";
  if (id === "Змеевик")
    return "Постоянно защищает носителя от духов, вызванных посредством Некромантии.";
  return "";
}
export type SaveContext =
  | "general"
  | "magic"
  | "dark-disaster"
  | "lightning"
  | "weather"
  | "poison"
  | "curse"
  | "soul"
  | "possession"
  | "fear"
  | "madness"
  | "illusion"
  | "enchantment"
  | "memory"
  | "hatred";
export const saveContextLabels: readonly {
  context: SaveContext;
  label: string;
}[] = [
  { context: "general", label: "Обычный спасбросок" },
  { context: "magic", label: "Против Чар" },
  { context: "dark-disaster", label: "Против тёмных бедствий" },
  { context: "lightning", label: "Против магического электричества" },
  { context: "weather", label: "Против магического жара и холода" },
  { context: "poison", label: "Против яда" },
  { context: "curse", label: "Против проклятий" },
  { context: "soul", label: "Против похищения души" },
  {
    context: "possession",
    label: "Против прикосновения и одержимости (астральные трупы, эдимму)",
  },
  { context: "fear", label: "Против страха" },
  { context: "madness", label: "Против безумия" },
  { context: "illusion", label: "Против иллюзий" },
  { context: "enchantment", label: "Против очарования и телепатии" },
  { context: "memory", label: "Против потери памяти" },
  { context: "hatred", label: "Против ненависти и злобы" },
];
export function activeSaveBonuses(c: Character) {
  return saveContextLabels
    .map(({ context, label }) => ({
      context,
      label,
      ...savingBonus(c, context),
      source: saveContextSources(c, context).join(" · "),
    }))
    .filter((x) => x.bonus !== 0 || x.immune);
}
export function animalPatronActive(c: Character) {
  const patron = c.magic.animalPatron;
  return (
    patron?.active === true &&
    (hasSorcery(c) || !!patron.refereeException?.trim())
  );
}
function itemSaveContribution(
  c: Character,
  x: Item,
  context: SaveContext,
): { bonus: number; immune: boolean } {
  const id = x.magic.effectId,
    save = x.magic.save;
  const immune =
    (id === "Агат" && context === "poison") ||
    (id === "Жабий камень" && context === "curse") ||
    (id === "Воздух" && context === "soul") ||
    (id === "Топаз" && context === "fear") ||
    (id === "Алмаз" &&
      x.magic.activeMode === "protection" &&
      ["madness", "illusion"].includes(context));
  let bonus = 0;
  if (["Колокольчики", "Жабий камень", "Воздух"].includes(id))
    bonus = context === "magic" ? save : 0;
  else if (id === "Распятие")
    bonus = ["magic", "dark-disaster"].includes(context)
      ? Math.max(1, save)
      : 0;
  else if (id === "Жёлудь")
    bonus = context === "lightning" ? Math.max(3, save) : save;
  else if (id === "Агат" && ["weather", "lightning"].includes(context))
    bonus = Math.max(2, save);
  else if (id === "Бык" && !x.magic.activeMode) bonus = 0;
  else if (
    id === "Бык" &&
    x.magic.activeMode &&
    ["weather", "lightning"].includes(context)
  )
    bonus = Math.max(1, save);
  else if (x.magic.gift === "Меч заклинаний")
    bonus = context === "magic" && !hasSorcery(c) ? 1 : 0;
  else bonus = Math.max(save, context === "magic" ? x.magic.M : 0);
  return { bonus, immune };
}
function rawSavingBonus(c: Character, context: SaveContext) {
  const active = c.items.filter(
    (x) =>
      x.status === "owned" &&
      x.quantity > 0 &&
      x.location === "self" &&
      x.equipped,
  );
  let bonus = 0,
    immune = false;
  const sources = new Set<string>();
  for (const item of active) {
    const contribution = itemSaveContribution(c, item, context);
    bonus = Math.max(bonus, contribution.bonus);
    immune = immune || contribution.immune;
    if (contribution.bonus > 0 || contribution.immune)
      sources.add(item.name);
  }
  if (animalPatronActive(c) && context === "magic") {
    bonus = Math.max(bonus, 1);
    const species = c.magic.animalPatron?.species.trim();
    sources.add(species ? `Покровитель: ${species}` : "Покровитель животных");
  }
  const material = naturalMaterialSavingEffect(c, context);
  bonus = Math.max(bonus, material.bonus);
  immune = immune || material.immune;
  for (const source of material.sources) sources.add(source);
  return { bonus, immune, sources: [...sources] };
}
export function specificSavingBonus(
  c: Character,
  context: SaveContext = "general",
) {
  const { bonus, immune } = rawSavingBonus(c, context);
  return { bonus, immune };
}
/** Specific magical protections and general protection vs Charms share one save purpose. */
export type SaveSource = "charm" | "other";
export const compatibleMagicContexts = new Set<SaveContext>([
  "enchantment",
  "hatred",
  "memory",
]);
function combinesGeneralMagic(context: SaveContext, source?: SaveSource) {
  return source ? source === "charm" : compatibleMagicContexts.has(context);
}
function combinedSavingBonus(
  specific: { bonus: number; immune: boolean },
  magic: { bonus: number; immune: boolean },
) {
  return {
    bonus: Math.max(specific.bonus, magic.bonus),
    immune: specific.immune || magic.immune,
  };
}
export function savingBonus(
  c: Character,
  context: SaveContext = "general",
  source?: SaveSource,
) {
  const specific = specificSavingBonus(c, context);
  if (!combinesGeneralMagic(context, source)) return specific;
  const magic = specificSavingBonus(c, "magic");
  return combinedSavingBonus(specific, magic);
}
export function saveContextSources(
  c: Character,
  context: SaveContext,
  source?: SaveSource,
) {
  const raw = rawSavingBonus(c, context);
  if (!combinesGeneralMagic(context, source)) return raw.sources;
  const magic = rawSavingBonus(c, "magic");
  return [...new Set([...raw.sources, ...magic.sources])];
}

/** Losing contact clears the temporary projection; irreversible results stay in the ledger. */
export function releaseMagicContact(c: Character, id: string) {
  const item = c.items.find((x) => x.id === id);
  if (item) {
    item.magic.activeMode = "";
    item.magic.remainingRounds = 0;
  }
  for (const effect of c.magic.effects)
    if (
      effect.sourceItemId === id &&
      effect.contact !== false &&
      (effect.active || effect.status === "pending")
    ) {
      effect.active = false;
      effect.status = "ended";
      effect.result = "Утрачен контакт с предметом";
    }
  if (
    c.magic.preparation?.itemId === id &&
    preparationState(c.magic.preparation) === "preparing"
  )
    setPreparationState(c.magic.preparation, "interrupted", "lost-contact");
}

export const amuletProperties: Record<string, ItemProperty[]> = {
  Мандрагора: [
    property("light", "Свет", "minutes", { amount: 12, formulaName: "Свет" }),
    property("unlock", "Отпирание темницы и замка", "instant", {
      resolution: true,
      contact: false,
      formulaName: "Отпирание темницы и замка",
    }),
  ],
  Кошка: [
    property("weather", "Предсказание местной погоды", "instant", {
      resolution: true,
    }),
  ],
  Ворон: [
    property("direction", "Направление к искомому предмету", "condition", {
      resolution: true,
    }),
  ],
  Чеснок: [
    property("dispel", "Рассеивание враждебных Чар", "instant", {
      resolution: true,
    }),
  ],
  Агат: [
    property("antidote", "Обряд обезвреживания яда · 2 минуты", "instant", {
      casterOnly: true,
      resolution: true,
      contact: false,
    }),
  ],
  Воздух: [
    property("flight", "Перелёт · раз в семь дней", "condition", {
      casterOnly: true,
      resolution: true,
    }),
  ],
  Топаз: [
    property("animal", "Повелевать одним животным", "condition", {
      casterOnly: true,
      resolution: true,
    }),
    property("sanity", "Обряд исцеления Безумия · 2 минуты", "instant", {
      resolution: true,
      contact: false,
    }),
  ],
};
export function amuletActions(c: Character, item: Item) {
  return (amuletProperties[item.magic.effectId] ?? []).filter(
    (x) => !x.casterOnly || hasSorcery(c),
  );
}
export function linkedItemDescription(item: Item, mode?: ItemProperty) {
  const full = magicDefinition(item)?.body || item.magic.notes;
  const formula = mode?.formulaName
    ? catalogs.spells.find((x) => x.name === mode.formulaName)
    : undefined;
  return (
    full +
    (formula
      ? "\n\n" +
        formula.name +
        " (условия предмета имеют приоритет)\n\n" +
        formula.body
      : "")
  );
}
