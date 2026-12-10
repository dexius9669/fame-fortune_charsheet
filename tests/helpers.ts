import { createCharacter, type Character } from "../src/model/character";
import { makeStudy } from "../src/engine/education";
import { catalogs } from "../src/data";
export function person() {
  const c = createCharacter();
  c.identity.name = "Кенхельм";
  c.generation.manual = true;
  c.generation.manualReason = "Тестовый перенос";
  c.age = 23;
  c.generation.baseAge = 23;
  return c;
}
export function trained(c: Character, id: string, topic = "Общий") {
  const e = makeStudy(c, id, topic);
  e.requirementsConfirmed = true;
  e.completed = true;
  e.studiedDays = e.assignedDays;
  c.education.push(e);
  return e;
}
export function magician(mind = 10) {
  const c = person();
  c.traits.base.mind = mind;
  trained(c, "sorcery");
  c.magic.known = catalogs.spells
    .filter((x) => x.group === "common")
    .slice(0, 3)
    .map((x) => x.id);
  return c;
}
export function randomDice(...dice: number[]) {
  let i = 0;
  return () => ((dice[i++] ?? 3) - 0.5) / 6;
}
export const formula = (name: string, group = "common") =>
  catalogs.spells.find((x) => x.name === name && x.group === group)!;
