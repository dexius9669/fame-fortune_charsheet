import type { Character } from "../src/model/character";
import { makeItem, equip, useWeapon } from "../src/engine/equipment";
import { person, trained } from "./helpers";
import { charm } from "./viii-1-helpers";

/** A campaign character covering the screens named in the UX audit. */
export function uxCharacter(): Character {
  const c = person();
  c.mode = "campaign";
  trained(c, "merchant", c.identity.nativeLanguage);
  trained(c, "weapon:dagger");
  c.money.gold = 12;
  c.money.silver = 8;

  const armor = makeItem("armor-medium"),
    shield = makeItem("shield"),
    sword = makeItem("bastard"),
    spear = makeItem("spear"),
    dagger = makeItem("dagger"),
    dagger2 = makeItem("dagger"),
    axe = makeItem("greataxe");
  sword.hands = "one";
  c.items.push(armor, shield, sword, spear, dagger, dagger2, axe);
  equip(c, armor.id, true);
  equip(c, shield.id, true);
  useWeapon(c, sword.id);

  c.items.push(
    makeItem("ration"),
    makeItem("waterskin"),
    makeItem("torches"),
    makeItem("arrows"),
    makeItem("rope"),
  );
  c.items.push(charm("Жемчужина"));
  return c;
}
