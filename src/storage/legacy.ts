import { z } from "zod";
import type { Character } from "../model/character";
import { validateCharacter } from "./validation";

/**
 * Read-only recognition of historical collection-shaped saves.
 * New writes never produce this shape; its only job is extracting one
 * validated character from an old local collection or a psiu-backup file.
 */
const legacyCollectionSchema = z.object({
  version: z.literal(1),
  revision: z.number().int().nonnegative(),
  activeId: z.unknown().optional(),
  characters: z.array(z.unknown()).max(1000),
});

export interface LegacyCollectionInput {
  revision: number;
  activeId?: unknown;
  characters: unknown[];
}
export function parseLegacyCollection(value: unknown): LegacyCollectionInput {
  const parsed = legacyCollectionSchema.safeParse(value);
  if (!parsed.success)
    throw new Error("Неподдерживаемый формат старого сохранения.");
  return parsed.data;
}

export interface LegacyCandidate {
  index: number;
  character: Character;
}
export interface LegacySelection {
  source: "storage" | "backup";
  raw: string;
  revision: number;
  activeId: string;
  recommendedId: string;
  characters: LegacyCandidate[];
  warnings: string[];
}
export function buildLegacySelection({
  characters: items,
  activeId,
  revision,
  raw,
  source,
  requireNonEmpty,
}: {
  characters: unknown[];
  activeId: unknown;
  revision: number;
  raw: string;
  source: "storage" | "backup";
  requireNonEmpty: boolean;
}): LegacySelection {
  if (!Array.isArray(items) || items.length > 1000)
    throw new Error("Неизвестный формат старого сохранения.");
  if (requireNonEmpty && !items.length)
    throw new Error("Резервная копия не содержит персонажей.");
  const warnings: string[] = [];
  const characters = items.map((value, index) => {
    try {
      return { index, character: validateCharacter(value, warnings) };
    } catch (e) {
      throw new Error(
        `Повреждённая запись старого сохранения (${index + 1}): ` +
          (e instanceof Error ? e.message : String(e)),
      );
    }
  });
  if (new Set(characters.map((x) => x.character.id)).size !== characters.length)
    throw new Error("Повторяются идентификаторы персонажей.");
  const active = typeof activeId === "string" ? activeId : "";
  if (!characters.length && active !== "")
    throw new Error(
      source === "backup"
        ? "Активный персонаж отсутствует в резервной копии."
        : "Активный персонаж отсутствует в сохранении.",
    );
  let recommendedId = "";
  if (characters.length === 1)
    recommendedId = characters[0].character.id;
  else if (
    characters.length > 1 &&
    characters.some((x) => x.character.id === active)
  )
    recommendedId = active;
  return {
    source,
    raw,
    revision,
    activeId: active,
    recommendedId,
    characters,
    warnings,
  };
}
export function legacyCharacter(
  selection: LegacySelection,
  id: string,
): Character {
  const found = selection.characters.find((x) => x.character.id === id);
  if (!found) throw new Error("Выберите персонажа из старого сохранения.");
  return found.character;
}
