import { beginEncounter, activateTalisman } from "../src/engine/magic";
import { makeItem, equip, useWeapon } from "../src/engine/equipment";
import { person, trained } from "./helpers";
import { cast, caster, charm, finish } from "./viii-1-helpers";

export function followupCharacter() {
  const c = person();
  c.mode = "campaign";
  trained(c, "weapon:club");
  trained(c, "weapon:shortbow");
  c.money.gold = 20;
  const club = makeItem("club"),
    armor = makeItem("armor-medium");
  c.items.push(club, armor, makeItem("shortbow"), makeItem("arrows"));
  equip(c, armor.id, true);
  useWeapon(c, club.id);
  const bells = charm("Колокольчики");
  bells.loadOverride = 1;
  c.items.push(bells);
  equip(c, bells.id, true);
  return c;
}

export function followupMage(withItemEffect = false) {
  const c = caster();
  cast(c, "Зрение Мага");
  const diamond = charm("Алмаз");
  diamond.loadOverride = 1;
  c.items.push(diamond);
  if (withItemEffect) {
    beginEncounter(c);
    activateTalisman(c, diamond.id, "protection");
    finish(c);
  }
  return c;
}
