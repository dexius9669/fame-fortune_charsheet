import {
  itemProperties,
  amuletActions,
  linkedItemDescription,
  type DurationKind,
} from "./magic-items";
import { catalogs, spellById, type Spell, type SpellGroup } from "../data";
import { newId, type Character, type Item } from "../model/character";
import {
  activeYellow,
  deprivationDamage,
  initialStrainLimit,
  modifiers,
  permanentScores,
  sum,
} from "./core";
import {
  addWounds,
  activeItems,
  lifeSavior,
  movement,
  owned,
  scores,
  healthStatus,
} from "./equipment";
import { educationResult, languageList } from "./education";

export function knownSpells(c: Character) {
  return [
    ...new Set([
      ...c.magic.known,
      ...c.education
        .filter((x) => x.completed && x.courseId.startsWith("formula:"))
        .map((x) => x.courseId.slice(8)),
    ]),
  ].filter((x) => spellById[x]);
}
export function arts(c: Character) {
  const result = [...c.magic.arts];
  if (c.mode === "creation") {
    const known = educationResult(c).known;
    for (const id of ["sorcery", "fae"] as const) {
      const available =
        id === "sorcery"
          ? known.has("sorcery")
          : knownSpells(c).some((x) =>
              ["song", "rune"].includes(spellById[x].group),
            );
      if (available && !result.some((x) => x.id === id))
        result.push({
          id,
          initialLimit: initialStrainLimit(permanentScores(c).mind),
          acquiredMind: permanentScores(c).mind,
          at: "При создании",
        });
    }
  }
  return result;
}
export function strainLimit(c: Character) {
  const recalculated =
    activeYellow(c) ||
    activeItems(c).some(
      (x) =>
        (x.magic.effectId || x.name) === "Изумруд" &&
        x.magic.activeMode === "mind",
    );
  const initial =
    recalculated && arts(c).length
      ? initialStrainLimit(scores(c).mind)
      : Math.max(0, ...arts(c).map((x) => x.initialLimit));
  return Math.max(
    0,
    initial +
      sum(c.magic.increases.filter((x) => x.effective).map((x) => x.amount)) +
      c.magic.adjustment,
  );
}
export function syncArts(c: Character) {
  const known = educationResult(c).known;
  for (const id of ["sorcery", "fae"] as const) {
    const available =
      id === "sorcery"
        ? known.has("sorcery")
        : knownSpells(c).some((x) =>
            ["song", "rune"].includes(spellById[x].group),
          );
    if (available && !c.magic.arts.some((x) => x.id === id)) {
      if (permanentScores(c).mind < 10)
        throw new Error(
          "Для первого освоения искусства требуется Ум 10 или выше.",
        );
      c.magic.arts.push({
        id,
        initialLimit: initialStrainLimit(permanentScores(c).mind),
        acquiredMind: permanentScores(c).mind,
        at: new Date().toISOString(),
      });
    }
  }
}
export function traditionMultiplier(
  c: Character,
  group: SpellGroup,
  path = c.magic.path,
) {
  if (["common", "song", "rune"].includes(group)) return 1;
  if (path === "undecided") return null;
  if (path === "light")
    return group === "dark" ? null : group === "special" ? 2 : 1;
  if (path === "dark")
    return group === "light" ? null : group === "special" ? 2 : 1;
  if (group === "special") return 1;
  return c.magic.additional === group ? 2 : null;
}
export function faeSequence(c: Character, group: "song" | "rune") {
  const tradition = catalogs.traditions.find((x) => x.id === c.magic.tradition);
  const list = group === "song" ? tradition?.songs : tradition?.runes;
  const all = catalogs.spells.filter((x) => x.group === group);
  if (!list) return [];
  const names = list
    .replace(/\.$/, "")
    .split(",")
    .map((x) => x.trim());
  const prefix = group === "song" ? "Песня " : "Руна ";
  return names
    .map((name) => all.find((x) => x.name === prefix + name))
    .filter((x): x is Spell => !!x);
}
function learningStrainLimit(c: Character) {
  const initial = Math.max(0, ...arts(c).map((x) => x.initialLimit));
  return (
    initial +
    sum(c.magic.increases.filter((x) => x.effective).map((x) => x.amount)) +
    c.magic.adjustment
  );
}
export function formulaLearningErrors(c: Character, formula: Spell) {
  const errors: string[] = [];
  if (knownSpells(c).includes(formula.id)) errors.push("Формула уже известна.");
  const mind = permanentScores(c).mind;
  if (mind < 10) errors.push("Для обучения требуется Ум 10 или выше.");
  const fae = ["song", "rune"].includes(formula.group);
  const hasArt = arts(c).some((x) => x.id === (fae ? "fae" : "sorcery"));
  const limit = hasArt
    ? learningStrainLimit(c)
    : Math.max(learningStrainLimit(c), initialStrainLimit(mind));
  if (fae) {
    if (!c.magic.tradition)
      errors.push("Выберите народную традицию фэйри.");
    const sequence = faeSequence(c, formula.group as "song" | "rune");
    const position = sequence.findIndex((x) => x.id === formula.id);
    if (position < 0)
      errors.push("Формула отсутствует в репертуаре этой народной традиции.");
    const max =
      c.magic.access === "raised"
        ? formula.group === "song"
          ? 10
          : 5
        : c.magic.access === "druid"
          ? formula.group === "song"
            ? 6
            : sequence.length
          : formula.group === "song"
            ? 3
            : 4;
    if (position >= max)
      errors.push("Формула выходит за пределы доступа по подготовке человека.");
    const next = sequence.find((x) => !knownSpells(c).includes(x.id));
    if (next && next.id !== formula.id)
      errors.push("Сначала необходимо освоить: " + next.name + ".");
    if (
      !c.magic.prerequisitesConfirmed ||
      !c.magic.mentor.trim() ||
      !c.magic.faeLanguage.trim()
    )
      errors.push(
        "Подтвердите наставника, язык традиции и музыкальную или ремесленную подготовку.",
      );
    if (
      c.magic.faeLanguage &&
      !languageList(c).some(
        (x) =>
          x.spoken &&
          x.name.toLocaleLowerCase("ru") ===
            c.magic.faeLanguage.toLocaleLowerCase("ru"),
      )
    )
      errors.push("Не отмечено знание языка традиции.");
    if (Math.min(...formula.modes.map((x) => x.cost)) > limit)
      errors.push("Базовая стоимость превышает личный Предел Напряжения.");
  } else {
    if (!hasArt && !educationResult(c).known.has("sorcery"))
      errors.push("Сначала необходимо завершить колдовское ученичество.");
    const multiplier = traditionMultiplier(c, formula.group);
    if (multiplier === null)
      errors.push(
        "Выберите доступный колдовской путь и дополнительную традицию до начала обучения.",
      );
    else if (!formula.modes.some((x) => x.cost * multiplier <= limit))
      errors.push(
        "Фактическая стоимость превышает личный Предел Напряжения. Помощь предметов при обучении не учитывается.",
      );
  }
  return errors;
}
export function starterFormulas(c: Character) {
  const limit = initialStrainLimit(permanentScores(c).mind);
  return catalogs.spells.filter(
    (s) =>
      s.group === "common" &&
      s.modes.some((x) => x.cost <= 3 && x.cost <= limit),
  );
}
export function itemPool(c: Character, item: Item) {
  const limit = strainLimit(c),
    p = item.magic;
  if (p.gift === "Меч заклинаний")
    return arts(c).some((x) => x.id === "sorcery") ? Math.ceil(limit / 2) : 0;
  return p.poolKind === "half"
    ? Math.ceil(limit / 2)
    : p.poolKind === "fifth"
      ? Math.ceil(limit * 0.2)
      : p.poolKind === "tenth"
        ? Math.ceil(limit * 0.1)
        : p.poolKind === "lotus"
          ? Math.ceil(6 + (limit + 6) * 0.2)
          : p.poolKind === "fixed"
            ? p.poolFixed
            : 0;
}
export function assistanceAvailable(c: Character, item: Item) {
  if (!activeItems(c).some((x) => x.id === item.id)) return 0;
  const effect = item.magic.effectId || item.name;
  if (effect === "Жёлтый" && item.magic.activeMode !== "yellow") return 0;
  if (effect === "Жемчужина" && !item.magic.activeMode) return 0;
  if (
    item.magic.gift === "Меч заклинаний" &&
    !arts(c).some((x) => x.id === "sorcery")
  )
    return 0;
  if (
    ["Лотос", "Жемчужина"].includes(effect) &&
    !arts(c).some((x) => x.id === "sorcery")
  )
    return 0;
  if (effect === "Луна" && item.magic.activeMode === "discount")
    return Infinity;
  return item.magic.poolKind !== "none"
    ? Math.max(0, itemPool(c, item) - item.magic.poolUsed)
    : item.magic.usesLeft > 0
      ? item.magic.absorbs
      : 0;
}
export function spellSaveModifier(c: Character, formula: Spell) {
  return !["song", "rune"].includes(formula.group) &&
    arts(c).some((x) => x.id === "sorcery") &&
    activeItems(c).some((x) => x.magic.gift === "Меч заклинаний")
    ? -1
    : 0;
}
export function startCast(
  c: Character,
  formulaId: string,
  baseCost: number,
  supportId = "",
  target = "",
) {
  const formula = spellById[formulaId];
  if (!formula || !knownSpells(c).includes(formulaId))
    throw new Error("Формула не изучена.");
  if (c.magic.preparation?.status === "preparing")
    throw new Error(
      "Сначала завершите, отмените или прервите текущую подготовку.",
    );
  if (modifiers(c).blocksMagic)
    throw new Error("Текущее состояние препятствует подготовке магии.");
  const mode = formula.modes.find((x) => x.cost === baseCost);
  if (!mode) throw new Error("Выберите существующий режим формулы.");
  const multiplier = traditionMultiplier(c, formula.group);
  if (multiplier === null)
    throw new Error("Формула недоступна по колдовской принадлежности.");
  if (
    !arts(c).some(
      (x) =>
        x.id === (["song", "rune"].includes(formula.group) ? "fae" : "sorcery"),
    )
  )
    throw new Error("Соответствующее искусство не освоено.");
  const actualCost = baseCost * multiplier;
  const support = supportId
    ? owned(c).find((x) => x.id === supportId)
    : undefined;
  if (supportId && !support) throw new Error("Помогающий предмет недоступен.");
  if (
    support?.magic.gift === "Меч заклинаний" &&
    ["song", "rune"].includes(formula.group)
  )
    throw new Error(
      "Запас меча заклинаний предназначен только для Чар колдовства.",
    );
  const moon =
    support &&
    (support.magic.effectId || support.name) === "Луна" &&
    support.magic.activeMode === "discount";
  const covered = moon
    ? actualCost - Math.ceil(actualCost / 2)
    : support
      ? Math.min(actualCost, assistanceAvailable(c, support))
      : 0;
  if (supportId && covered === 0 && !moon)
    throw new Error("Предмет не экипирован или его запас израсходован.");
  const ownCost = actualCost - covered;
  if (ownCost > 0 && c.magic.strain + ownCost > strainLimit(c))
    throw new Error("Недостаточно свободного Предела Напряжения.");
  if (support) {
    if (moon) {
      support.magic.activeMode = "";
      endItemPropertyEffect(c, support.id, "discount", "Скидка израсходована");
    } else if (support.magic.poolKind === "none") support.magic.usesLeft--;
    else support.magic.poolUsed += covered;
    if ((support.magic.effectId || support.name) === "Жемчужина") {
      support.magic.activeMode = "";
      endItemPropertyEffect(c, support.id, "reserve", "Запас израсходован");
    }
  }
  c.magic.strain += ownCost;
  let rounds = mode.rounds;
  if (
    rounds === 1 &&
    c.vitals.conditions.some((x) => x.active && x.kind === "shock")
  )
    rounds = 2;
  if (c.vitals.conditions.some((x) => x.active && x.kind === "flight"))
    rounds *= 2;
  c.magic.preparation = {
    formulaId,
    baseCost,
    actualCost,
    ownCost,
    saveModifier: spellSaveModifier(c, formula),
    rounds,
    remaining: rounds,
    target,
    status: "preparing",
    kind: "formula",
  };
}
export function interruptCast(c: Character, reason = "Прервано попаданием") {
  if (!c.magic.preparation || c.magic.preparation.status !== "preparing")
    return;
  c.magic.preparation.status = reason;
  if (c.magic.preparation.itemId && c.magic.preparation.kind === "scroll") {
    const item = c.items.find((x) => x.id === c.magic.preparation!.itemId);
    if (item) {
      item.quantity = Math.max(0, item.quantity - 1);
      if (!item.quantity) item.status = "used";
    }
  }
}
export function advancePreparation(c: Character) {
  const prep = c.magic.preparation;
  if (!prep || prep.status !== "preparing") return;
  prep.remaining = Math.max(0, prep.remaining - 1);
  if (!prep.remaining) {
    prep.status = "Завершено";
    if (prep.itemId) {
      const item = c.items.find((x) => x.id === prep.itemId);
      if (item && prep.kind === "scroll") {
        item.quantity = Math.max(0, item.quantity - 1);
        if (!item.quantity) item.status = "used";
      }
      if (item && prep.kind === "talisman") {
        if (
          item.location !== "self" ||
          item.status !== "owned" ||
          !item.equipped
        ) {
          prep.status = "Прервано: утрачен контакт с предметом";
          return;
        }
        for (const other of c.items)
          if (other.magic.useKind === "talisman")
            stopItemEffect(c, other.id, "Пробуждён другой талисман");
        const property = itemProperties(c, item).find(
          (x) => x.id === (prep.property ?? prep.target),
        );
        if (!property) {
          prep.status = "Свойство требует решения Рефери";
          return;
        }
        item.magic.activeMode = property.id;
        item.magic.remainingRounds =
          property.duration === "rounds" ? (property.amount ?? 0) : 0;
        if (property.id === "yellow") item.magic.poolKind = "half";
        const effect = makeEffect(
          c,
          item.name + " · " + property.name,
          "",
          0,
          property.duration,
          property.amount,
        );
        effect.sourceItemId = item.id;
        effect.property = property.id;
        effect.target = prep.applicationTarget || "Не указана";
        effect.contact = property.contact ?? true;
        effect.notes = linkedItemDescription(item, property);
        effect.maintenancePerRound = property.maintain ?? 0;
        effect.status = property.resolution
          ? "pending"
          : property.duration === "instant"
            ? "ended"
            : "active";
        effect.active = effect.status === "active";
        effect.canEnd = true;
        prep.effectCreated = true;
        if (property.resolution) {
          item.magic.activeMode = "";
          item.magic.remainingRounds = 0;
        }
      }
      if (item && prep.kind === "renewable")
        item.magic.lastUsedHour = c.magic.timeHours;
    }
    if (prep.kind !== "talisman" && prep.formulaId) ensurePreparationEffect(c);
  }
}
export function advanceTime(c: Character, hours: number) {
  if (!Number.isFinite(hours) || hours < 0)
    throw new Error("Время должно быть неотрицательным.");
  elapseMagic(c, hours);
  c.magic.timeHours += hours;
  if (c.vitals.foodRate !== "full") c.vitals.foodLackHours += hours;
  if (c.vitals.waterRate !== "full") c.vitals.waterLackHours += hours;
  const food =
    c.vitals.foodRate === "full"
      ? c.vitals.foodDamageApplied
      : deprivationDamage(c.vitals.foodLackHours, "food", c.vitals.foodRate);
  const water =
    c.vitals.waterRate === "full"
      ? c.vitals.waterDamageApplied
      : deprivationDamage(c.vitals.waterLackHours, "water", c.vitals.waterRate);
  addWounds(
    c,
    Math.max(0, food - c.vitals.foodDamageApplied) +
      Math.max(0, water - c.vitals.waterDamageApplied),
  );
  c.vitals.foodDamageApplied = food;
  c.vitals.waterDamageApplied = water;
}
export function rest(
  c: Character,
  hours: number,
  safe: boolean,
  healer = false,
) {
  if (hours <= 0) throw new Error("Укажите длительность отдыха.");
  advanceTime(c, hours);
  const full =
    safe &&
    hours >= 8 &&
    (c.magic.lastRestHour === null ||
      c.magic.timeHours - c.magic.lastRestHour >= 24);
  if (full) {
    c.magic.strain = 0;
    c.magic.lastRestHour = c.magic.timeHours;
    for (const increase of c.magic.increases) increase.effective = true;
    for (const item of c.items)
      if (item.location === "self" && item.status === "owned") {
        item.magic.poolUsed = 0;
        item.magic.usesLeft = item.magic.usesMax;
      }
  }
  if (hours >= 8) c.vitals.fatigue = "rested";
  else if (hours >= 1 && c.vitals.fatigue === "exhausted")
    c.vitals.fatigue = "tired";
  else if (hours >= 1 / 3 && c.vitals.fatigue === "tired")
    c.vitals.fatigue = "rested";
  if (hours >= 1 / 3) c.vitals.effortElapsed = 0;
  if (c.vitals.foodRate === "full" && hours >= 24) {
    c.vitals.foodLackHours = 0;
    c.vitals.foodDamageApplied = 0;
  }
  if (c.vitals.waterRate === "full" && hours >= 1) {
    c.vitals.waterLackHours = 0;
    c.vitals.waterDamageApplied = 0;
  }
  if (safe && hours >= 24 && healthStatus(c) !== "Погиб") {
    const multiplier = (healer ? 2 : 1) * (lifeSavior(c) ? 2 : 1);
    c.vitals.wounds = Math.max(
      0,
      c.vitals.wounds - Math.floor(hours / 24) * multiplier,
    );
    if (!c.vitals.wounds) c.vitals.lifeSaviorTriggered = false;
  }
  return full;
}
export function exertion(
  c: Character,
  kind: "heavy" | "combat",
  amount: number,
) {
  if (amount <= 0 || !Number.isFinite(amount))
    throw new Error("Укажите длительность усилия.");
  if (c.vitals.effortKind !== kind && c.vitals.effortElapsed > 0)
    throw new Error(
      "Смена занятия не снимает усталость. Продолжение смешанной нагрузки согласуйте с Рефери.",
    );
  const factor = movement(c).rank > 0 ? 2 : 1;
  const first = kind === "heavy" ? 2 / factor : Math.ceil(10 / factor),
    next = kind === "heavy" ? 1 / factor : Math.ceil(5 / factor);
  const previous = c.vitals.effortElapsed,
    total = previous + amount;
  const damage = (n: number) =>
    Math.max(0, Math.floor((n - first - next) / next));
  addWounds(c, damage(total) - damage(previous));
  c.vitals.effortKind = kind;
  c.vitals.effortElapsed = total;
  if (total >= first + next) c.vitals.fatigue = "exhausted";
  else if (total >= first && c.vitals.fatigue === "rested")
    c.vitals.fatigue = "tired";
}
export function payMaintenance(c: Character, id: string, supportId = "") {
  const effect = c.magic.effects.find((x) => x.id === id);
  if (!effect || !effect.active) return;
  const formula = spellById[effect.formulaId];
  if (!formula)
    throw new Error("Укажите известную формулу поддерживаемого воздействия.");
  if (c.magic.timeHours < effect.nextDueHour)
    throw new Error("Срок следующей оплаты ещё не наступил.");
  const multiplier = traditionMultiplier(c, formula.group);
  if (multiplier === null)
    throw new Error("Формула больше недоступна для поддержания.");
  const cost = effect.baseCost * multiplier;
  const item = supportId
    ? activeItems(c).find((x) => x.id === supportId)
    : undefined;
  if (item && (item.magic.effectId || item.name) === "Луна")
    throw new Error(
      "Луна сокращает стоимость одного сотворения, а не поддержания.",
    );
  if (
    item?.magic.gift === "Меч заклинаний" &&
    ["song", "rune"].includes(formula.group)
  )
    throw new Error("Запас меча предназначен для Чар колдовства.");
  const covered = item ? Math.min(cost, assistanceAvailable(c, item)) : 0;
  if (cost - covered > 0 && c.magic.strain + cost - covered > strainLimit(c))
    throw new Error("Недостаточно Предела Напряжения для поддержания.");
  c.magic.strain += cost - covered;
  if (item && covered > 0) {
    if (item.magic.poolKind === "none") item.magic.usesLeft--;
    else item.magic.poolUsed += covered;
    if ((item.magic.effectId || item.name) === "Жемчужина") {
      item.magic.activeMode = "";
      endItemPropertyEffect(c, item.id, "reserve", "Запас израсходован");
    }
  }
  effect.nextDueHour += 24;
}
export function addStrainIncrease(c: Character, reason: string) {
  if (!reason.trim())
    throw new Error("Запишите завершённую подготовку и решение Рефери.");
  if (!arts(c).length)
    throw new Error("Сначала необходимо освоить сверхъестественное искусство.");
  c.magic.increases.push({
    id: newId(),
    amount: 3,
    effective: false,
    reason,
    at: new Date().toISOString(),
  });
}
export function enchantmentUsage(c: Character, day = c.magic.timeHours / 24) {
  return {
    annual: sum(
      c.magic.enchantments
        .filter(
          (x) =>
            x.kind === "item" &&
            x.completionDay <= day &&
            x.completionDay > day - 365,
        )
        .map((x) => x.cost),
    ),
    focuses: sum(
      c.magic.enchantments
        .filter((x) => ["focus", "ward"].includes(x.kind) && x.active)
        .map((x) => x.cost),
    ),
  };
}
export function useScroll(
  c: Character,
  itemId: string,
  formulaId: string,
  cost: number,
) {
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
  if (c.magic.preparation?.status === "preparing")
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
    status: "preparing",
    itemId,
    kind: "scroll",
  };
}
export function activateTalisman(
  c: Character,
  itemId: string,
  mode: string,
  fast = false,
  target = "",
) {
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
  if (modifiers(c).blocksMagic)
    throw new Error("Текущее состояние препятствует сосредоточению.");
  if (c.magic.preparation?.status === "preparing")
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
    status: "preparing",
    itemId,
    kind: "talisman",
  };
}
export function tickMagicRound(c: Character) {
  advanceTime(c, 1 / 600);
}
export function activateRenewable(
  c: Character,
  itemId: string,
  formulaId: string,
  baseCost: number,
) {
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
  if (c.magic.preparation?.status === "preparing")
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
    status: "preparing",
    itemId,
    kind: "renewable",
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
  const item = owned(c).find((x) => x.id === itemId && x.location === "self");
  if (!item || item.magic.useKind !== "ward")
    throw new Error("Охранный узор недоступен.");
  if (c.magic.strain + 1 > strainLimit(c))
    throw new Error("Недостаточно свободного Предела Напряжения.");
  c.magic.strain++;
  item.magic.usesLeft = 1;
}

