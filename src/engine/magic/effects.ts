import { preparationState } from "../../model/preparation";
import { type Character, newId } from "../../model/character";
import type { DurationKind } from "../magic-items";
import { spellById } from "../../data";
import { at, ticks } from "./clock";

export function pendingMagicEvents(c: Character) {
  return c.magic.effects.filter(
    (e) =>
      e.maintenance?.pending ||
      e.resistance?.pending ||
      e.status === "pending" ||
      (!!e.reviewRequired?.length &&
        (e.active ||
          ["active", "due", "suspended", "pending"].includes(e.status ?? ""))),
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
export const UNDEAD_CONTROL = "Управление мёртвыми";
export const UNDEAD_ANIMATION = "Оживление мёртвых";
export function isUndeadControl(e: MagicEffect) {
  return spellById[e.formulaId]?.name === UNDEAD_CONTROL;
}
export function isUndeadAnimation(e: MagicEffect) {
  return spellById[e.formulaId]?.name === UNDEAD_ANIMATION;
}
export function isLiveEffect(e: MagicEffect) {
  return (
    e.active ||
    e.status === "pending" ||
    e.status === "due" ||
    e.status === "suspended"
  );
}
/** Derive count, cost and next boundary from confirmed per-target data. */
export function syncUndeadEffect(e: MagicEffect) {
  const targets = e.undeadTargets ?? [];
  if (targets.length) {
    e.targetCount = targets.length;
    if (e.maintenance) e.maintenance.cost = targets.length;
    e.nextDueHour = Math.min(...targets.map((x) => x.nextDueHour));
  } else {
    delete e.targetCount;
    if (e.maintenance) e.maintenance.cost = 0;
  }
}
function controlledAnimations(c: Character) {
  return new Set(
    c.magic.effects
      .filter((e) => isUndeadControl(e) && isLiveEffect(e))
      .flatMap((e) => (e.undeadTargets ?? []).map((t) => t.animationEffectId))
      .filter((id): id is string => !!id),
  );
}
function removeUndeadTargets(
  c: Character,
  control: MagicEffect,
  predicate: (target: {
    id: string;
    animationEffectId?: string;
    nextDueHour: number;
  }) => boolean,
  emptyReason: string,
) {
  const targets = control.undeadTargets ?? [];
  const remaining = targets.filter((x) => !predicate(x));
  if (remaining.length === targets.length) return false;
  control.undeadTargets = remaining;
  syncUndeadEffect(control);
  if (!remaining.length) {
    endMagicEffect(c, control.id, emptyReason);
    return true;
  }
  if (
    (control.status === "due" || control.maintenance?.pending) &&
    ticks(control.nextDueHour) > ticks(c.magic.timeHours)
  ) {
    control.status = "active";
    control.active = true;
    if (control.maintenance) control.maintenance.pending = false;
  }
  return true;
}
export function releaseUndeadTarget(
  c: Character,
  id: string,
  targetId: string,
  reason = "Мертвец отпущен",
) {
  const control = c.magic.effects.find((x) => x.id === id);
  if (!control || !isUndeadControl(control) || !control.undeadTargets)
    throw new Error("Воздействие не является Управлением мёртвыми.");
  const target = control.undeadTargets.find((x) => x.id === targetId);
  if (!target) throw new Error("Цель контроля не найдена.");
  const emptied = removeUndeadTargets(
    c,
    control,
    (x) => x.id === targetId,
    "Контроль над мертвецами прекращён",
  );
  if (emptied && control.undeadTargets?.length)
    control.result = reason;
}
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
  if (spell.name === UNDEAD_CONTROL) {
    const selected = [...new Set(prep.animationIds ?? [])];
    let scheduled: MagicEffect["undeadTargets"] = [];
    if (selected.length) {
      for (const animationId of selected) {
        const animation = c.magic.effects.find((x) => x.id === animationId);
        if (!animation || !isUndeadAnimation(animation))
          throw new Error("Связанное «Оживление мёртвых» не найдено.");
        if (!isLiveEffect(animation) || animation.status === "pending")
          throw new Error("Связанное «Оживление мёртвых» уже завершено.");
      }
      const controlled = controlledAnimations(c);
      scheduled = selected
        .filter((id) => !controlled.has(id))
        .map((id) => ({
          id: newId(),
          animationEffectId: id,
          nextDueHour: at(prep.completedHour!, 24),
        }));
      if (!scheduled.length) {
        prep.effectCreated = true;
        return;
      }
    } else {
      const count = Math.max(1, prep.targetCount ?? 1);
      scheduled = Array.from({ length: count }, () => ({
        id: newId(),
        nextDueHour: at(prep.completedHour!, 24),
      }));
    }
    const effect = makeEffect(
      c,
      spell.name,
      spell.id,
      prep.baseCost,
      "condition",
    );
    effect.onsetHour = prep.completedHour;
    effect.target = prep.target || "Не указана";
    effect.notes = spell.duration + "\n" + spell.body;
    effect.undeadTargets = scheduled;
    effect.maintenance = {
      cost: scheduled.length,
      intervalHours: 24,
      failure: "end",
      choice: "ask",
    };
    syncUndeadEffect(effect);
    effect.nextDueHour = at(prep.completedHour, 24);
    prep.effectCreated = true;
    return effect.id;
  }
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
export function setUndeadControlCount(c: Character, id: string, count: number) {
  const effect = c.magic.effects.find((x) => x.id === id);
  if (!effect?.maintenance || !isUndeadControl(effect))
    throw new Error("Воздействие не является Управлением мёртвыми.");
  if (effect.reviewRequired?.length)
    throw new Error("Сначала уточните старую запись с Рефери.");
  if (!Number.isSafeInteger(count) || count < 0 || count > 1000)
    throw new Error("Укажите целое число мертвецов от 0 до 1000.");
  if (count === 0) {
    if (effect.active || effect.status === "due" || effect.status === "suspended") {
      effect.undeadTargets = [];
      syncUndeadEffect(effect);
      endMagicEffect(c, effect.id, "Контроль над мертвецами прекращён");
    }
    return;
  }
  if (
    !effect.active &&
    effect.status !== "due" &&
    effect.status !== "suspended"
  )
    throw new Error("Воздействие уже окончено.");
  if (!effect.undeadTargets) {
    const due = effect.nextDueHour;
    effect.undeadTargets = Array.from({ length: count }, () => ({
      id: newId(),
      nextDueHour: due,
    }));
    syncUndeadEffect(effect);
    return;
  }
  const linked = effect.undeadTargets.some((x) => x.animationEffectId);
  if (linked && count !== effect.undeadTargets.length)
    throw new Error(
      "Связанных с «Оживлением мёртвых» мертвецов отпускайте по одному.",
    );
  const current = effect.undeadTargets.length;
  if (count < current) effect.undeadTargets = effect.undeadTargets.slice(0, count);
  else
    for (let i = current; i < count; i++)
      effect.undeadTargets.push({
        id: newId(),
        nextDueHour: at(c.magic.timeHours, 24),
      });
  if (!effect.undeadTargets.length) {
    syncUndeadEffect(effect);
    endMagicEffect(c, effect.id, "Контроль над мертвецами прекращён");
    return;
  }
  syncUndeadEffect(effect);
  if (
    (effect.status === "due" || effect.maintenance?.pending) &&
    ticks(effect.nextDueHour) > ticks(c.magic.timeHours)
  ) {
    effect.status = "active";
    effect.active = true;
    effect.maintenance.pending = false;
  }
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
  if (!success && isUndeadControl(effect)) {
    effect.undeadTargets = [];
    delete effect.targetCount;
    delete effect.animationEffectId;
    if (effect.maintenance) {
      effect.maintenance.cost = 0;
      effect.maintenance.pending = false;
    }
  } else if (!success && isUndeadAnimation(effect))
    releaseControlsForAnimation(c, effect, "Оживление не подействовало");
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
function releaseControlsForAnimation(
  c: Character,
  animation: MagicEffect,
  reason: string,
) {
  for (const control of [...c.magic.effects]) {
    if (!isUndeadControl(control)) continue;
    const linkedTargets =
      control.undeadTargets?.filter(
        (x) => x.animationEffectId === animation.id,
      ) ?? [];
    const legacyLinked =
      !control.undeadTargets &&
      !control.reviewRequired?.length &&
      control.animationEffectId === animation.id;
    if (!linkedTargets.length && !legacyLinked) continue;
    if (!isLiveEffect(control)) continue;
    if (legacyLinked) {
      endMagicEffect(c, control.id, reason);
      continue;
    }
    removeUndeadTargets(
      c,
      control,
      (target) => target.animationEffectId === animation.id,
      reason,
    );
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
  if (isUndeadControl(effect)) {
    effect.undeadTargets = [];
    delete effect.targetCount;
    delete effect.animationEffectId;
    if (effect.maintenance) effect.maintenance.cost = 0;
  }
  if (isUndeadAnimation(effect))
    releaseControlsForAnimation(c, effect, "Прекращено оживление");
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
