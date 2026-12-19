import { preparationState } from "../../model/preparation";
import { type Character, newId } from "../../model/character";
import type { DurationKind } from "../magic-items";
import { spellById } from "../../data";
import { at } from "./clock";

export function pendingMagicEvents(c: Character) {
  return c.magic.effects.filter(
    (e) =>
      e.maintenance?.pending ||
      e.resistance?.pending ||
      e.status === "pending" ||
      (!!e.reviewRequired?.length && e.active),
  );
}
export function requireResolvedEvents(c: Character) {
  if (pendingMagicEvents(c).length)
    throw new Error(
      "Сначала разрешите ожидающий результат, спасбросок или оплату в журнале воздействий.",
    );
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
    preparationState(prep) !== "completed" ||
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
  } else if (spell.name === "Управление мёртвыми") {
    const targetCount = Math.max(1, prep.targetCount ?? 1);
    effect.targetCount = targetCount;
    effect.maintenance = {
      cost: targetCount,
      intervalHours: 24,
      failure: "end",
      choice: "ask",
    };
    const animation = [...c.magic.effects]
      .reverse()
      .find(
        (x) =>
          x.active &&
          spellById[x.formulaId]?.name === "Оживление мёртвых",
      );
    if (animation) effect.animationEffectId = animation.id;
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
export function setUndeadControlCount(c: Character, id: string, count: number) {
  const effect = c.magic.effects.find((x) => x.id === id);
  if (
    !effect?.maintenance ||
    spellById[effect.formulaId]?.name !== "Управление мёртвыми"
  )
    throw new Error("Воздействие не является Управлением мёртвыми.");
  if (effect.reviewRequired?.length)
    throw new Error("Сначала уточните старую запись с Рефери.");
  if (!Number.isSafeInteger(count) || count < 0 || count > 1000)
    throw new Error("Укажите целое число мертвецов от 0 до 1000.");
  if (count === 0) {
    if (effect.active || effect.status === "due" || effect.status === "suspended")
      endMagicEffect(c, effect.id, "Контроль над мертвецами прекращён");
    return;
  }
  if (
    !effect.active &&
    effect.status !== "due" &&
    effect.status !== "suspended"
  )
    throw new Error("Воздействие уже окончено.");
  effect.targetCount = count;
  effect.maintenance.cost = count;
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
export function resolveEffect(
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
  if (spellById[effect.formulaId]?.name === "Оживление мёртвых") {
    for (const linked of c.magic.effects)
      if (
        linked.animationEffectId === effect.id &&
        (linked.active ||
          linked.status === "pending" ||
          linked.status === "due" ||
          linked.status === "suspended")
      )
        endMagicEffect(c, linked.id, "Прекращено оживление");
  }
  if (effect.sourceItemId) {
    const item = c.items.find((x) => x.id === effect.sourceItemId);
    if (item && item.magic.activeMode === effect.property) {
      item.magic.activeMode = "";
      item.magic.remainingRounds = 0;
    }
  }
}
/** A one-shot item property closes its tracked effect when its charge is spent. */
export function endItemPropertyEffect(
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
