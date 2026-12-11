import type { Gear } from "../data";

/**
 * Short, source-aligned explanation for catalogue entries whose `body` is
 * empty (armour and shields). It is presentation text, not a second rules
 * engine; combat values still come from `defense()`.
 */
export function gearHelp(g: Gear): string {
  const byId: Record<string, string> = {
    "armor-light":
      "+1 к БЗ; не даёт БЗ против стрелкового, метательного и тяжёлого оружия.",
    "armor-medium":
      "+2 к БЗ; не даёт БЗ против бронебойного стрелкового на ближней дистанции.",
    "armor-heavy":
      "+3 к БЗ; сохраняет БЗ против бронебойного оружия. +3 предполагает закрытый шлем.",
    "armor-plate":
      "+4 к БЗ; сохраняет БЗ против бронебойного оружия. +4 предполагает закрытый шлем.",
    buckler: "+1 к БЗ только в ближнем бою.",
    shield: "+1 к БЗ с фронта.",
    "shield-heavy": "+2 к БЗ с фронта; только для сильных Персонажей.",
  };
  return byId[g.id] || g.body || g.loadText || "";
}
