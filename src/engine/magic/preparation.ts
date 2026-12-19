import {
  preparationState,
  setPreparationState,
  normalizePreparationState,
  interruptionStatus,
} from "../../model/preparation";
import type { Character } from "../../model/character";
import {
  requireResolvedEvents,
  endItemPropertyEffect,
  stopItemEffect,
  makeEffect,
  ensurePreparationEffect,
} from "./effects";
import { spellById } from "../../data";
import { knownSpells, traditionMultiplier, arts } from "./knowledge";
import { modifiers } from "../core";
import { owned } from "../equipment/items";
import {
  assistanceAvailable,
  strainLimit,
  spellSaveModifier,
  maintenanceSupport,
} from "./resources";
import { ticks, at } from "./clock";
import { itemProperties, linkedItemDescription } from "../magic-items";
import { naturalMaterialBlocksSpeech } from "../natural-materials";

export function startCast(
  c: Character,
  formulaId: string,
  baseCost: number,
  supportId = "",
  target = "",
  application?: "combat" | "sails",
  carrierId = "",
  targetCount = 1,
  animationIds: string[] = [],
) {
  requireResolvedEvents(c);
  const formula = spellById[formulaId];
  if (!formula || !knownSpells(c).includes(formulaId))
    throw new Error("Формула не изучена.");
  if (preparationState(c.magic.preparation) === "preparing")
    throw new Error(
      "Сначала завершите, отмените или прервите текущую подготовку.",
    );
  if (modifiers(c).blocksMagic)
    throw new Error("Текущее состояние препятствует подготовке магии.");
  // Current Charms have no explicit non-verbal exceptions in the catalog;
  // Runes are traced/drawn and are not blocked automatically.
  if (naturalMaterialBlocksSpeech(c) && formula.group !== "rune")
    throw new Error(
      formula.group === "song"
        ? "Лисья шкура не позволяет исполнять Песни фэйри."
        : "Лисья шкура не позволяет творить Чары, требующие слов.",
    );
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
  if (formula.name === "Управление мёртвыми") {
    if (
      !Number.isSafeInteger(targetCount) ||
      targetCount < 1 ||
      targetCount > 1000
    )
      throw new Error("Укажите целое число подчинённых мертвецов от 1 до 1000.");
    const unique = [...new Set(animationIds)];
    if (unique.length !== animationIds.length)
      throw new Error("Запись «Оживления мёртвых» выбрана повторно.");
    for (const id of unique) {
      const animation = c.magic.effects.find((x) => x.id === id);
      if (
        !animation ||
        spellById[animation.formulaId]?.name !== "Оживление мёртвых"
      )
        throw new Error("Выбранное «Оживление мёртвых» не найдено.");
      if (!animation.active && animation.status !== "active")
        throw new Error("Выбранное «Оживление мёртвых» уже завершено.");
    }
    animationIds = unique;
    if (animationIds.length) targetCount = animationIds.length;
  } else {
    targetCount = 1;
    animationIds = [];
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
    state: "preparing",
    kind: "formula",
    application,
    carrierId,
    ...(formula.name === "Управление мёртвыми"
      ? {
          targetCount,
          ...(animationIds.length ? { animationIds } : {}),
        }
      : {}),
    timingVersion: 1,
  };
}
export function interruptCast(c: Character, reason = "hit") {
  const prep = c.magic.preparation;
  if (!prep || preparationState(prep) !== "preparing") return;
  const next = interruptionStatus(reason);
  setPreparationState(prep, next.state, next.reason, next.reasonText);
  if (prep.itemId && prep.kind === "scroll") {
    const item = c.items.find((x) => x.id === prep.itemId);
    if (item) {
      item.quantity = Math.max(0, item.quantity - 1);
      if (!item.quantity) item.status = "used";
    }
  }
}
/** A prohibiting state is an interruption, never a pause; accumulated strain stays spent. */
export function reconcilePreparation(c: Character) {
  normalizePreparationState(c.magic.preparation);
  const prep = c.magic.preparation;
  if (preparationState(prep) !== "preparing") return;
  const spell = prep?.formulaId ? spellById[prep.formulaId] : undefined;
  if (
    modifiers(c).blocksMagic ||
    (spell &&
      spell.group !== "rune" &&
      naturalMaterialBlocksSpeech(c))
  )
    interruptCast(c, "blocked-condition");
}
export function advancePreparation(c: Character) {
  reconcilePreparation(c);
  const prep = c.magic.preparation;
  if (!prep || preparationState(prep) !== "preparing") return;
  if (prep.reviewRequired)
    throw new Error("Уточните старую подготовку по решению Рефери.");
  if (prep.kind === "restoration") {
    const e = c.magic.effects.find((x) => x.id === prep.restoreEffectId);
    if (!e || e.linkState === "broken") {
      setPreparationState(prep, "interrupted", "broken-link");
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
    setPreparationState(prep, "completed");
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
          setPreparationState(prep, "interrupted", "lost-contact");
          return;
        }
        for (const other of c.items)
          if (other.magic.useKind === "talisman")
            stopItemEffect(c, other.id, "Пробуждён другой талисман");
        const property = itemProperties(c, item).find(
          (x) => x.id === (prep.property ?? prep.target),
        );
        if (!property) {
          setPreparationState(prep, "requires-review", "missing-property");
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
  if (preparationState(c.magic.preparation) === "preparing")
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
    state: "preparing",
    kind: "restoration",
    restoreEffectId: id,
    timingVersion: 1,
  };
}
