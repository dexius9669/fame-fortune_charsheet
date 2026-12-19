import { expect, it } from "vitest";
import { person } from "./helpers";
import { buyItem, equip, returnPurchase, transferItem } from "../src/engine/equipment";
import { releaseGreenTalisman } from "../src/engine/magic-items";
import { assignHarness } from "../src/engine/expedition";
import { charm } from "./viii-1-helpers";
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
