import { newId } from "../../model/character";
import type { Character } from "../../model/character";
import { spellById } from "../../data";

/**
 * Converts the former mechanical journal into plain editable records.
 * User-facing name, target, notes and result are kept; unresolved automation
 * fields are discarded rather than executed on import.
 */
export function normalizeMagicEffects(c: Character) {
  if (!c || typeof c !== "object") return c;
  const magic = c.magic as unknown as Record<string, unknown> | undefined;
  if (!magic || typeof magic !== "object") return c;
  delete magic.preparation;
  delete magic.timeHours;
  delete magic.lastRestHour;
  const effects: unknown[] = Array.isArray(magic.effects)
    ? magic.effects
    : [];
  magic.effects = effects.map((raw) => {
    const e =
      raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const spell =
      typeof e.formulaId === "string" &&
      Object.hasOwn(spellById, e.formulaId)
        ? spellById[e.formulaId]
        : undefined;
    const name =
      typeof e.name === "string" && e.name.trim()
        ? e.name
        : (spell?.name ?? "Воздействие");
    const target = typeof e.target === "string" ? e.target : "";
    let notes = typeof e.notes === "string" ? e.notes : "";
    if (
      typeof e.result === "string" &&
      e.result.trim() &&
      !notes.includes(e.result)
    )
      notes = notes ? `${notes}\n${e.result}` : e.result;
    const active =
      typeof e.active === "boolean"
        ? e.active
        : ["active", "pending", "due", "suspended"].includes(
            String(e.status ?? ""),
          );
    return {
      id: typeof e.id === "string" && e.id ? e.id : newId(),
      name,
      target,
      notes,
      active,
    };
  });
  return c;
}