export type MagicEffect = Character["magic"]["effects"][number];
export function durationFromText(text: string): {
  kind: DurationKind;
  amount?: number;
} {
  const value = text.trim().toLocaleLowerCase("ru");
  const m = value.match(
    /^(\d+(?:[.,]\d+)?)\s+(раунд\S*|минут\S*|час\S*|день|дня|дней|сутки|суток)$/,
  );
  if (m) {
    const n = Number(m[1].replace(",", "."));
    return {
      kind: /^раунд/.test(m[2])
        ? "rounds"
        : /^минут/.test(m[2])
          ? "minutes"
          : /^час/.test(m[2])
            ? "hours"
            : "days",
      amount: n,
    };
  }
  if (value === "мгновенно") return { kind: "instant" };
  if (value === "постоянно") return { kind: "permanent" };
  if (/до (?:окончания|конца) схватки/.test(value))
    return { kind: "encounter" };
  if (/сосредоточ/.test(value)) return { kind: "concentration" };
  return { kind: "condition" };
}
export function makeEffect(
  c: Character,
  name: string,
  formulaId: string,
  baseCost: number,
  kind: DurationKind,
  amount?: number,
): MagicEffect {
  const effect: MagicEffect = {
    id: newId(),
    name,
    formulaId,
    baseCost,
    nextDueHour: c.magic.timeHours + 24,
    active: false,
    notes: "",
    durationKind: kind,
    status: "pending",
    target: "",
    canEnd: kind === "concentration",
    ...(amount !== undefined ? { remaining: amount } : {}),
  };
  c.magic.effects.push(effect);
  return effect;
}
/** Older completed preparations require an explicit result; import itself is inert. */
export function ensurePreparationEffect(c: Character) {
  const prep = c.magic.preparation;
  if (
    !prep ||
    prep.status !== "Завершено" ||
    prep.effectCreated ||
    prep.kind === "talisman"
  )
    return;
  const spell = spellById[prep.formulaId];
  if (!spell) return;
  const duration = durationFromText(spell.duration);
  const effect = makeEffect(
    c,
    spell.name,
    spell.id,
    prep.baseCost,
    duration.kind,
    duration.amount,
  );
  effect.target = prep.target || "Не указана";
  effect.notes = spell.duration + "\n" + spell.body;
  prep.effectCreated = true;
  return effect.id;
}
export function resolveMagicEffect(
  c: Character,
  id: string,
  success: boolean,
  result = "",
  duration?: { kind: DurationKind; amount?: number },
) {
  const effect = c.magic.effects.find((x) => x.id === id);
  if (!effect || effect.status !== "pending")
    throw new Error("Результат воздействия уже зафиксирован.");
  if (duration) {
    if (
      duration.amount !== undefined &&
      (!Number.isFinite(duration.amount) || duration.amount < 0)
    )
      throw new Error("Укажите неотрицательную продолжительность.");
    effect.durationKind = duration.kind;
    effect.remaining = duration.amount;
  }
  effect.result = result;
  effect.status = !success
    ? "resisted"
    : effect.durationKind === "instant"
      ? "ended"
      : "active";
  effect.active = effect.status === "active";
  if (effect.sourceItemId) {
    const item = c.items.find((x) => x.id === effect.sourceItemId);
    if (
      effect.active &&
      effect.contact &&
      (!item ||
        item.status !== "owned" ||
        item.location !== "self" ||
        !item.equipped)
    )
      throw new Error("Утрачен контакт с предметом.");
    if (
      success &&
      item?.magic.effectId === "Воздух" &&
      effect.property === "flight"
    )
      item.magic.lastUsedHour = c.magic.timeHours;
    if (effect.active && item) {
      item.magic.activeMode = effect.property ?? "custom";
      item.magic.remainingRounds =
        effect.durationKind === "rounds" ? (effect.remaining ?? 0) : 0;
    }
  }
}
export function endMagicEffect(
  c: Character,
  id: string,
  reason = "Воздействие окончено",
) {  const effect = c.magic.effects.find((x) => x.id === id);
  if (!effect) return;
  effect.active = false;
  effect.status = "ended";
  effect.result = reason;
  if (effect.sourceItemId) {
    const item = c.items.find((x) => x.id === effect.sourceItemId);
    if (item && item.magic.activeMode === effect.property) {
      item.magic.activeMode = "";
      item.magic.remainingRounds = 0;
    }
  }
}
/** A one-shot item property closes its tracked effect when its charge is spent. */
function endItemPropertyEffect(
  c: Character,
  itemId: string,
  property: string,
  reason: string,
) {
  for (const effect of c.magic.effects)
    if (
      effect.sourceItemId === itemId &&
      effect.property === property &&
      (effect.active || effect.status === "pending")
    )
      endMagicEffect(c, effect.id, reason);
}
export function stopItemEffect(  c: Character,
  itemId: string,
  reason = "Воздействие прекращено",
) {
  for (const effect of c.magic.effects.filter(
    (x) =>
      x.sourceItemId === itemId &&
      x.contact !== false &&
      (x.active || x.status === "pending"),
  ))
    endMagicEffect(c, effect.id, reason);
  const item = c.items.find((x) => x.id === itemId);
  if (item) {
    item.magic.activeMode = "";
    item.magic.remainingRounds = 0;
  }
}
/** No browser clock: only game-time commands invoke this. Preparation advances separately. */
function elapseMagic(c: Character, hours: number) {
  const units: Partial<Record<DurationKind, number>> = {
    rounds: 600,
    minutes: 60,
    hours: 1,
    days: 1 / 24,
  };
  for (const effect of c.magic.effects.filter(
    (x) => x.active && x.durationKind,
  )) {
    const multiplier = units[effect.durationKind!];
    if (multiplier !== undefined && effect.remaining !== undefined) {
      effect.remaining = Math.max(0, effect.remaining - hours * multiplier);
      if (effect.remaining < 1e-8) {
        effect.remaining = 0;
        endMagicEffect(c, effect.id, "Истекла продолжительность");
      }
    }
    if (effect.active && effect.maintenancePerRound) {
      const cost = effect.maintenancePerRound * hours * 600;
      if (c.magic.strain + cost > strainLimit(c))
        endMagicEffect(
          c,
          effect.id,
          "Недостаточно Предела Напряжения для поддержания",
        );
      else c.magic.strain += cost;
    }
    if (effect.sourceItemId) {
      const item = c.items.find((x) => x.id === effect.sourceItemId);
      if (item && effect.durationKind === "rounds")
        item.magic.remainingRounds = effect.remaining ?? 0;
    }
  }
  // Legacy item counters remain supported; tracked effects are never charged twice.
  const tracked = new Set(
    c.magic.effects
      .filter((x) => x.sourceItemId && x.durationKind)
      .map((x) => x.sourceItemId),
  );
  for (const item of c.items)
    if (!tracked.has(item.id) && item.magic.remainingRounds > 0) {
      item.magic.remainingRounds = Math.max(
        0,
        item.magic.remainingRounds - hours * 600,
      );
      if (item.magic.remainingRounds < 1e-8) {
        item.magic.remainingRounds = 0;
        item.magic.activeMode = "";
      }
    }
  reconcileMagicItems(c);
  if (healthStatus(c) === "Погиб") c.vitals.dead = true;
}
export function reconcileMagicItems(c: Character) {
  for (const item of c.items)
    if (
      item.status !== "owned" ||
      item.quantity <= 0 ||
      item.location !== "self" ||
      !item.equipped
    ) {
      if (
        item.magic.activeMode ||
        c.magic.effects.some(
          (x) =>
            x.sourceItemId === item.id &&
            (x.active || x.status === "pending") &&
            x.contact !== false,
        )
      )
        stopItemEffect(c, item.id, "Утрачен контакт с предметом");
      if (
        c.magic.preparation?.itemId === item.id &&
        c.magic.preparation.status === "preparing"
      )
        c.magic.preparation.status = "Прервано: утрачен контакт с предметом";
    }
  for (const e of c.magic.effects)
    if (
      e.sourceItemId &&
      !c.items.some((x) => x.id === e.sourceItemId) &&
      e.contact !== false &&
      (e.active || e.status === "pending")
    )
      endMagicEffect(c, e.id, "Предмет утрачен");
}
export function beginEncounter(c: Character) {
  c.combat.inEncounter = true;
}
export function endEncounter(c: Character) {
  for (const e of c.magic.effects.filter(
    (x) => x.active && x.durationKind === "encounter",
  ))
    endMagicEffect(c, e.id, "Схватка окончена");
  c.combat.inEncounter = false;
  reconcileMagicItems(c);
  if (healthStatus(c) === "Погиб") c.vitals.dead = true;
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

/**
 * One journal for all magic effects. Older records kept only name/cost/due/active;
 * this deterministic pass adds the same fields new records already have.
 * It never creates effects, spends strain or restores item charges.
 */
export function normalizeMagicEffects(c: Character) {
  if (!c.magic || !Array.isArray(c.magic.effects)) return c;
  for (const effect of c.magic.effects) {
    const spell = effect.formulaId ? spellById[effect.formulaId] : undefined;
    if (!effect.durationKind) {
      const duration = spell
        ? durationFromText(spell.duration)
        : { kind: "condition" as const };
      effect.durationKind = duration.kind;
      if (duration.amount !== undefined && effect.remaining === undefined)
        effect.remaining = duration.amount;
    }
    if (!effect.name && spell) effect.name = spell.name;
    if (!effect.target) effect.target = "Не указана";
    if (!effect.status) effect.status = effect.active ? "active" : "ended";
    if (effect.status === "ended") effect.active = false;
  }
  return c;
}
