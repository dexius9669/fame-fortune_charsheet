import { newId } from "../../model/character";
import type { Character } from "../../model/character";
import { spellById } from "../../data";
import { normalizeEnchantedItems } from "../magic-items";

const PLAIN_EFFECT_KEYS = new Set(["id", "name", "target", "notes", "active"]);
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value : "");
const number = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
const hours = (value: number) =>
  Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
const targetsWord = (count: number) =>
  count === 1
    ? "одного"
    : count === 2
      ? "двоих"
      : count === 3
        ? "троих"
        : count === 4
          ? "четверых"
          : `${count} целей`;
function appendLine(notes: string, line: string): string {
  const value = line.trim();
  if (!value || notes.includes(value)) return notes;
  return notes ? `${notes}\n${value}` : value;
}

/**
 * Detects a character whose magic record still carries mechanical fields
 * (or an unfinished preparation). Such a sheet loses automation data when
 * converted, so a local migration must offer its original bytes first.
 */
export function hasLegacyMagicData(raw: unknown): boolean {
  if (!isObject(raw)) return false;
  const magic = raw.magic;
  if (!isObject(magic)) return false;
  if (isObject(magic.preparation)) return true;
  if (!Array.isArray(magic.effects)) return false;
  for (const effect of magic.effects) {
    if (!isObject(effect)) continue;
    if (Object.keys(effect).some((key) => !PLAIN_EFFECT_KEYS.has(key)))
      return true;
  }
  return false;
}

function preparationState(prep: Record<string, unknown>): string {
  if (typeof prep.state === "string") return prep.state;
  const status = text(prep.status);
  if (!status) return "requires-review";
  if (status === "preparing") return "preparing";
  if (status === "Завершено") return "completed";
  if (status.startsWith("Прервано")) return "interrupted";
  if (status.startsWith("Отменено")) return "cancelled";
  return "requires-review";
}

/** Converts an unfinished preparation into one plain editable record; strain is untouched. */
function convertPreparation(
  prep: Record<string, unknown>,
): Record<string, unknown> | null {
  const state = preparationState(prep);
  if (state !== "preparing" && state !== "requires-review") return null;
  const formulaId = text(prep.formulaId);
  const spell =
    formulaId && Object.hasOwn(spellById, formulaId)
      ? spellById[formulaId]
      : undefined;
  const kind = text(prep.kind);
  const name =
    spell?.name ||
    (kind === "talisman"
      ? "Подготовка талисмана"
      : kind === "scroll"
        ? "Подготовка свитка"
        : kind === "renewable"
          ? "Подготовка возобновляемой формулы"
          : formulaId || "Незаконченная подготовка");
  const target = text(prep.target).trim();
  const ownCost = number(prep.ownCost);
  const actualCost = number(prep.actualCost);
  const remaining = number(prep.remaining);
  const rounds = number(prep.rounds);
  const property = text(prep.property).trim();
  const applicationTarget = text(prep.applicationTarget).trim();
  const lines = [`Незаконченная подготовка: ${name}.`];
  if (target) lines.push(`Цель: ${target}.`);
  if (ownCost !== undefined)
    lines.push(`Собственного Напряжения оплачено: ${ownCost}.`);
  else if (actualCost !== undefined)
    lines.push(`Стоимость подготовки: ${actualCost}.`);
  if (
    ownCost !== undefined &&
    actualCost !== undefined &&
    actualCost !== ownCost
  )
    lines.push(`Полная стоимость подготовки: ${actualCost}.`);
  if (remaining !== undefined)
    lines.push(
      rounds !== undefined
        ? `Осталось раундов: ${remaining} из ${rounds}.`
        : `Осталось раундов: ${remaining}.`,
    );
  if (property) lines.push(`Свойство: ${property}.`);
  if (applicationTarget && applicationTarget !== target)
    lines.push(`Цель применения: ${applicationTarget}.`);
  if (state === "requires-review")
    lines.push("Статус подготовки требует уточнения.");
  return {
    id: newId(),
    name,
    target,
    notes: lines.join("\n"),
    active: true,
  };
}

