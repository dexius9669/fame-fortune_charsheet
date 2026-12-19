import { caster } from "./viii-1-helpers";
import { makeItem } from "../src/engine/equipment";
import { makeRecord } from "../src/model/character";

// Reproducible load fixtures, separate from the author's unchanged control saves.
export function loadFixture(items: number, history = false) {
  const c = caster();
  c.mode = "campaign";
  c.money.gold = 100;
  c.items = Array.from({ length: items }, (_, i) => ({
    ...makeItem("dagger"),
    id: `item-${i}`,
  }));
  if (history) {
    c.records = Array.from({ length: 1000 }, (_, i) => ({
      ...makeRecord("journal", `День ${i}`),
      id: `record-${i}`,
      body: "Запись игровой кампании",
    }));
    c.magic.effects = Array.from({ length: 1000 }, (_, i) => ({
      id: `effect-${i}`,
      name: "Завершившееся воздействие",
      target: "Персонаж",
      notes: "История кампании",
      active: false,
    }));
  }
  return c;
}
