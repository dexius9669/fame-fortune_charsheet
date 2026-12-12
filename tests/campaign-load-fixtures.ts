import { caster } from "./viii-1-helpers";
import { makeItem } from "../src/engine/equipment";
import { makeRecord } from "../src/model/character";
import { emptyRepository } from "../src/storage";

// Reproducible load fixtures, separate from the author's unchanged control saves.
export function loadFixture(
  characters: number,
  items: number,
  history = false,
) {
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
      formulaId: "",
      baseCost: 0,
      nextDueHour: 0,
      active: false,
      status: "ended" as const,
      notes: "История кампании",
      target: "Персонаж",
      durationKind: "instant" as const,
      timingVersion: 1 as const,
    }));
  }
  const repository = emptyRepository();
  repository.characters = Array.from({ length: characters }, (_, i) => ({
    ...structuredClone(c),
    id: `person-${i}`,
  }));
  repository.activeId = repository.characters[0].id;
  return repository;
}
