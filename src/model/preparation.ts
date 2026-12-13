export const preparationStates = [
  "preparing",
  "completed",
  "interrupted",
  "cancelled",
  "requires-review",
] as const;
export type PreparationState = (typeof preparationStates)[number];
export const preparationReasons = [
  "hit",
  "blocked-condition",
  "broken-link",
  "lost-contact",
  "missing-property",
  "voluntary",
  "legacy-interruption",
  "legacy-cancellation",
  "unknown-status",
  "legacy-review",
] as const;
export type PreparationReason = (typeof preparationReasons)[number];
interface PreparationRecord {
  state?: PreparationState;
  reason?: PreparationReason;
  reasonText?: string;
  /** Historical input from an older save, never updated by a transition. */
  status?: string;
  reviewRequired?: boolean;
}
type State = Pick<PreparationRecord, "state" | "reason" | "reasonText"> & {
  state: PreparationState;
};

/** The only adapter that interprets the text of the former preparation format. */
function legacyStatus(status?: string): State {
  if (typeof status !== "string")
    return { state: "requires-review", reason: "unknown-status" };
  switch (status) {
    case "preparing":
      return { state: "preparing" };
    case "Завершено":
      return { state: "completed" };
    case "Прервано попаданием":
      return { state: "interrupted", reason: "hit" };
    case "Прервано: состояние препятствует подготовке магии":
      return { state: "interrupted", reason: "blocked-condition" };
    case "Прервано: связь разрушена":
      return { state: "interrupted", reason: "broken-link" };
    case "Прервано: утрачен контакт с предметом":
      return { state: "interrupted", reason: "lost-contact" };
    case "Отменено добровольно":
      return { state: "cancelled", reason: "voluntary" };
    case "Свойство требует решения Рефери":
      return { state: "requires-review", reason: "missing-property" };
  }
  if (status?.startsWith("Прервано"))
    return { state: "interrupted", reason: "legacy-interruption" };
  if (status?.startsWith("Отменено"))
    return { state: "cancelled", reason: "legacy-cancellation" };
  return { state: "requires-review", reason: "unknown-status" };
}
export function preparationStatus(prep?: PreparationRecord | null) {
  return prep
    ? prep.state !== undefined
      ? { state: prep.state, reason: prep.reason, reasonText: prep.reasonText }
      : legacyStatus(prep.status)
    : undefined;
}
export const preparationState = (prep?: PreparationRecord | null) =>
  preparationStatus(prep)?.state;

/** Metadata-only, idempotent adaptation; no resource, duration or effect changes. */
export function normalizePreparationState(prep?: PreparationRecord | null) {
  if (!prep) return;
  if (prep.state === undefined) Object.assign(prep, legacyStatus(prep.status));
  if (prep.state === "requires-review" && prep.reason === "unknown-status")
    prep.reviewRequired = true;
}
export function setPreparationState(
  prep: PreparationRecord,
  state: PreparationState,
  reason?: PreparationReason,
  reasonText?: string,
) {
  prep.state = state;
  if (reason) prep.reason = reason;
  else delete prep.reason;
  if (reasonText !== undefined) prep.reasonText = reasonText;
  else delete prep.reasonText;
}

/** Keep the string argument of interruptCast compatible at the legacy boundary. */
export function interruptionStatus(reason: string): State {
  if (reason === "voluntary")
    return { state: "cancelled", reason: "voluntary" };
  if (
    reason === "hit" ||
    reason === "blocked-condition" ||
    reason === "broken-link" ||
    reason === "lost-contact"
  )
    return { state: "interrupted", reason };
  const legacy = legacyStatus(reason);
  return legacy.state === "cancelled" || legacy.state === "interrupted"
    ? { ...legacy, reasonText: reason }
    : {
        state: "interrupted",
        reason: "legacy-interruption",
        reasonText: reason,
      };
}
