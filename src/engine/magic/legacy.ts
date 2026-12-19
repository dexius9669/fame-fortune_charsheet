import {
  preparationState,
  normalizePreparationState,
  preparationStatus,
  setPreparationState,
} from "../../model/preparation";
import { type Character, newId, recordRuling } from "../../model/character";
import { spellById } from "../../data";
import type { DurationKind } from "../magic-items";
import {
  ensurePreparationEffect,
  syncUndeadEffect,
  isLiveEffect,
  isUndeadControl,
  isUndeadAnimation,
} from "./effects";
import { ticks } from "./clock";
import { failMaintenance } from "./time";

/**
 * One journal for all magic effects. Older records kept only name/cost/due/active;
 * this deterministic pass adds the same fields new records already have.
 * It never creates effects, spends strain or restores item charges.
 */
export function normalizeMagicEffects(c: Character) {
  normalizePreparationState(c.magic?.preparation);
  if (!c.magic || !Array.isArray(c.magic.effects)) return c;
  for (const e of c.magic.effects) {
    const spell = e.formulaId ? spellById[e.formulaId] : undefined;
    if (!e.name && spell) e.name = spell.name;
    if (!e.target) e.target = "Не указана";
    if (!e.status) e.status = e.active ? "active" : "ended";
    if (["ended", "resisted", "suspended", "due"].includes(e.status))
      e.active = false;
    if (
      spell?.name === "Управление мёртвыми" &&
      !e.undeadTargets &&
      (e.active ||
        ["active", "due", "suspended", "pending"].includes(e.status ?? ""))
    ) {
      const reason =
        "Уточните, какие записи «Оживления мёртвых» подчинены, и срок следующей оплаты.";
      e.reviewRequired = e.reviewRequired?.length
        ? e.reviewRequired.includes(reason)
          ? e.reviewRequired
          : [...e.reviewRequired, reason]
        : [reason];
    }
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
  decision?: "interrupted" | "cancelled",
) {
  const p = c.magic.preparation,
    spell = p ? spellById[p.formulaId] : undefined;
  if (p && preparationStatus(p)?.reason === "unknown-status") {
    if (
      !p.reviewRequired ||
      !reason.trim() ||
      (decision !== "interrupted" && decision !== "cancelled")
    )
      throw new Error(
        "Укажите решение Рефери: прежняя подготовка прервана или отменена.",
      );
    recordRuling(c, "Уточнение прежнего статуса подготовки", reason);
    setPreparationState(p, decision, "legacy-review");
    p.reviewRequired = false;
    p.timingVersion = 1;
    return;
  }
  if (!p || !spell || !p.reviewRequired || !reason.trim())
    throw new Error(
      "Подтвердите обычное сотворение и его оставшийся срок по решению Рефери.",
    );
  if (
    preparationState(p) === "completed" &&
    (!kind ||
      (["rounds", "minutes", "hours", "days"].includes(kind) &&
        (!Number.isFinite(remaining) || remaining! < 0)))
  )
    throw new Error("Укажите известную оставшуюся продолжительность.");
  const legacyPreparation = structuredClone(p);
  recordRuling(c, "Уточнение старой обычной подготовки", reason);
  p.reviewRequired = false;
  p.timingVersion = 1;
  if (preparationState(p) === "completed") {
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
    undeadCount?: number;
    animationIds?: string[];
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
  if (name === "Управление мёртвыми" && details.nextDueHour === undefined)
    throw new Error("Уточните срок следующей оплаты за мертвецов.");
  if (
    name === "Управление мёртвыми" &&
    details.undeadCount !== undefined &&
    (!Number.isSafeInteger(details.undeadCount) ||
      details.undeadCount < 1 ||
      details.undeadCount > 1000)
  )
    throw new Error("Укажите целое число подчинённых мертвецов от 1 до 1000.");
  const selectedAnimations =
    name === "Управление мёртвыми" ? [...new Set(details.animationIds ?? [])] : [];
  if (name === "Управление мёртвыми") {
    if (selectedAnimations.length !== (details.animationIds?.length ?? 0))
      throw new Error("Запись «Оживления мёртвых» выбрана повторно.");
    const controlledElsewhere = new Set(
      c.magic.effects
        .filter((x) => x.id !== e.id && isUndeadControl(x) && isLiveEffect(x))
        .flatMap((x) => (x.undeadTargets ?? []).map((t) => t.animationEffectId))
        .filter((x): x is string => !!x),
    );
    for (const animationId of selectedAnimations) {
      const animation = c.magic.effects.find((x) => x.id === animationId);
      if (!animation || !isUndeadAnimation(animation))
        throw new Error("Выбранное «Оживление мёртвых» не найдено.");
      if (!animation.active && animation.status !== "active")
        throw new Error("Выбранное «Оживление мёртвых» уже завершено.");
      if (controlledElsewhere.has(animationId))
        throw new Error(
          "Выбранное «Оживление мёртвых» уже подчинено другим контролем.",
        );
    }
  }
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
  } else if (name === "Управление мёртвыми") {
    const wasPending = e.status === "pending";
    const count = details.undeadCount ?? e.targetCount ?? 1;
    e.undeadTargets = selectedAnimations.length
      ? selectedAnimations.map((animationId) => ({
          id: newId(),
          animationEffectId: animationId,
          nextDueHour: details.nextDueHour!,
        }))
      : Array.from({ length: count }, () => ({
          id: newId(),
          nextDueHour: details.nextDueHour!,
        }));
    e.maintenance = {
      cost: e.undeadTargets.length,
      intervalHours: 24,
      failure: "end",
      choice: "ask",
    };
    syncUndeadEffect(e);
    e.nextDueHour = details.nextDueHour!;
    e.durationKind = "condition";
    delete e.remaining;
    delete e.animationEffectId;
    if (!wasPending) {
      e.active = true;
      e.status = "active";
    } else {
      e.active = false;
      e.status = "pending";
    }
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
