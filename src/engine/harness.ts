import type { Character } from "../model/character";
import { personCarrier } from "./logistics";

/** A valid physical link is the source of truth, independent of temporary presence. */
export function companionAssignment(c: Character, id: string) {
  const animal = c.companions.find((x) => x.id === id);
  if (!animal) throw new Error("Животное отсутствует.");
  return animal.draftFor &&
    c.companions.some((x) => x.id === animal.draftFor && x.kind === "transport")
    ? ("draft" as const)
    : animal.assignment === "mount"
      ? ("mount" as const)
      : ("pack" as const);
}
export function releaseHarness(c: Character, id: string) {
  const animal = c.companions.find((x) => x.id === id);
  if (!animal) return;
  animal.draftFor = "";
  if (animal.assignment === "draft") animal.assignment = "pack";
}
export function releaseTransport(c: Character, id: string) {
  for (const animal of c.companions)
    if (animal.draftFor === id) releaseHarness(c, animal.id);
}
/** Repairs technical contradictions without moving cargo or changing presence. */
export function normalizeHarness(c: Character) {
  if (!Array.isArray(c.companions)) return;
  for (const animal of c.companions) {
    // XVIII-09: прежние записи людей не переписываются, кроме ссылки на
    // отсутствующий транспорт: иначе лист не проходит проверку при импорте.
    if (personCarrier(animal.kind)) {
      if (
        animal.draftFor &&
        !c.companions.some(
          (x) => x.id === animal.draftFor && x.kind === "transport",
        )
      )
        releaseHarness(c, animal.id);
      continue;
    }
    if (!animal.draftFor) {
      if (animal.assignment === "draft") animal.assignment = "pack";
      continue;
    }
    const transport = c.companions.find(
      (x) => x.id === animal.draftFor && x.kind === "transport",
    );
    if (!transport || animal.kind !== "animal") {
      releaseHarness(c, animal.id);
      continue;
    }
    const catalogId = (id: string) => {
      const item = c.items?.find(
        (x) => x.carrierIds?.includes(id) || x.id === id,
      );
      return item?.custom?.id ?? item?.catalogId;
    };
    const kind = catalogId(transport.id),
      breed = catalogId(animal.id);
    const allowed =
      kind === "cart"
        ? ["mule", "draft-horse", "warhorse"]
        : kind === "wagon"
          ? ["draft-horse", "warhorse"]
          : kind === "boat"
            ? []
            : undefined;
    if (allowed && breed && !allowed.includes(breed)) {
      releaseHarness(c, animal.id);
      const note =
        "Противоречивая связь с транспортом снята при импорте; назначение уточните с Рефери.";
      if (!animal.notes?.includes(note))
        animal.notes = [animal.notes, note].filter(Boolean).join("\n");
      continue;
    }
    animal.assignment = "draft";
    animal.rider = false;
  }
}
