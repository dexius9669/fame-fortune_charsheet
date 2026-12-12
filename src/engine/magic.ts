import {
  itemProperties,
  amuletActions,
  linkedItemDescription,
  type DurationKind,
} from "./magic-items";
import { catalogs, spellById, type Spell, type SpellGroup } from "../data";
import {
  newId,
  recordRuling,
  type Character,
  type Item,
} from "../model/character";
import {
  activeYellow,
  deprivationDamage,
  initialStrainLimit,
  modifiers,
  permanentScores,
  scores,
  sum,
} from "./core";
import { addWounds, lifeSavior, healthStatus } from "./health";
import { activeItems, owned } from "./equipment/items";
import { movement } from "./equipment/load";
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
    if (!c.magic.tradition) errors.push("Выберите народную традицию фэйри.");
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
  return item.magic.poolKind !== "none" || item.magic.gift === "Меч заклинаний"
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
  application?: "combat" | "sails",
  carrierId = "",
) {
  requireResolvedEvents(c);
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
  if (["Ветер", "Песня Ветра"].includes(formula.name) && !application)
    throw new Error("Выберите применение Ветра: в схватке или для парусов.");
  if (
    carrierId &&
    !c.companions.some((x) => x.id === carrierId && x.kind === "transport")
  )
    throw new Error("Указанное судно отсутствует.");
  if (!["Ветер", "Песня Ветра"].includes(formula.name)) {
    application = undefined;
    carrierId = "";
  }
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
    } else if (
      support.magic.poolKind === "none" &&
      support.magic.gift !== "Меч заклинаний"
    )
      support.magic.usesLeft--;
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
    application,
    carrierId,
    timingVersion: 1,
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
/** A prohibiting state is an interruption, never a pause; accumulated strain stays spent. */
export function reconcilePreparation(c: Character) {
  if (c.magic.preparation?.status === "preparing" && modifiers(c).blocksMagic)
    interruptCast(c, "Прервано: состояние препятствует подготовке магии");
}
export function advancePreparation(c: Character) {
  reconcilePreparation(c);
  const prep = c.magic.preparation;
  if (!prep || prep.status !== "preparing") return;
  if (prep.reviewRequired)
    throw new Error("Уточните старую подготовку по решению Рефери.");
  if (prep.kind === "restoration") {
    const e = c.magic.effects.find((x) => x.id === prep.restoreEffectId);
    if (!e || e.linkState === "broken") {
      prep.status = "Прервано: связь разрушена";
      return;
    }
    if (
      e.resistance?.pending ||
      (e.resistance &&
        !e.resistance.permanent &&
        ticks(e.resistance.nextDueHour) <= ticks(c.magic.timeHours))
    )
      throw new Error("Сначала разрешите еженедельный спасбросок цели.");
  }
  prep.remaining = Math.max(0, prep.remaining - 1);
  if (!prep.remaining) {
    prep.status = "Завершено";
    prep.completedHour = c.magic.timeHours;
    if (prep.kind === "restoration") {
      const e = c.magic.effects.find((x) => x.id === prep.restoreEffectId)!;
      e.active = true;
      e.status = "active";
      e.linkState = "active";
      e.maintenance!.pending = false;
      e.maintenance!.choice = "ask";
      e.nextDueHour = at(c.magic.timeHours, e.maintenance!.intervalHours);
      prep.effectCreated = true;
      return;
    }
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
        if (property.maintain)
          effect.maintenance = {
            cost: property.maintain,
            intervalHours: 1 / 600,
            failure: "end",
            choice: "continue",
          };
        effect.nextDueHour = at(c.magic.timeHours, 1 / 600);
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
function elapseVitals(c: Character, hours: number) {
  if (!Number.isFinite(hours) || hours < 0)
    throw new Error("Время должно быть неотрицательным.");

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
/** Game time uses integer milliseconds at boundaries; one round is exactly six seconds. */
const TICKS_PER_HOUR = 3_600_000;
const ticks = (hours: number) => Math.round(hours * TICKS_PER_HOUR);
const at = (hours: number, delta: number) =>
  (ticks(hours) + ticks(delta)) / TICKS_PER_HOUR;
const durationHours = (e: MagicEffect) =>
  ({ rounds: 1 / 600, minutes: 1 / 60, hours: 1, days: 24 })[
    e.durationKind as "rounds"
  ];
export function pendingMagicEvents(c: Character) {
  return c.magic.effects.filter(
    (e) =>
      e.maintenance?.pending ||
      e.resistance?.pending ||
      e.status === "pending" ||
      (!!e.reviewRequired?.length && e.active),
  );
}
function requireResolvedEvents(c: Character) {
  if (pendingMagicEvents(c).length)
    throw new Error(
      "Сначала разрешите ожидающий результат, спасбросок или оплату в журнале воздействий.",
    );
}
function recoverStrain(c: Character) {
  c.magic.strain = 0;
  c.magic.lastRestHour = c.magic.timeHours;
  for (const increase of c.magic.increases) increase.effective = true;
  for (const item of c.items)
    if (item.location === "self" && item.status === "owned") {
      item.magic.poolUsed = 0;
      item.magic.usesLeft = item.magic.usesMax;
    }
}
function failMaintenance(c: Character, e: MagicEffect, reason: string) {
  if (!e.maintenance) return;
  e.maintenance.pending = false;
  if (e.maintenance.failure === "suspend") {
    e.active = false;
    e.status = "suspended";
    e.linkState = "suspended";
    e.result = reason;
  } else endMagicEffect(c, e.id, reason);
}
/** An unresolved boundary suspends benefits and stops the clock until a choice is recorded. */
function settleBoundary(c: Character) {
  for (const e of c.magic.effects) {
    const r = e.resistance;
    if (
      r &&
      !r.permanent &&
      e.linkState !== "broken" &&
      (e.active || e.status === "suspended" || e.status === "due") &&
      ticks(r.nextDueHour) <= ticks(c.magic.timeHours)
    )
      r.pending = true;
  }
  if (c.magic.effects.some((e) => e.resistance?.pending)) return;
  const due = c.magic.effects
    .filter(
      (e) =>
        e.active &&
        e.maintenance &&
        ticks(e.nextDueHour) <= ticks(c.magic.timeHours),
    )
    .sort((a, b) => (a.maintenance!.order ?? 0) - (b.maintenance!.order ?? 0));
  for (const e of due) {
    const m = e.maintenance!;
    if (m.choice === "stop")
      failMaintenance(c, e, "Носитель отказался от поддержания");
    else if (m.choice === "continue") payMaintenance(c, e.id, m.supportId);
    else {
      e.active = false;
      e.status = "due";
      m.pending = true;
    }
  }
  // Maintained wind expires only when its next interval was declined/unpaid.
  for (const e of c.magic.effects)
    if (
      e.active &&
      !e.maintenance &&
      e.remaining !== undefined &&
      durationHours(e) &&
      ticks(e.remaining * durationHours(e)) <= 0
    )
      endMagicEffect(c, e.id, "Истекла продолжительность");
}
function progressTime(c: Character, hours: number, restEnd?: number) {
  if (
    !Number.isFinite(hours) ||
    hours < 0 ||
    !Number.isSafeInteger(ticks(hours))
  )
    throw new Error("Время должно быть неотрицательным и допустимым.");
  const start = ticks(c.magic.timeHours),
    target = start + ticks(hours);
  let recovered = false;
  if (pendingMagicEvents(c).length)
    return { hours: 0, recovered, blocked: true };
  while (true) {
    settleBoundary(c);
    if (pendingMagicEvents(c).length || ticks(c.magic.timeHours) >= target)
      break;
    let next = target;
    for (const e of c.magic.effects) {
      if (e.reviewRequired?.length) continue;
      if (e.active && e.maintenance)
        next = Math.min(next, ticks(e.nextDueHour));
      const r = e.resistance;
      if (
        r &&
        !r.permanent &&
        e.linkState !== "broken" &&
        (e.active || e.status === "suspended")
      )
        next = Math.min(next, ticks(r.nextDueHour));
      if (
        e.active &&
        !e.maintenance &&
        e.remaining !== undefined &&
        durationHours(e)
      )
        next = Math.min(
          next,
          ticks(c.magic.timeHours) + ticks(e.remaining * durationHours(e)),
        );
    }
    const elapsed = (next - ticks(c.magic.timeHours)) / TICKS_PER_HOUR;
    if (elapsed <= 0) break;
    elapseMagic(c, elapsed);
    elapseVitals(c, elapsed);
    c.magic.timeHours = next / TICKS_PER_HOUR;
    if (restEnd !== undefined && next === ticks(restEnd)) {
      recoverStrain(c);
      recovered = true;
    }
    reconcileMagicItems(c);
  }
  return {
    hours: (ticks(c.magic.timeHours) - start) / TICKS_PER_HOUR,
    recovered,
    blocked: pendingMagicEvents(c).length > 0,
  };
}
export function advanceTime(c: Character, hours: number) {
  return progressTime(c, hours);
}
export function rest(
  c: Character,
  hours: number,
  safe: boolean,
  healer = false,
) {
  if (!Number.isFinite(hours) || hours <= 0)
    throw new Error("Укажите длительность отдыха.");
  const full =
    safe &&
    hours >= 8 &&
    (c.magic.lastRestHour === null ||
      ticks(at(c.magic.timeHours, hours) - c.magic.lastRestHour) >= ticks(24));
  const progress = progressTime(
    c,
    hours,
    full ? at(c.magic.timeHours, hours) : undefined,
  );
  const elapsed = progress.hours;
  if (elapsed >= 8) c.vitals.fatigue = "rested";
  else if (elapsed >= 1 && c.vitals.fatigue === "exhausted")
    c.vitals.fatigue = "tired";
  else if (elapsed >= 1 / 3 && c.vitals.fatigue === "tired")
    c.vitals.fatigue = "rested";
  if (elapsed >= 1 / 3) c.vitals.effortElapsed = 0;
  if (c.vitals.foodRate === "full" && elapsed >= 24) {
    c.vitals.foodLackHours = 0;
    c.vitals.foodDamageApplied = 0;
  }
  if (c.vitals.waterRate === "full" && elapsed >= 1) {
    c.vitals.waterLackHours = 0;
    c.vitals.waterDamageApplied = 0;
  }
  if (safe && elapsed >= 24 && healthStatus(c) !== "Погиб") {
    const multiplier = (healer ? 2 : 1) * (lifeSavior(c) ? 2 : 1);
    c.vitals.wounds = Math.max(
      0,
      c.vitals.wounds - Math.floor(elapsed / 24) * multiplier,
    );
    if (!c.vitals.wounds) c.vitals.lifeSaviorTriggered = false;
  }
  return progress.recovered;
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
export function maintenanceCost(c: Character, effect: MagicEffect) {
  if (!effect.maintenance) return 0;
  if (effect.sourceItemId) return effect.maintenance.cost;
  const formula = spellById[effect.formulaId];
  const multiplier = formula ? traditionMultiplier(c, formula.group) : null;
  return multiplier === null ? null : effect.maintenance.cost * multiplier;
}
export function maintenanceSupport(c: Character, effect: MagicEffect) {
  if (effect.sourceItemId) return [];
  const group = spellById[effect.formulaId]?.group;
  return activeItems(c).filter(
    (item) =>
      item.magic.effectId !== "Луна" &&
      assistanceAvailable(c, item) > 0 &&
      !(
        item.magic.gift === "Меч заклинаний" &&
        ["song", "rune"].includes(group ?? "")
      ),
  );
}
export function planMaintenance(
  c: Character,
  id: string,
  choice: "ask" | "continue" | "stop",
  supportId = "",
  order = 0,
) {
  const e = c.magic.effects.find((x) => x.id === id);
  if (!e?.maintenance || e.status === "ended" || e.linkState === "broken")
    throw new Error("Поддержание недоступно.");
  if (supportId && !maintenanceSupport(c, e).some((x) => x.id === supportId))
    throw new Error("Помощь этого предмета неприменима.");
  e.maintenance.choice = choice;
  e.maintenance.supportId = supportId;
  e.maintenance.order = order;
  if (e.maintenance.pending && choice !== "ask") {
    if (choice === "stop") declineMaintenance(c, id);
    else payMaintenance(c, id, supportId);
  }
}
export function declineMaintenance(c: Character, id: string) {
  const e = c.magic.effects.find((x) => x.id === id);
  if (!e?.maintenance) throw new Error("Воздействие не требует поддержания.");
  failMaintenance(c, e, "Носитель отказался от поддержания");
}
export function payMaintenance(c: Character, id: string, supportId = "") {
  const e = c.magic.effects.find((x) => x.id === id);
  if (
    !e?.maintenance ||
    !(e.active || e.maintenance.pending) ||
    e.linkState === "broken"
  )
    throw new Error("Воздействие не требует доступной оплаты поддержания.");
  if (e.reviewRequired?.length)
    throw new Error("Сначала уточните старую запись с Рефери.");
  if (c.magic.effects.some((x) => x.resistance?.pending))
    throw new Error("Сначала разрешите наступивший спасбросок.");
  if (ticks(c.magic.timeHours) < ticks(e.nextDueHour))
    throw new Error("Срок следующей оплаты ещё не наступил.");
  if (ticks(c.magic.timeHours) > ticks(e.nextDueHour)) {
    failMaintenance(c, e, "Срок поддержания пропущен");
    return false;
  }
  const cost = maintenanceCost(c, e);
  const item = supportId
    ? maintenanceSupport(c, e).find((x) => x.id === supportId)
    : undefined;
  if (supportId && !item) {
    failMaintenance(c, e, "Помощь выбранного предмета недоступна");
    return false;
  }
  const covered =
    item && cost !== null ? Math.min(cost, assistanceAvailable(c, item)) : 0;
  if (cost === null || c.magic.strain + cost - covered > strainLimit(c)) {
    failMaintenance(c, e, "Недостаточно доступного Напряжения для поддержания");
    return false;
  }
  c.magic.strain += cost - covered;
  if (item && covered > 0) {
    if (item.magic.poolKind === "none" && item.magic.gift !== "Меч заклинаний")
      item.magic.usesLeft--;
    else item.magic.poolUsed += covered;
    if (item.magic.effectId === "Жемчужина") {
      item.magic.activeMode = "";
      endItemPropertyEffect(c, item.id, "reserve", "Запас израсходован");
    }
  }
  e.nextDueHour = at(e.nextDueHour, e.maintenance.intervalHours);
  e.maintenance.pending = false;
  e.active = true;
  e.status = "active";
  if (e.linkState) e.linkState = "active";
  return true;
}
export function resolveResistance(
  c: Character,
  id: string,
  success: boolean,
  result = "",
) {
  const e = c.magic.effects.find((x) => x.id === id),
    r = e?.resistance;
  if (!e || !r?.pending || e.linkState === "broken")
    throw new Error("Нет ожидающего спасброска.");
  r.pending = false;
  if (success) {
    endMagicEffect(c, id, result || "Успешный спасбросок разрушил связь");
    return;
  }
  if (e.active) r.failures++;
  if (r.failures >= r.permanentAfter) r.permanent = true;
  r.nextDueHour = at(r.nextDueHour, r.intervalHours);
  e.result = result || "Спасбросок провален";
  settleBoundary(c);
}
export function restoreMindControl(
  c: Character,
  id: string,
  distance: number,
  confirmed: boolean,
  supportId = "",
) {
  requireResolvedEvents(c);
  const e = c.magic.effects.find((x) => x.id === id);
  if (!e || e.linkState !== "suspended")
    throw new Error(
      "Восстановить можно только сохранившуюся приостановленную связь.",
    );
  if (!confirmed || !Number.isFinite(distance) || distance < 0 || distance > 48)
    throw new Error("Подтвердите наличие цели на расстоянии не более 48 м.");
  if (
    e.resistance &&
    !e.resistance.permanent &&
    ticks(e.resistance.nextDueHour) <= ticks(c.magic.timeHours)
  )
    throw new Error("Сначала разрешите еженедельный спасбросок.");
  if (c.magic.preparation?.status === "preparing")
    throw new Error("Сначала завершите текущую подготовку.");
  if (modifiers(c).blocksMagic)
    throw new Error("Текущее состояние препятствует подготовке магии.");
  const multiplier = traditionMultiplier(c, spellById[e.formulaId].group);
  if (multiplier === null) throw new Error("Формула больше недоступна.");
  const support = supportId
    ? maintenanceSupport(c, e).find((x) => x.id === supportId)
    : undefined;
  if (supportId && !support)
    throw new Error("Помощь этого предмета неприменима к восстановлению.");
  const covered = support
    ? Math.min(5 * multiplier, assistanceAvailable(c, support))
    : 0;
  if (c.magic.strain + 5 * multiplier - covered > strainLimit(c))
    throw new Error("Недостаточно свободного Предела Напряжения.");
  if (support && covered > 0) {
    if (
      support.magic.poolKind === "none" &&
      support.magic.gift !== "Меч заклинаний"
    )
      support.magic.usesLeft--;
    else support.magic.poolUsed += covered;
    if (support.magic.effectId === "Жемчужина") {
      support.magic.activeMode = "";
      endItemPropertyEffect(c, support.id, "reserve", "Запас израсходован");
    }
  }
  const cost = 5 * multiplier,
    rounds = c.vitals.conditions.some((x) => x.active && x.kind === "flight")
      ? 4
      : 2;
  c.magic.strain += cost - covered;
  c.magic.preparation = {
    formulaId: e.formulaId,
    baseCost: 5,
    actualCost: cost,
    ownCost: cost - covered,
    saveModifier: 0,
    rounds,
    remaining: rounds,
    target: e.target ?? "",
    status: "preparing",
    kind: "restoration",
    restoreEffectId: id,
    timingVersion: 1,
  };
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
    timingVersion: 1,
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
    nextDueHour: c.magic.timeHours,
    onsetHour: c.magic.timeHours,
    timingVersion: 1,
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
  if (
    !spell ||
    prep.reviewRequired ||
    prep.timingVersion !== 1 ||
    prep.completedHour === undefined
  )
    return;
  const duration = ["Ветер", "Песня Ветра"].includes(spell.name)
    ? {
        kind:
          prep.application === "sails"
            ? ("condition" as const)
            : ("rounds" as const),
        amount: prep.application === "sails" ? undefined : 4,
      }
    : durationFromText(spell.duration);
  const effect = makeEffect(
    c,
    spell.name,
    spell.id,
    prep.baseCost,
    duration.kind,
    duration.amount,
  );
  effect.onsetHour = prep.completedHour;
  effect.application = prep.application;
  effect.carrierId = prep.carrierId;
  if (spell.name === "Подчинение разума") {
    effect.maintenance = {
      cost: 1,
      intervalHours: 24,
      failure: "suspend",
      choice: "ask",
    };
    effect.resistance = {
      intervalHours: 168,
      nextDueHour: at(prep.completedHour, 168),
      failures: 0,
      permanentAfter: 3,
      permanent: false,
    };
  } else if (
    ["Ветер", "Песня Ветра"].includes(spell.name) &&
    prep.application === "sails"
  ) {
    effect.maintenance = {
      cost: 1,
      intervalHours: 1,
      failure: "end",
      choice: "ask",
    };
  } else if (spell.name === "Преследование") {
    effect.resistance = {
      intervalHours: 24,
      nextDueHour: at(prep.completedHour, 24),
      failures: 0,
      permanentAfter: 5,
      permanent: false,
    };
  }
  if (effect.maintenance)
    effect.nextDueHour = at(
      prep.completedHour,
      effect.maintenance.intervalHours,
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
  const e = c.magic.effects.find((x) => x.id === id);
  if (success && e?.sourceItemId && e.property === "profit")
    throw new Error(
      "Зафиксируйте фактическую дополнительную прибыль Изумруда.",
    );
  return resolveEffect(c, id, success, result, duration);
}
function resolveEffect(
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
  if (effect.reviewRequired?.length)
    throw new Error("Сначала уточните старую запись с Рефери.");
  if (success && spellById[effect.formulaId]?.name === "Подчинение разума")
    effect.linkState = "active";
  if (
    !success &&
    effect.sourceItemId &&
    effect.target &&
    effect.target !== "Не указана"
  ) {
    const item = c.items.find((x) => x.id === effect.sourceItemId);
    const lethal =
      item &&
      ((item.magic.effectId === "Кабан" && effect.property === "death") ||
        (["Ящерица", "Красный", "Петух", "Железо", "Свинец"].includes(
          item.magic.effectId,
        ) &&
          ["heat", "force", "basilisk", "iron", "death"].includes(
            effect.property ?? "",
          )));
    if (item && lethal) {
      item.magic.resistanceHistory ??= [];
      item.magic.resistanceHistory.push({
        target: effect.target.trim(),
        property: effect.property!,
        untilHour:
          item.magic.effectId === "Кабан" ? null : at(c.magic.timeHours, 24),
        result: result || "Успешный спасбросок",
      });
    }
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
) {
  const effect = c.magic.effects.find((x) => x.id === id);
  if (!effect) return;
  effect.active = false;
  effect.status = "ended";
  if (effect.linkState) effect.linkState = "broken";
  if (effect.maintenance) effect.maintenance.pending = false;
  if (effect.resistance) effect.resistance.pending = false;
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
export function stopItemEffect(
  c: Character,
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
    if (
      !effect.maintenance &&
      !effect.reviewRequired?.length &&
      multiplier !== undefined &&
      effect.remaining !== undefined
    ) {
      effect.remaining = Math.max(0, effect.remaining - hours * multiplier);
      if (effect.remaining < 1e-8) {
        effect.remaining = 0;
        endMagicEffect(c, effect.id, "Истекла продолжительность");
      }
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
  reconcilePreparation(c);
  const contactSources = new Set(
    c.magic.effects
      .filter(
        (x) => (x.active || x.status === "pending") && x.contact !== false,
      )
      .map((x) => x.sourceItemId),
  );
  const itemIds = new Set(c.items.map((x) => x.id));
  for (const item of c.items)
    if (
      item.status !== "owned" ||
      item.quantity <= 0 ||
      item.location !== "self" ||
      !item.equipped
    ) {
      if (item.magic.activeMode || contactSources.has(item.id))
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
      !itemIds.has(e.sourceItemId) &&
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

/**
 * One journal for all magic effects. Older records kept only name/cost/due/active;
 * this deterministic pass adds the same fields new records already have.
 * It never creates effects, spends strain or restores item charges.
 */
export function normalizeMagicEffects(c: Character) {
  if (!c.magic || !Array.isArray(c.magic.effects)) return c;
  for (const e of c.magic.effects) {
    const spell = e.formulaId ? spellById[e.formulaId] : undefined;
    if (!e.name && spell) e.name = spell.name;
    if (!e.target) e.target = "Не указана";
    if (!e.status) e.status = e.active ? "active" : "ended";
    if (["ended", "resisted", "suspended", "due"].includes(e.status))
      e.active = false;
    if (e.timingVersion === 1) continue;
    e.legacyTiming ??= Object.fromEntries(
      Object.entries(e).filter(
        ([k]) => !["legacyTiming", "reviewRequired"].includes(k),
      ),
    );
    const reasons: string[] = [];
    if (
      ["rounds", "minutes", "hours", "days"].includes(e.durationKind ?? "") &&
      e.remaining === undefined
    )
      reasons.push(
        "Уточните оставшийся срок: прежняя запись его не сохранила.",
      );
    // Never reset duration from a formula on import.
    if (!e.durationKind) {
      e.durationKind = "condition";
      reasons.push(
        "Уточните оставшуюся продолжительность и момент возникновения.",
      );
    }
    if (
      spell &&
      ["Подчинение разума", "Ветер", "Песня Ветра"].includes(spell.name)
    )
      reasons.push(
        "Уточните применение, начало, состояние связи и действительный срок поддержания.",
      );
    if (spell?.name === "Преследование")
      reasons.push(
        "Уточните срок следующего ежедневного спасброска и число прежних провалов.",
      );
    if (e.maintenancePerRound)
      reasons.push("Уточните момент следующего раунда поддержания.");
    if (reasons.length && (e.active || e.status === "pending"))
      e.reviewRequired ??= reasons;
  }
  const prep = c.magic.preparation;
  if (
    prep &&
    !prep.timingVersion &&
    (!prep.kind || prep.kind === "formula") &&
    !prep.effectCreated
  )
    prep.reviewRequired = true;
  return c;
}
/** Explicit Referee confirmation distinguishes an old ordinary casting from ambiguous history. */
export function reviewLegacyPreparation(
  c: Character,
  reason: string,
  remaining?: number,
  kind?: DurationKind,
) {
  const p = c.magic.preparation,
    spell = p ? spellById[p.formulaId] : undefined;
  if (!p || !spell || !p.reviewRequired || !reason.trim())
    throw new Error(
      "Подтвердите обычное сотворение и его оставшийся срок по решению Рефери.",
    );
  if (
    p.status === "Завершено" &&
    (!kind ||
      (["rounds", "minutes", "hours", "days"].includes(kind) &&
        (!Number.isFinite(remaining) || remaining! < 0)))
  )
    throw new Error("Укажите известную оставшуюся продолжительность.");
  const legacyPreparation = structuredClone(p);
  recordRuling(c, "Уточнение старой обычной подготовки", reason);
  p.reviewRequired = false;
  p.timingVersion = 1;
  if (p.status === "Завершено") {
    p.completedHour = c.magic.timeHours;
    const id = ensurePreparationEffect(c);
    if (id) {
      const e = c.magic.effects.find((x) => x.id === id)!;
      e.durationKind = kind;
      e.remaining = remaining;
      if (
        ["Подчинение разума", "Ветер", "Песня Ветра", "Преследование"].includes(
          spell.name,
        )
      ) {
        e.legacyTiming = { preparation: legacyPreparation };
        e.reviewRequired = [
          "Обычное сотворение подтверждено; отдельно уточните действительное начало, оставшийся срок и состояние связи.",
        ];
        e.durationKind = "condition";
        delete e.remaining;
      }
    }
  }
}
export function reviewLegacyEffect(
  c: Character,
  id: string,
  reason: string,
  details: {
    kind: DurationKind;
    remaining?: number;
    onsetHour: number;
    application?: "combat" | "sails";
    nextDueHour?: number;
    linkState?: "active" | "suspended" | "broken";
    nextSaveHour?: number;
    failures?: number;
    permanent?: boolean;
  },
) {
  const e = c.magic.effects.find((x) => x.id === id);
  if (!e?.reviewRequired?.length || !reason.trim())
    throw new Error(
      "Укажите решение Рефери об оставшемся сроке и состоянии воздействия.",
    );
  for (const value of [
    details.remaining,
    details.onsetHour,
    details.nextDueHour,
    details.nextSaveHour,
  ])
    if (value !== undefined && (!Number.isFinite(value) || value < 0))
      throw new Error("Укажите допустимое время.");
  const name = spellById[e.formulaId]?.name;
  if (
    name === "Подчинение разума" &&
    (!details.linkState ||
      details.nextDueHour === undefined ||
      details.nextSaveHour === undefined)
  )
    throw new Error("Уточните состояние связи и оба срока.");
  if (["Ветер", "Песня Ветра"].includes(name ?? "") && !details.application)
    throw new Error("Уточните применение Ветра.");
  if (name === "Преследование" && details.nextSaveHour === undefined)
    throw new Error("Уточните следующий ежедневный спасбросок.");
  recordRuling(c, "Уточнение старого магического воздействия", reason);
  e.durationKind = details.kind;
  e.remaining = details.remaining;
  e.onsetHour = details.onsetHour;
  e.application = details.application;
  e.reviewRequired = [];
  e.timingVersion = 1;
  if (name === "Подчинение разума") {
    e.linkState = details.linkState;
    e.active = details.linkState === "active";
    e.status = e.active
      ? "active"
      : details.linkState === "broken"
        ? "ended"
        : "suspended";
    e.maintenance = {
      cost: 1,
      intervalHours: 24,
      failure: "suspend",
      choice: "ask",
    };
    e.resistance = {
      intervalHours: 168,
      nextDueHour: details.nextSaveHour!,
      failures: details.failures ?? 0,
      permanentAfter: 3,
      permanent: details.permanent ?? false,
    };
  } else if (
    ["Ветер", "Песня Ветра"].includes(name ?? "") &&
    details.application === "sails"
  ) {
    e.maintenance = {
      cost: 1,
      intervalHours: 1,
      failure: "end",
      choice: "ask",
    };
    e.durationKind = "condition";
    delete e.remaining;
  } else if (e.maintenancePerRound)
    e.maintenance = {
      cost:
        c.items.find((x) => x.id === e.sourceItemId)?.magic.effectId === "Луна"
          ? 2
          : e.maintenancePerRound,
      intervalHours: 1 / 600,
      failure: "end",
      choice: "continue",
    };
  if (name === "Преследование")
    e.resistance = {
      intervalHours: 24,
      nextDueHour: details.nextSaveHour!,
      failures: details.failures ?? 0,
      permanentAfter: 5,
      permanent: details.permanent ?? false,
    };
  if (e.maintenance) {
    e.nextDueHour = details.nextDueHour ?? e.nextDueHour;
    if (ticks(e.nextDueHour) < ticks(c.magic.timeHours) && e.active)
      failMaintenance(c, e, "Прежний срок оплаты пропущен; уточнено Рефери");
  }
  return e;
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
