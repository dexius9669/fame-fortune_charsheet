import { expect, it } from "vitest";
import { person, trained } from "./helpers";
import { gearById, catalogs } from "../src/data";
import { defenseAgainst, equip, makeItem } from "../src/engine/equipment";
import {
  attackProfile,
  countsAsHeavyMelee,
  isPiercingRanged,
  weaponDefenseContext,
  weaponUse,
  setWeaponMode,
  setWeaponRange,
} from "../src/engine/combat";
import { exportCharacter, parseCharacterJson } from "../src/storage";
function armed() {
  const c = person();
  trained(c, "weapon:mace");
  trained(c, "weapon:javelin");
  c.mode = "campaign";
  const mace = makeItem("mace"),
    javelin = makeItem("javelins");
  c.items.push(mace, javelin);
  return { c, mace, javelin };
}
it("булава и освоенное метание дротика одновременно имеют +1", () => {
  const { c, mace, javelin } = armed();
  expect(weaponUse(c, mace).profile.modifier).toBe(1);
  expect(weaponUse(c, javelin).mode).toBe("throw");
  expect(weaponUse(c, javelin).profile.modifier).toBe(1);
  expect(weaponUse(c, mace).throwable).toBe(false);
});
it("смена способа и дистанции дротика не меняет булаву и основной БА", () => {
  const { c, mace, javelin } = armed();
  setWeaponMode(c, javelin.id, "melee");
  expect(weaponUse(c, javelin).profile.training).toBe(-1);
  expect(weaponUse(c, mace).profile.modifier).toBe(1);
  setWeaponMode(c, javelin.id, "throw");
  setWeaponRange(c, javelin.id, "medium");
  // Сохранённая дистанция — предпочтение: основной БА и поправка не меняются.
  expect(weaponUse(c, javelin).profile.modifier).toBe(1);
  expect(weaponUse(c, javelin).profile.rangePenalty).toBe(0);
  expect(
    weaponUse(c, javelin).rangeProfiles.map((x) => [
      x.zone,
      x.meters,
      x.modifier,
    ]),
  ).toEqual([
    ["close", 10, 1],
    ["medium", 20, 0],
    ["far", 30, -1],
  ]);
  setWeaponRange(c, javelin.id, "far");
  expect(weaponUse(c, javelin).profile.modifier).toBe(1);
  expect(weaponUse(c, mace).profile.modifier).toBe(1);
  expect(() => setWeaponMode(c, mace.id, "throw")).toThrow();
});
it("режим и дистанция каждого предмета сохраняются через JSON", () => {
  const { c, javelin } = armed();
  setWeaponMode(c, javelin.id, "melee");
  c.combat.weaponRanges = { [javelin.id]: "far" };
  const d = parseCharacterJson(exportCharacter(c)).character;
  const restored = () => d.items.find((x) => x.id === javelin.id)!;
  expect(weaponUse(d, restored()).mode).toBe("melee");
  expect(weaponUse(d, restored()).range).toBe("far");
  expect(weaponUse(d, restored()).profile.rangePenalty).toBe(0);
  setWeaponMode(d, javelin.id, "throw");
  expect(weaponUse(d, restored()).profile.rangePenalty).toBe(0);
  expect(weaponUse(d, restored()).profile.modifier).toBe(1);
  expect(weaponUse(d, restored()).rangeProfiles.map((x) => x.penalty)).toEqual([
    0, -1, -2,
  ]);
});
it("кинжал использует одну ступень в обоих режимах, лук сохраняет стрельбу", () => {
  const c = person();
  trained(c, "weapon:dagger");
  const dagger = makeItem("dagger"),
    bow = makeItem("shortbow");
  c.items.push(dagger);
  expect(weaponUse(c, dagger).profile.modifier).toBe(1);
  setWeaponMode(c, dagger.id, "throw");
  expect(
    weaponUse(c, dagger).rangeProfiles.map((p) => [p.meters, p.modifier]),
  ).toEqual([
    [5, 1],
    [10, 0],
    [15, -1],
  ]);
  const armor = makeItem("armor-heavy");
  c.items.push(armor);
  equip(c, armor.id, true);
  c.combat.closedHelmet = true;
  expect(attackProfile(c, dagger, true).modifier).toBe(0);
  expect(attackProfile(c, dagger).modifier).toBe(1);
  expect(weaponUse(c, bow).mode).toBe("ranged");
  expect(weaponUse(c, bow).throwable).toBe(false);
});
it("категория оружия соответствует †/*, а «считается тяжёлым» не меняет штраф Силы", () => {
  const light = ["dagger", "shortbow", "staff", "sling", "handaxe"];
  const heavy = [
    "polearm",
    "pike",
    "longbow",
    "greatsword",
    "warhammer",
    "greataxe",
  ];
  const middle = catalogs.gear
    .filter((g) => g.category === "weapon")
    .map((g) => g.id)
    .filter((id) => !light.includes(id) && !heavy.includes(id));
  for (const id of light) expect(gearById[id].grade, id).toBe(0);
  for (const id of heavy) expect(gearById[id].grade, id).toBe(2);
  for (const id of middle) expect(gearById[id].grade, id).toBe(1);
  expect(gearById.mace).toMatchObject({
    grade: 1,
    defensePenaltyVsArmor: "superheavy",
  });
  expect(gearById.bastard).toMatchObject({
    grade: 1,
    versatileGrip: true,
  });

  const c = person();
  c.traits.base.strength = 4;
  c.mode = "campaign";
  const mace = makeItem("mace"),
    bastard = makeItem("bastard"),
    greatsword = makeItem("greatsword");
  c.items.push(mace, bastard, greatsword);
  expect(attackProfile(c, mace).strengthPenalty).toBe(-1);
  expect(attackProfile(c, bastard).strengthPenalty).toBe(-1);
  bastard.hands = "two";
  expect(attackProfile(c, bastard).strengthPenalty).toBe(-1);
  expect(attackProfile(c, greatsword).strengthPenalty).toBe(-2);
});

