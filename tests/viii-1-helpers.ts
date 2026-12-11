import { catalogs } from "../src/data";
import { person, magician, randomDice, formula } from "./helpers";
import { generateTrinket } from "../src/engine/inheritance";
import { activateTalisman, advancePreparation, advanceTime, startCast, resolveMagicEffect, payMaintenance, endMagicEffect } from "../src/engine/magic";
import { buyItem, equip, returnPurchase, transferItem } from "../src/engine/equipment";
import { releaseGreenTalisman } from "../src/engine/magic-items";
import { assignHarness } from "../src/engine/expedition";
import { createCharacter, type Character } from "../src/model/character";
export function charm(name: string) {
  const d = catalogs.magicItems.find(x => x.name === name)!;
  const n = catalogs.magicItems.filter(x => x.category === d.category).findIndex(x => x.name === name);
  return generateTrinket(d.category as "amulet" | "talisman", randomDice(Math.floor(n / 6) * 2 + 1, n % 6 + 1, 1, 1));
}
export function caster(limit = 40) {
  const c = magician(); c.mode = "campaign"; c.magic.path = "light";
  c.magic.arts = [{id:"sorcery", initialLimit:limit, acquiredMind:10, at:"Тест"}];
  return c;
}
export function finish(c: Character) { while(c.magic.preparation?.status === "preparing") advancePreparation(c); }
export function cast(c: Character, name: string, group = "common", target = "Цель") {
  const f = formula(name, group); c.magic.known.push(f.id);
  startCast(c, f.id, f.modes[0].cost, "", target); finish(c);
  const e = c.magic.effects.at(-1)!; resolveMagicEffect(c, e.id, true); return e;
}
