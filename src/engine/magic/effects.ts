import { newId, type Character } from "../../model/character";

export type MagicEffect = Character["magic"]["effects"][number];

/** Adds a plain editable record. Resolution and consequences stay at the table. */
export function addMagicEffect(c: Character, name = ""): string {
  const effect: MagicEffect = {
    id: newId(),
    name,
    target: "",
    notes: "",
    active: true,
  };
  c.magic.effects.push(effect);
  return effect.id;
}

export function removeMagicEffect(c: Character, id: string) {
  c.magic.effects = c.magic.effects.filter((x) => x.id !== id);
}
