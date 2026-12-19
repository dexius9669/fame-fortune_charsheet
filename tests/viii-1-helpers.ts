import { catalogs } from "../src/data";
import { magician, randomDice } from "./helpers";
import { generateTrinket } from "../src/engine/inheritance";
import type { Character } from "../src/model/character";
export function charm(name: string) {
  const d = catalogs.magicItems.find((x) => x.name === name)!;
  const n = catalogs.magicItems
    .filter((x) => x.category === d.category)
    .findIndex((x) => x.name === name);
  return generateTrinket(
    d.category as "amulet" | "talisman",
    randomDice(Math.floor(n / 6) * 2 + 1, (n % 6) + 1, 1, 1),
  );
}
export function caster(limit = 40) {
  const c = magician();
  c.mode = "campaign";
  c.magic.path = "light";
  c.magic.arts = [
    { id: "sorcery", initialLimit: limit, acquiredMind: 10, at: "Тест" },
  ];
  return c;
}
export type CasterCharacter = Character;
