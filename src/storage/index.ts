import { z } from "zod";
import type { Character } from "../model/character";
import { safeKeys, validateCharacter } from "./validation";
import {
  buildLegacySelection,
  parseLegacyCollection,
  type LegacySelection,
} from "./legacy";
import { hasLegacyMagicData } from "../engine/magic/legacy";

export { validateCharacter } from "./validation";
export type { LegacySelection, LegacyCandidate } from "./legacy";
export { legacyCharacter } from "./legacy";

export const STORAGE_KEY = "psiu:fame-fortune:characters:v1";
export const BACKUP_KEY = STORAGE_KEY + ":backup";
export const DAMAGED_KEY = STORAGE_KEY + ":damaged";
/** Устаревший ключ темы: интерфейс всегда светлый, значение игнорируется и не удаляется. */
export const THEME_KEY = "psiu:fame-fortune:theme";
export const LOCAL_VERSION = 2;

export interface LocalSave {
  version: 2;
  revision: number;
  character: Character | null;
}
export function emptyLocalSave(revision = 0): LocalSave {
  return { version: 2, revision, character: null };
}
const localSaveSchema = z.object({
  version: z.literal(2),
  revision: z.number().int().nonnegative(),
  character: z.unknown().nullable(),
});

export type LocalLoad =
  | { kind: "saved"; save: LocalSave; raw: string; warnings: string[] }
  | {
      kind: "legacy-auto";
      legacy: LegacySelection;
      raw: string;
      warnings: string[];
    }
  | {
      kind: "legacy-select";
      legacy: LegacySelection;
      raw: string;
      warnings: string[];
    }
  | { kind: "error"; error: string; raw: string; revision: number };

export function storedRevision(raw: string): number {
  try {
    const value = JSON.parse(raw) as { revision?: unknown };
    return typeof value?.revision === "number" &&
      Number.isInteger(value.revision) &&
      value.revision >= 0
      ? value.revision
      : 0;
  } catch {
    return 0;
  }
}
export function loadLocalSave(
  storage?: Pick<Storage, "getItem">,
): LocalLoad {
  let raw = "";
  try {
    raw = (storage ?? localStorage).getItem(STORAGE_KEY) ?? "";
    if (!raw)
      return {
        kind: "saved",
        save: emptyLocalSave(0),
        raw: "",
        warnings: [],
      };
    const value = JSON.parse(raw) as unknown;
    safeKeys(value);
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error("Неподдерживаемый формат локального сохранения.");
    const version = (value as { version?: unknown }).version;
    if (version === 1) {
      const parsed = parseLegacyCollection(value);
      // Check before validation: migration itself rewrites legacy magic
      // fields in place, which would hide the risk.
      const riskySingle =
        parsed.characters.length === 1 &&
        hasLegacyMagicData(parsed.characters[0]);
      const legacy = buildLegacySelection({
        characters: parsed.characters,
        activeId: parsed.activeId,
        revision: parsed.revision,
        raw,
        source: "storage",
        requireNonEmpty: false,
      });
      // A single sheet without magic automation keeps the simple one-step
      // launch. Legacy magic facts are rewritten, so the player sees the
      // original bytes and confirms the transition first.
      if (legacy.characters.length <= 1 && !riskySingle)
        return {
          kind: "legacy-auto",
          legacy,
          raw,
          warnings: legacy.warnings,
        };
      return {
        kind: "legacy-select",
        legacy,
        raw,
        warnings: legacy.warnings,
      };
    }
    if (version !== LOCAL_VERSION)
      throw new Error("Версия локального сохранения не поддерживается.");
    const parsed = localSaveSchema.parse(value);
    if (parsed.character !== null && hasLegacyMagicData(parsed.character)) {
      // A version 2 sheet saved by the old mechanical engine is still a
      // rewrite of the player's data: require explicit confirmation and keep
      // the original record downloadable until the new write succeeds.
      const legacy = buildLegacySelection({
        characters: [parsed.character],
        activeId: (parsed.character as { id?: unknown }).id,
        revision: parsed.revision,
        raw,
        source: "storage",
        requireNonEmpty: false,
      });
      return {
        kind: "legacy-select",
        legacy,
        raw,
        warnings: legacy.warnings,
      };
    }
    const warnings: string[] = [];
    const character =
      parsed.character === null
        ? null
        : validateCharacter(parsed.character, warnings);
    return {
      kind: "saved",
      save: { version: LOCAL_VERSION, revision: parsed.revision, character },
      raw,
      warnings,
    };
  } catch (e) {
    return {
      kind: "error",
      error:
        "Не удалось прочитать локальное сохранение. " +
        (e instanceof Error ? e.message : String(e)),
      raw,
      revision: storedRevision(raw),
    };
  }
}