function convertEffect(
  raw: unknown,
  effectsById: Map<string, Record<string, unknown>>,
): Record<string, unknown> {
  const e = isObject(raw) ? raw : {};
  const spell =
    typeof e.formulaId === "string" && Object.hasOwn(spellById, e.formulaId)
      ? spellById[e.formulaId]
      : undefined;
  const name =
    typeof e.name === "string" && e.name.trim()
      ? e.name
      : (spell?.name ?? "Воздействие");
  const target = text(e.target);
  const status = text(e.status);
  const spellName = spell?.name ?? name;
  const undeadControl = spellName === "Управление мёртвыми";
  let notes = text(e.notes);
  const facts: string[] = [];

  const undeadTargets = Array.isArray(e.undeadTargets)
    ? e.undeadTargets.filter(isObject)
    : [];
  const maintenance = isObject(e.maintenance) ? e.maintenance : undefined;
  let count: number | undefined;
  if (undeadTargets.length) count = undeadTargets.length;
  else if (number(e.targetCount) !== undefined) count = number(e.targetCount);
  else if (undeadControl && maintenance) {
    const cost = number(maintenance.cost);
    if (cost && cost > 0) count = cost;
  }
  if (undeadControl) {
    const names: string[] = [];
    for (const entry of undeadTargets) {
      const linkedId = text(entry.animationEffectId);
      const linked = linkedId ? effectsById.get(linkedId) : undefined;
      if (!linked) continue;
      const label = text(linked.target).trim() || text(linked.name).trim();
      if (label && !names.includes(label)) names.push(label);
    }
    if (names.length)
      facts.push(
        `Подчинённые мертвецы: ${names.join(", ")} (${count ?? names.length}).`,
      );
    else if (count)
      facts.push(`Мертвецов под контролем: ${count}.`);
  }

  const dueHours = undeadTargets
    .map((entry) => number(entry.nextDueHour))
    .filter((value): value is number => value !== undefined);
  const dueHour = dueHours.length
    ? Math.min(...dueHours)
    : number(e.nextDueHour);
  const hasPayment =
    !!maintenance || status === "due" || undeadTargets.length > 0;
  if (hasPayment) {
    const cost = maintenance ? number(maintenance.cost) : undefined;
    const interval = maintenance ? number(maintenance.intervalHours) : undefined;
    if (cost !== undefined || interval !== undefined) {
      const every =
        interval === 24
          ? "каждые 24 часа"
          : interval === 1
            ? "за каждый час"
            : interval === 1 / 600
              ? "за каждый раунд"
              : interval !== undefined
                ? `каждые ${hours(interval)} ч`
                : "";
      const costText =
        cost !== undefined
          ? `${cost} ед. Напряжения${every ? ` ${every}` : ""}`
          : every;
      facts.push(`Поддержание: ${costText}.`);
    }
    if (dueHour !== undefined) {
      const forCount =
        undeadControl && count ? ` за ${targetsWord(count)}` : "";
      if (status === "due" || maintenance?.pending === true)
        facts.push(
          `На ${hours(dueHour)}-м часу ожидалась оплата${forCount}.`,
        );
      else
        facts.push(
          `Следующая оплата: на ${hours(dueHour)}-м часу${forCount}.`,
        );
    } else if (status === "due") facts.push("Наступил срок оплаты.");
  }

  if (status === "pending")
    facts.push("Воздействие ожидало разрешения результата.");
  if (status === "ended") facts.push("Воздействие завершено.");
  if (status === "resisted") facts.push("Воздействие не подействовало.");
  if (status === "suspended") facts.push("Воздействие приостановлено.");
  const linkState = text(e.linkState);
  if (linkState === "suspended") facts.push("Связь приостановлена.");
  if (linkState === "broken") facts.push("Связь разрушена.");
  if (isObject(e.resistance)) {
    const resistance = e.resistance;
    const nextSave = number(resistance.nextDueHour);
    if (nextSave !== undefined)
      facts.push(`Следующий спасбросок: на ${hours(nextSave)}-м часу.`);
    const failures = number(resistance.failures);
    if (failures && failures > 0)
      facts.push(`Провалов спасбросков: ${failures}.`);
    if (resistance.permanent === true)
      facts.push("Подчинение постоянное.");
  }

  const durationKind = text(e.durationKind);
  const remaining = number(e.remaining);
  if (remaining !== undefined) {
    const unit =
      durationKind === "rounds"
        ? "раундов"
        : durationKind === "minutes"
          ? "минут"
          : durationKind === "hours"
            ? "часов"
            : durationKind === "days"
              ? "дней"
              : "";
    if (unit) facts.push(`Осталось: ${remaining} ${unit}.`);
  } else if (durationKind === "permanent")
    facts.push("Длительность: постоянно.");
  else if (durationKind === "instant")
    facts.push("Длительность: мгновенно.");
  else if (durationKind === "encounter")
    facts.push("Длительность: до конца схватки.");
  else if (durationKind === "concentration")
    facts.push("Требуется концентрация.");

  for (const fact of facts) notes = appendLine(notes, fact);
  const result = text(e.result);
  if (result.trim() && !notes.includes(result))
    notes = notes ? `${notes}\n${result}` : result;

  let active: boolean;
  if (status === "due" || status === "pending" || status === "active")
    active = true;
  else if (
    status === "ended" ||
    status === "resisted" ||
    status === "suspended"
  )
    active = false;
  else active = typeof e.active === "boolean" ? e.active : false;

  return {
    id: typeof e.id === "string" && e.id ? e.id : newId(),
    name,
    target,
    notes,
    active,
  };
}

/**
 * Converts the former mechanical journal into plain editable records.
 * User-facing name, target, notes, deadlines, expected payments, orders and
 * results are kept as text; timers, links and pending automation stay inert.
 * Repeated normalization is idempotent: converted records carry no legacy keys.
 */
export function normalizeMagicEffects(c: Character) {
  if (!c || typeof c !== "object") return c;
  const magic = c.magic as unknown as Record<string, unknown> | undefined;
  if (!magic || typeof magic !== "object") return c;
  const effects: unknown[] = Array.isArray(magic.effects)
    ? magic.effects
    : [];
  const effectsById = new Map<string, Record<string, unknown>>();
  for (const raw of effects)
    if (isObject(raw) && typeof raw.id === "string")
      effectsById.set(raw.id, raw);
  const converted = effects.map((raw) => convertEffect(raw, effectsById));
  if (isObject(magic.preparation)) {
    const preparation = convertPreparation(magic.preparation);
    if (preparation) converted.push(preparation);
  }
  magic.effects = converted;
  delete magic.preparation;
  delete magic.timeHours;
  delete magic.lastRestHour;
  normalizeEnchantedItems(c);
  return c;
}
