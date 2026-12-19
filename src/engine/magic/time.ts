import { preparationState, setPreparationState } from "../../model/preparation";
import type { Character } from "../../model/character";
import { deprivationDamage } from "../core";
import { addWounds, healthStatus, lifeSavior } from "../health";
import {
  type MagicEffect,
  endMagicEffect,
  pendingMagicEvents,
  endItemPropertyEffect,
  stopItemEffect,
  syncUndeadEffect,
  isUndeadControl,
} from "./effects";
import { ticks, TICKS_PER_HOUR, at } from "./clock";
import {
  recoverStrain,
  maintenanceSupport,
  maintenanceDueCost,
  assistanceAvailable,
  strainLimit,
} from "./resources";
import { movement } from "../equipment/load";
import type { DurationKind } from "../magic-items";
import { reconcilePreparation } from "./preparation";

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
const durationHours = (e: MagicEffect) =>
  ({ rounds: 1 / 600, minutes: 1 / 60, hours: 1, days: 24 })[
    e.durationKind as "rounds"
  ];
export function failMaintenance(c: Character, e: MagicEffect, reason: string) {
  if (!e.maintenance) return;
  e.maintenance.pending = false;
  if (e.maintenance.failure === "suspend") {
    e.active = false;
    e.status = "suspended";
    e.linkState = "suspended";
    e.result = reason;
    return;
  }
  if (isUndeadControl(e) && e.undeadTargets?.length) {
    const now = ticks(c.magic.timeHours);
    const due = e.undeadTargets.filter((t) => ticks(t.nextDueHour) <= now);
    if (due.length && due.length < e.undeadTargets.length) {
      e.undeadTargets = e.undeadTargets.filter(
        (t) => ticks(t.nextDueHour) > now,
      );
      syncUndeadEffect(e);
      e.active = true;
      e.status = "active";
      return;
    }
  }
  endMagicEffect(c, e.id, reason);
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
    // Healer care and the sword gift "Спаситель жизни" give the same ×2
    // natural-healing benefit and never stack with each other.
    const multiplier = healer || lifeSavior(c) ? 2 : 1;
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
  const dueTargets = e.undeadTargets
    ? e.undeadTargets.filter(
        (t) => ticks(t.nextDueHour) <= ticks(c.magic.timeHours),
      )
    : null;
  if (e.undeadTargets && !dueTargets?.length)
    throw new Error("Срок следующей оплаты ещё не наступил.");
  const cost = maintenanceDueCost(c, e);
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
  if (dueTargets) {
    for (const target of dueTargets)
      target.nextDueHour = at(target.nextDueHour, e.maintenance.intervalHours);
    syncUndeadEffect(e);
  } else e.nextDueHour = at(e.nextDueHour, e.maintenance.intervalHours);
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
export function tickMagicRound(c: Character) {
  advanceTime(c, 1 / 600);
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
        preparationState(c.magic.preparation) === "preparing"
      )
        setPreparationState(c.magic.preparation, "interrupted", "lost-contact");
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
