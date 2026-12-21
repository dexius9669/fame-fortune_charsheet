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
    "horse-armor": "Конная броня: +3 к БЗ, Нагрузка 4.",
    kaltrops: "Заграждение против пешего движения; см. правила схватки.",
    fodder: "Корм для животных, одна единица фуража.",
    "ration-tinned": "Сушёный паёк на 7 дней.",
  };
  if (byId[g.id]) return byId[g.id];
  if (g.loadDash)
    return "Прочерк в Нагрузке: 1 шт. не считается; 2–3 шт. — 1 предмет; 4–5 шт. — 2 предмета.";
  if (/^\d+(?:[.,]\d+)?$/.test(g.body.trim()))
    return g.loadText ? `Нагрузка: ${g.loadText}` : "";
  return g.body || g.loadText || "";
}
