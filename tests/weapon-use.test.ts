import { expect, it } from "vitest";
import { person, trained } from "./helpers";
import { makeItem } from "../src/engine/equipment";
import { weaponUse, setWeaponMode, setWeaponRange } from "../src/engine/combat";
import { exportCharacter, importJson } from "../src/storage";
function armed() {
  const c = person();
  trained(c, "weapon:mace");
  trained(c, "weapon:throw-javelin");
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
it("смена способа и дистанции дротика не меняет булаву", () => {
  const { c, mace, javelin } = armed();
  setWeaponMode(c, javelin.id, "melee");
  expect(weaponUse(c, javelin).profile.training).toBe(-1);
  expect(weaponUse(c, mace).profile.modifier).toBe(1);
  setWeaponMode(c, javelin.id, "throw");
  setWeaponRange(c, javelin.id, "medium");
  expect(weaponUse(c, javelin).profile.modifier).toBe(0);
  setWeaponRange(c, javelin.id, "far");
  expect(weaponUse(c, javelin).profile.modifier).toBe(-1);
  expect(weaponUse(c, mace).profile.modifier).toBe(1);
  expect(() => setWeaponMode(c, mace.id, "throw")).toThrow();
});
it("режим и дистанция каждого предмета сохраняются через JSON", () => {
  const { c, javelin } = armed();
  setWeaponMode(c, javelin.id, "melee");
  c.combat.weaponRanges = { [javelin.id]: "far" };
  const d = importJson(exportCharacter(c)).characters[0];
  expect(weaponUse(d, d.items.find((x) => x.id === javelin.id)!).mode).toBe(
    "melee",
  );
  expect(
    weaponUse(d, d.items.find((x) => x.id === javelin.id)!).profile
      .rangePenalty,
  ).toBe(0);
  setWeaponMode(d, javelin.id, "throw");
  expect(
    weaponUse(d, d.items.find((x) => x.id === javelin.id)!).profile
      .rangePenalty,
  ).toBe(-2);
});
it("метание кинжала выбирается при наличии именно этой подготовки, лук сохраняет стрельбу", () => {
  const c = person();
  trained(c, "weapon:throw-dagger");
  const dagger = makeItem("dagger"),
    bow = makeItem("shortbow");
  expect(weaponUse(c, dagger).mode).toBe("throw");
  expect(weaponUse(c, bow).mode).toBe("ranged");
  expect(weaponUse(c, bow).throwable).toBe(false);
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
