import { describe, expect, it } from "vitest";
import { buyItem, sellCarrier, woundsWouldKill } from "../src/engine/equipment";
import { sellCarrier as sellCarrierCommand } from "../src/engine/equipment/transactions";
import { woundsWouldKill as woundsWouldKillCheck } from "../src/engine/health";
import { person } from "./helpers";

describe("S-17: новые команды движка доступны из публичного реэкспорта", () => {
  it("sellCarrier и woundsWouldKill выведены в engine/equipment", () => {
    expect(sellCarrier).toBe(sellCarrierCommand);
    expect(woundsWouldKill).toBe(woundsWouldKillCheck);
  });
  it("реэкспортированные команды работают без импорта подмодулей", () => {
    const c = person();
    c.money.gold = 100;
    buyItem(c, "mule");
    const mule = c.companions[0];
    c.vitals.initialWoundLimit = 3;
    c.vitals.wounds = 2;
    expect(woundsWouldKill(c, 1)).toBe(true);
    expect(woundsWouldKill(c, 0.25)).toBe(false);
    sellCarrier(c, mule.id, "stashed", false, 300);
    expect(c.companions).toHaveLength(0);
    expect(c.money.bronze).toBe(300);
  });
});
