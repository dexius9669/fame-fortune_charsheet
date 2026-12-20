import { newId } from "../../model/character";
import type { Character } from "../../model/character";
import { spellById } from "../../data";
import { normalizeEnchantedItems } from "../magic-items";

const PLAIN_EFFECT_KEYS = new Set(["id", "name", "target", "notes", "active"]);
const PATRON_FIELDS: [string, string][] = [
  ["activity", "Активность и обычаи вида"],
  ["obligations", "Обязательства"],
  ["abilities", "Способности"],
  ["call", "Зов"],
  ["loss", "Последствия нарушения"],
];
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
  if (isObject(magic)) {
    if (isObject(magic.preparation)) return true;
    if (Array.isArray(magic.effects))
      for (const effect of magic.effects) {
        if (!isObject(effect)) continue;
        if (Object.keys(effect).some((key) => !PLAIN_EFFECT_KEYS.has(key)))
          return true;
      }
    const patron = magic.animalPatron;
    if (isObject(patron)) {
      for (const [key] of PATRON_FIELDS)
        if (text(patron[key]).trim() !== "") return true;
    }
    if (Array.isArray(magic.methods))
      for (const record of magic.methods) {
        if (!isObject(record) || record.kind !== "research") continue;
        const description = text(record.description).trim();
        const status = text(record.status).trim();
        if (description || (status && status !== "В работе")) return true;
      }
  }
  if (Array.isArray(raw.items))
    for (const item of raw.items) {
      if (!isObject(item) || !isObject(item.magic)) continue;
      const rounds = item.magic.remainingRounds;
      if (typeof rounds === "number" && Number.isFinite(rounds) && rounds > 0)
        return true;
      const used = item.magic.lastUsedHour;
      if (typeof used === "number" && Number.isFinite(used)) return true;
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

const labelOnce = (label: string, value: string) =>
  value.startsWith(`${label}:`) ? value : `${label}: ${value}`;

/** Folds the former patron prose fields into the single notes field. */
function normalizePatron(magic: Record<string, unknown>) {
  const patron = magic.animalPatron;
  if (!isObject(patron)) return;
  const hasOldFields = PATRON_FIELDS.some(([key]) => Object.hasOwn(patron, key));
  if (!hasOldFields) return;
  const lines: string[] = [];
  for (const [key, label] of PATRON_FIELDS) {
    const value = text(patron[key]).trim();
    if (value) lines.push(labelOnce(label, value));
  }
  const oldNotes = text(patron.notes).trim();
  if (oldNotes) lines.push(labelOnce("Заметки", oldNotes));
  patron.notes = lines.join("\n");
  for (const [key] of PATRON_FIELDS) delete patron[key];
}

/**
 * Collapses old research fields into the single "result" text. A default
 * "В работе" status adds nothing; records already in the new shape stay plain.
 */
function normalizeResearch(magic: Record<string, unknown>) {
  if (!Array.isArray(magic.methods)) return;
  for (const raw of magic.methods) {
    if (!isObject(raw) || raw.kind !== "research") continue;
    const description = text(raw.description).trim();
    const statusText = text(raw.status).trim();
    const status = statusText && statusText !== "В работе" ? statusText : "";
    const result = text(raw.result).trim();
    // Old records always carried the description/status keys; a record
    // created in the new shape has both empty and keeps a plain result.
    if (description || statusText) {
      const lines: string[] = [];
      if (description) lines.push(labelOnce("Условия", description));
      if (status) lines.push(labelOnce("Прогресс", status));
      if (result)
        lines.push(
          /^(Условия|Прогресс|Результат):/.test(result)
            ? result
            : `Результат: ${result}`,
        );
      raw.result = lines.join("\n");
    }
    raw.description = "";
    raw.status = "";
  }
}

/** Moves non-empty old item counters into notes before clearing stale fields. */
function normalizeItemResidue(c: Character) {
  const holder = c as unknown as { items?: unknown };
  if (!Array.isArray(holder.items)) return;
  for (const raw of holder.items) {
    if (!isObject(raw)) continue;
    const magic = isObject(raw.magic) ? raw.magic : undefined;
    if (!magic) continue;
    let notes = text(raw.notes);
    let changed = false;
    if (Object.hasOwn(magic, "remainingRounds")) {
      const value = magic.remainingRounds;
      if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        const next = appendLine(notes, `Осталось раундов: ${hours(value)}.`);
        changed = changed || next !== notes;
        notes = next;
      }
      delete magic.remainingRounds;
    }
    if (Object.hasOwn(magic, "lastUsedHour")) {
      const value = magic.lastUsedHour;
      if (typeof value === "number" && Number.isFinite(value)) {
        const next = appendLine(
          notes,
          `Последнее использование: ${hours(value)}-й час.`,
        );
        changed = changed || next !== notes;
        notes = next;
      }
      delete magic.lastUsedHour;
    }
    if (changed) raw.notes = notes;
  }
}

/**
 * Converts the former mechanical journal into plain editable records.
 * User-facing name, target, notes, deadlines, expected payments, orders and
 * results are kept as text; timers, links and pending automation stay inert.
 * Patron prose, old research fields and item counters are folded into the
 * single editable text fields first. Repeated normalization is idempotent:
 * converted records carry no legacy keys.
 */
export function normalizeMagicEffects(c: Character) {
  if (!c || typeof c !== "object") return c;
  const magic = c.magic as unknown as Record<string, unknown> | undefined;
  if (isObject(magic)) {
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
    normalizePatron(magic);
    normalizeResearch(magic);
  }
  // Facts are transferred first; only then stale temporary item properties
  // of unenchanted items are cleared.
  normalizeItemResidue(c);
  normalizeEnchantedItems(c);
  return c;
}