export function readLegacyAuxiliary(
  storage?: Pick<Storage, "getItem">,
): { backupRaw: string; damagedRaw: string } {
  let backupRaw = "";
  let damagedRaw = "";
  try {
    const target = storage ?? localStorage;
    backupRaw = target.getItem(BACKUP_KEY) ?? "";
    damagedRaw = target.getItem(DAMAGED_KEY) ?? "";
  } catch {
    /* Storage may be inaccessible; auxiliary legacy keys stay unavailable. */
  }
  return { backupRaw, damagedRaw };
}

export class StorageConflict extends Error {}
export interface SaveOptions {
  expectedRaw?: string;
  /** Explicit recovery of a damaged primary record; the old bytes go to DAMAGED_KEY. */
  replaceDamaged?: boolean;
  /** Retire the obsolete collection backup key after a successful transition. */
  retireBackup?: boolean;
}
export function saveLocalSave(
  character: Character | null,
  expectedRevision: number,
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  options: SaveOptions = {},
): LocalSave {
  try {
    const target = storage ?? localStorage;
    const previous = target.getItem(STORAGE_KEY) ?? "";
    if (options.expectedRaw !== undefined && previous !== options.expectedRaw)
      throw new StorageConflict(
        "Сохранение изменено в другой вкладке. Ваши изменения остаются здесь. Скачайте их JSON или загрузите актуальное сохранение.",
      );
    let nextRevision = expectedRevision + 1;
    if (previous) {
      let remoteRevision: number | undefined;
      try {
        const value = JSON.parse(previous) as unknown;
        safeKeys(value);
        if (
          value &&
          typeof value === "object" &&
          !Array.isArray(value) &&
          (value as { version?: unknown }).version === 1
        )
          remoteRevision = parseLegacyCollection(value).revision;
        else if (
          value &&
          typeof value === "object" &&
          !Array.isArray(value) &&
          (value as { version?: unknown }).version === LOCAL_VERSION
        )
          remoteRevision = localSaveSchema.parse(value).revision;
      } catch {
        if (!options.replaceDamaged)
          throw new Error(
            "Сохранённые данные повреждены. Экспортируйте текущую работу; исходная запись сохранена для восстановления.",
          );
      }
      if (remoteRevision === undefined) {
        if (!options.replaceDamaged)
          throw new Error(
            "Сохранённые данные повреждены. Экспортируйте текущую работу; исходная запись сохранена для восстановления.",
          );
        nextRevision =
          Math.max(expectedRevision, storedRevision(previous)) + 1;
      } else if (
        remoteRevision !== expectedRevision &&
        !(options.replaceDamaged && options.expectedRaw !== undefined)
      ) {
        throw new StorageConflict(
          "Сохранение изменено в другой вкладке. Ваши изменения остаются здесь. Скачайте их JSON или загрузите актуальное сохранение.",
        );
      } else if (options.replaceDamaged && options.expectedRaw !== undefined) {
        nextRevision = Math.max(expectedRevision, remoteRevision) + 1;
      }
    } else if (expectedRevision !== 0)
      throw new StorageConflict(
        "Локальная запись удалена другой вкладкой. Скачайте текущую работу перед загрузкой актуального сохранения.",
      );
    const next: LocalSave = {
      version: LOCAL_VERSION,
      revision: nextRevision,
      character,
    };
    const serialized = JSON.stringify(next);
    const previousDamaged =
      options.replaceDamaged && previous
        ? target.getItem(DAMAGED_KEY)
        : undefined;
    if (options.replaceDamaged && previous)
      target.setItem(DAMAGED_KEY, previous);
    try {
      target.setItem(STORAGE_KEY, serialized);
    } catch (error) {
      if (options.replaceDamaged && previous) {
        try {
          if (previousDamaged === null || previousDamaged === undefined)
            target.removeItem(DAMAGED_KEY);
          else target.setItem(DAMAGED_KEY, previousDamaged);
        } catch {
          /* The original primary record is still intact. */
        }
      }
      throw error;
    }
    if (options.retireBackup !== false) {
      try {
        target.removeItem(BACKUP_KEY);
      } catch {
        /* Best effort: the new primary record is already committed. */
      }
    }
    return next;
  } catch (e) {
    if (e instanceof StorageConflict) throw e;
    if (
      e instanceof Error &&
      (e.message.startsWith("Сохранённые данные") ||
        e.message.startsWith("Не удалось прочитать") ||
        e.message.startsWith("Повреждённая запись"))
    )
      throw e;
    throw new Error(
      "Не удалось сохранить данные: хранилище недоступно или заполнено. Изменения остаются в этой вкладке; повторите сохранение или скачайте JSON.",
    );
  }
}

