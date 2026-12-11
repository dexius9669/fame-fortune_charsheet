import { expect, it } from "vitest";
import { person } from "./helpers";
import {
  activateTalisman,
  advanceTime,
  resolveMagicEffect,
  payMaintenance,
  endMagicEffect,
} from "../src/engine/magic";
import {
  buyItem,
  equip,
  returnPurchase,
  transferItem,
} from "../src/engine/equipment";
import { releaseGreenTalisman } from "../src/engine/magic-items";
import { assignHarness } from "../src/engine/expedition";
import { createCharacter } from "../src/model/character";
import { charm, caster, finish, cast } from "./viii-1-helpers";
it("VIII-R01: Подчинение разума стоит 8 при сотворении и 1 за суточное поддержание", () => {
  const c = caster(),
    e = cast(c, "Подчинение разума");
  advanceTime(c, 24);
  payMaintenance(c, e.id);
  expect(c.magic.strain).toBe(9);
});
it("VIII-R02: без оплаты цель не остаётся под действующей властью через 72 часа", () => {
  const c = caster(),
    e = cast(c, "Подчинение разума");
  advanceTime(c, 72);
  expect(e.active).toBe(false);
});
it("VIII-R03: три раунда Луны расходуют доступные 4 Напряжения перед прекращением", () => {
  const c = caster(5),
    item = charm("Луна");
  c.items.push(item);
  activateTalisman(c, item.id, "water");
  finish(c);
  resolveMagicEffect(c, c.magic.effects.at(-1)!.id, true);
  advanceTime(c, 3 / 600);
  expect(c.magic.strain).toBe(4);
  expect(c.magic.effects.at(-1)!.active).toBe(false);
});
it("VIII-R04: ненадетый Зелёный талисман переносится", () => {
  const c = person(),
    item = charm("Зелёный");
  item.equipped = false;
  c.items.push(item);
  expect(() => transferItem(c, item.id, 1, "stashed")).not.toThrow();
});
it("VIII-R04: после принудительного снятия перенос разрешён", () => {
  const c = person(),
    item = charm("Зелёный");
  c.items.push(item);
  equip(c, item.id, true);
  releaseGreenTalisman(c, item.id, "Снят спутником по решению Рефери");
  expect(() => transferItem(c, item.id, 1, "stashed")).not.toThrow();
});
it("VIII-R05: новое применение при неизвестном контексте не становится бессрочной схваткой", () => {
  const c = caster(),
    item = charm("Алмаз");
  delete c.combat.inEncounter;
  c.items.push(item);
  expect(() => activateTalisman(c, item.id, "protection")).toThrow(/контекст/);
  c.combat.inEncounter = false;
  activateTalisman(c, item.id, "protection");
  finish(c);
  advanceTime(c, 1 / 60);
  expect(c.magic.effects.at(-1)!.active).toBe(false);
});
it("VIII-R05: новый Персонаж начинает вне схватки", () =>
  expect(createCharacter().combat.inEncounter).toBe(false));
it("VIII-R06: отмена телеги освобождает мула и согласует назначение", () => {
  const c = person();
  c.money.gold = 100;
  buyItem(c, "mule");
  buyItem(c, "cart");
  const mule = c.companions.find((x) => x.kind === "animal")!,
    cart = c.companions.find((x) => x.kind === "transport")!;
  assignHarness(c, cart.id, [mule.id]);
  returnPurchase(c, c.items.find((x) => x.catalogId === "cart")!.id);
  expect(mule.draftFor).toBe("");
  expect(mule.assignment).toBe("pack");
});
it("VIII-R08: Турмалин истекает точно на третьем раунде", () => {
  const c = caster(),
    item = charm("Турмалин");
  c.items.push(item);
  activateTalisman(c, item.id, "darkness");
  finish(c);
  advanceTime(c, 2 / 600);
  expect(c.magic.effects.at(-1)!.active).toBe(true);
  advanceTime(c, 1 / 600);
  expect(c.magic.effects.at(-1)!.active).toBe(false);
  endMagicEffect(c, c.magic.effects.at(-1)!.id);
});