it("снижение БЗ и бронебойность срабатывают только в указанных случаях", () => {
  expect(countsAsHeavyMelee(gearById.mace)).toBe(false);
  expect(countsAsHeavyMelee(gearById.mace, { targetArmor: "superheavy" })).toBe(
    false,
  );
  expect(countsAsHeavyMelee(gearById.mace, { targetArmor: "heavy" })).toBe(
    false,
  );
  expect(
    weaponDefenseContext(gearById.mace, { targetArmor: "superheavy" }),
  ).toBe("melee-penalty");
  expect(weaponDefenseContext(gearById.mace, { targetArmor: "heavy" })).toBe(
    "melee",
  );

  expect(weaponDefenseContext(gearById.bastard, { twoHands: false })).toBe(
    "melee",
  );
  expect(weaponDefenseContext(gearById.bastard, { twoHands: true })).toBe(
    "melee-penalty",
  );
  expect(countsAsHeavyMelee(gearById.greatsword)).toBe(true);
  expect(weaponDefenseContext(gearById.greatsword)).toBe("heavy");
  expect(weaponDefenseContext(gearById.shortsword)).toBe("melee");
  expect(weaponDefenseContext(gearById.dagger)).toBe("melee");

  expect(isPiercingRanged(gearById.crossbow)).toBe(true);
  expect(isPiercingRanged(gearById.longbow)).toBe(true);
  expect(isPiercingRanged(gearById.compositebow)).toBe(true);
  expect(isPiercingRanged(gearById.shortbow)).toBe(false);
  expect(weaponDefenseContext(gearById.crossbow, { range: "close" })).toBe(
    "piercing-close",
  );
  expect(weaponDefenseContext(gearById.crossbow, { range: "medium" })).toBe(
    "ranged",
  );
  expect(weaponDefenseContext(gearById.shortbow, { range: "close" })).toBe(
    "ranged",
  );
  expect(
    weaponDefenseContext(gearById.javelins, { throwing: true }),
  ).toBe("ranged");
  expect(weaponDefenseContext(gearById.javelins)).toBe("melee");
});

it("defenseAgainst применяет снижение БЗ от булавы и хвата полуторного меча", () => {
  const c = person();
  c.traits.base.strength = 12;
  const plate = makeItem("armor-plate"),
    heavy = makeItem("armor-heavy");
  c.items.push(plate, heavy);
  equip(c, plate.id, true);
  const mace = makeItem("mace");
  expect(defenseAgainst(c, mace).components).toContainEqual({
    name: "Свойство оружия противника",
    modifier: -1,
  });
  equip(c, heavy.id, true);
  expect(defenseAgainst(c, mace).components).not.toContainEqual({
    name: "Свойство оружия противника",
    modifier: -1,
  });

  const bastard = makeItem("bastard");
  bastard.hands = "two";
  expect(defenseAgainst(c, bastard).components).toContainEqual({
    name: "Свойство оружия противника",
    modifier: -1,
  });
  bastard.hands = "one";
  expect(defenseAgainst(c, bastard).components).not.toContainEqual({
    name: "Свойство оружия противника",
    modifier: -1,
  });

  const medium = makeItem("armor-medium");
  c.items.push(medium);
  equip(c, medium.id, true);
  const crossbow = makeItem("crossbow");
  expect(defenseAgainst(c, crossbow, { range: "close" }).right).toBe(false);
  expect(defenseAgainst(c, crossbow, { range: "medium" }).right).toBe(true);
});