export function parseCharacterJson(text: string): CharacterImport {
  const result = importJson(text);
  if (result.format !== "character")
    throw new Error("Файл содержит резервную копию, а не лист персонажа.");
  return result;
}
export function exportCharacter(c: Character) {
  return JSON.stringify(
    {
      format: "psiu-character",
      schemaVersion: 3,
      rulesVersion: c.rulesVersion,
      exportedAt: new Date().toISOString(),
      character: c,
    },
    null,
    2,
  );
}
export interface CharacterImport {
  format: "character";
  character: Character;
  warnings: string[];
}
export interface BackupImport {
  format: "backup";
  selection: LegacySelection;
  warnings: string[];
}
export type ImportResult = CharacterImport | BackupImport;
export function importJson(text: string): ImportResult {
  if (text.length > 20000000) throw new Error("Размер JSON превышает 20 МБ.");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(
      "Файл содержит повреждённый JSON. Текущий лист не изменён.",
    );
  }
  safeKeys(value);
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("JSON должен содержать объект персонажа.");
  const data = value as Record<string, unknown>;
  if (![1, 2, 3].includes(Number(data.schemaVersion)))
    throw new Error(
      "Версия схемы не поддерживается. Старые листы ПсИУ и AiF переносят вручную: их механики отличаются.",
    );
  if (data.format === "psiu-backup") {
    if (!Array.isArray(data.characters) || data.characters.length > 1000)
      throw new Error("Неизвестный формат файла.");
    const selection = buildLegacySelection({
      characters: data.characters,
      activeId: data.activeId,
      revision: 0,
      raw: text,
      source: "backup",
      requireNonEmpty: true,
    });
    return { format: "backup", selection, warnings: selection.warnings };
  }
  const warnings: string[] = [];
  if (data.format === "psiu-character") {
    if (!("character" in data)) throw new Error("Неизвестный формат файла.");
    const character = validateCharacter(data.character, warnings);
    return { format: "character", character, warnings };
  }
  if (data.id) {
    const character = validateCharacter(data, warnings);
    return { format: "character", character, warnings };
  }
  throw new Error("Неизвестный формат файла.");
}
export function download(
  filename: string,
  content: string,
  type = "application/json",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function filename(name: string) {
  return name.replace(/[^\p{L}\p{N}_-]/gu, "_").slice(0, 100) || "character";
}
