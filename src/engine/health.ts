import { type Character } from "../model/character";
import { activeItems } from "./equipment/items";
import { woundLimit } from "./core";

export function lifeSavior(c: Character) {
  return activeItems(c).some(
    (x) => x.magic.enchanted && x.magic.gift === "Спаситель жизни",
  );
}
export function addWounds(c: Character, amount: number) {
  if (!Number.isFinite(amount) || amount < 0)
    throw new Error("Укажите неотрицательное число ранений.");
  if (amount > 0 && c.vitals.lifeSaviorTriggered) c.vitals.dead = true;
  c.vitals.wounds += amount;
  if (
    c.vitals.wounds >= woundLimit(c) &&
    woundLimit(c) > 0 &&
    lifeSavior(c) &&
    !c.vitals.dead
  )
    c.vitals.lifeSaviorTriggered = true;
  else if (c.vitals.wounds >= woundLimit(c) && !c.vitals.lifeSaviorTriggered)
    c.vitals.dead = true;
}
export function healWounds(c: Character, amount: number) {
  if (healthStatus(c) === "Погиб")
    throw new Error(
      "Обычное лечение не возвращает погибшего к жизни. Особое восстановление оформите решением Рефери.",
    );
  c.vitals.wounds = Math.max(0, c.vitals.wounds - amount);
  if (c.vitals.wounds < woundLimit(c)) c.vitals.lifeSaviorTriggered = false;
}
export function healthStatus(c: Character) {
  if (c.vitals.dead || woundLimit(c) <= 0) return "Погиб";
  if (c.vitals.lifeSaviorTriggered)
    return lifeSavior(c) ? "Жив благодаря мечу; недееспособен" : "Погиб";
  return c.vitals.wounds >= woundLimit(c)
    ? "Погиб"
    : c.vitals.wounds > 0
      ? "Ранен"
      : "Здоров";
}