it("профиль атаки учитывает контекст посвящения и доспех цели", () => {
  const c = person();
  c.mode = "campaign";
  const sword = makeItem("shortsword");
  sword.magic.enchanted = true;
  sword.magic.B = 3;
  sword.magic.dedicationTarget = "Нежить";
  const mace = makeItem("mace");
  c.items.push(sword, mace);
  expect(attackProfile(c, sword).wounds).toBe(4);
  expect(
    attackProfile(c, sword, false, "close", { dedication: "favored" }).wounds,
  ).toBe(7);
  expect(
    attackProfile(c, sword, false, "close", { dedication: "other" }).wounds,
  ).toBe(3);
  expect(weaponUse(c, sword, { dedication: "favored" }).profile.wounds).toBe(7);
  expect(attackProfile(c, mace).heavy).toBe(false);
  const superheavy = attackProfile(c, mace, false, "close", {
    targetArmor: "superheavy",
  });
  expect(superheavy.heavy).toBe(false);
  expect(superheavy.defenseContext).toBe("melee-penalty");
  expect(weaponUse(c, mace, { targetArmor: "superheavy" }).profile.heavy).toBe(
    false,
  );
});

it("разбивка БЗ называет доспех и щит; отсутствующий двуручный топор не создаёт нулевой строки", async () => {
  const { defense, equip } = await import("../src/engine/equipment");
  const c = person(),
    armor = makeItem("armor-medium"),
    shield = makeItem("shield"),
    sword = makeItem("shortsword");
  c.items.push(armor, shield, sword);
  equip(c, armor.id, true);
  equip(c, shield.id, true);
  c.combat.activeWeaponId = sword.id;
  const p = defense(c);
  expect(p.modifier).toBe(3);
  expect(p.components).toEqual([
    { name: armor.name, modifier: 2, id: armor.id },
    { name: shield.name, modifier: 1, id: shield.id },
  ]);
  expect(p.detail).not.toContain("свой топор");
  expect(p.detail).not.toContain(" 0");
  const axe = makeItem("greataxe");
  c.items.push(axe);
  c.combat.activeWeaponId = axe.id;
  const a = defense(c);
  expect(a.shieldApplies).toBe(false);
  expect(a.shieldReason).toContain("двух рук");
  expect(a.components).toContainEqual({
    name: "Двуручный топор в руках",
    modifier: -1,
  });
});

it("полуторный меч меняет подготовку и снижает БЗ без тяжёлого удара", () => {
  const c = person();
  c.traits.base.strength = 7;
  trained(c, "weapon:sword");
  const sword = makeItem("bastard"),
    shield = makeItem("shield");
  c.items.push(sword, shield);
  equip(c, shield.id, true);
  c.combat.activeWeaponId = sword.id;
  expect(attackProfile(c, sword).modifier).toBe(1);
  expect(defenseAgainst(c, gearById.dagger).shieldApplies).toBe(true);
  sword.hands = "two";
  expect(attackProfile(c, sword)).toMatchObject({
    skill: "greatsword",
    modifier: -1,
    heavy: false,
  });
  expect(defenseAgainst(c, gearById.dagger).shieldApplies).toBe(false);
  trained(c, "weapon:greatsword");
  expect(attackProfile(c, sword).modifier).toBe(1);
  const target = person();
  const light = makeItem("armor-light"),
    medium = makeItem("armor-medium");
  target.items.push(light, medium);
  equip(target, light.id, true);
  expect(defenseAgainst(target, sword)).toMatchObject({
    right: true,
    modifier: 0,
  });
  expect(defenseAgainst(target, gearById.greatsword).right).toBe(false);
  equip(target, medium.id, true);
  expect(defenseAgainst(target, sword).modifier).toBe(1);
  expect(defenseAgainst(target, gearById.mace).modifier).toBe(2);
  target.combat.knockedDown = true;
  expect(defenseAgainst(target, gearById.mace).modifier).toBe(2);
  target.combat.blind = true;
  expect(defenseAgainst(target, sword).right).toBe(false);
  const secondShield = makeItem("shield");
  target.items.push(secondShield);
  equip(target, secondShield.id, true);
  expect(defenseAgainst(target, gearById.mace).modifier).toBe(1);
  target.combat.paralyzed = true;
  expect(defenseAgainst(target, gearById.mace).right).toBe(false);
});
