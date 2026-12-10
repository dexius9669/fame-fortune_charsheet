import { z } from "zod";
import { characterSchema, newId, type Character } from "../model/character";
import { courseById, gearById, spellById } from "../data";
import { migrateCharacter } from "./migrations";
import {
  ammunitionType,
  containerType,
  containerCapacity,
  containerCount,
  owned,
} from "../engine/equipment";

export const STORAGE_KEY = "psiu:fame-fortune:characters:v1";
export const BACKUP_KEY = STORAGE_KEY + ":backup";
export const THEME_KEY = "psiu:fame-fortune:theme";
export interface Repository {
  version: 1;
  revision: number;
  activeId: string;
  characters: Character[];
}
const repositorySchema = z.object({
  version: z.literal(1),
  revision: z.number().int().nonnegative(),
  activeId: z.string(),
  characters: z.array(z.unknown()).max(1000),
});
const forbidden = new Set(["__proto__", "constructor", "prototype"]);
function safeKeys(value: unknown, depth = 0) {
  if (depth > 60) throw new Error("Слишком глубокая вложенность JSON.");
  if (value && typeof value === "object")
    for (const [key, child] of Object.entries(value)) {
      if (forbidden.has(key))
        throw new Error("JSON содержит недопустимое имя поля.");
      safeKeys(child, depth + 1);
    }
}
export function validateCharacter(input: unknown): Character {
  safeKeys(input);
  const parsed = characterSchema.safeParse(migrateCharacter(input));
  if (!parsed.success) {
    const reason = parsed.error.issues[0];
    throw new Error(
      "Некорректный персонаж: " +
        reason.path.join(".") +
        " — " +
        reason.message,
    );
  }
  const c = parsed.data;
  for (const id of c.magic.known)
    if (!Object.hasOwn(spellById, id))
      throw new Error(
        "Неизвестная формула: " +
          id +
          ". Нужна явная миграция версии или перенос исследования в заметки.",
      );
  for (const item of c.items)
    for (const id of item.magic.formulaIds) {
      if (!Object.hasOwn(spellById, id))
        throw new Error("Неизвестная формула предмета: " + id);
      const cost = item.magic.formulaModes[id];
      if (
        cost !== undefined &&
        !spellById[id].modes.some((x) => x.cost === cost)
      )
        throw new Error(
          "Недопустимый сохранённый режим предмета: " + item.name,
        );
    }
  if (
    new Set(c.items.map((x) => x.id)).size !== c.items.length ||
    new Set(c.education.map((x) => x.id)).size !== c.education.length
  )
    throw new Error("Внутри персонажа повторяются идентификаторы записей.");
  for (const item of c.items)
    if (!item.custom && !Object.hasOwn(gearById, item.catalogId))
      throw new Error(
        "Неизвестный предмет без собственного определения: " + item.name,
      );
  for (const entry of c.education)
    if (
      !entry.custom &&
      !Object.hasOwn(courseById, entry.courseId) &&
      !(
        entry.courseId.startsWith("formula:") &&
        Object.hasOwn(spellById, entry.courseId.slice(8))
      )
    )
      throw new Error(
        "Неизвестный курс без собственного определения: " + entry.courseId,
      );
  const carrierIds = new Set([
    "self",
    "stashed",
    ...c.companions.map((x) => x.id),
  ]);
  for (const item of c.items)
    if (
      !carrierIds.has(item.location) ||
      item.sharedWith.some((x) => !carrierIds.has(x))
    )
      throw new Error("У предмета отсутствует носильщик: " + item.name);
  if (new Set(c.companions.map((x) => x.id)).size !== c.companions.length)
    throw new Error("Повторяются идентификаторы носильщиков.");
  for (const item of c.items)
    if (ammunitionType(item) && !Number.isSafeInteger(item.quantity))
      throw new Error("Количество боеприпасов должно быть целым.");
  for (const item of c.items)
    if (item.containerId && item.status === "owned" && item.quantity > 0) {
      const container = owned(c).find((x) => x.id === item.containerId);
      if (
        !container ||
        !containerType(container) ||
        containerType(container) !== ammunitionType(item) ||
        container.location !== item.location ||
        item.sharedWith.length
      )
        throw new Error("Некорректное размещение боеприпасов: " + item.name);
      if (containerCount(c, container.id) > containerCapacity(container))
        throw new Error("Переполнена ёмкость: " + container.name);
    }
  for (const carrier of c.companions)
    if (
      carrier.draftFor &&
      !c.companions.some(
        (x) => x.id === carrier.draftFor && x.kind === "transport",
      )
    )
      throw new Error("Отсутствует транспорт упряжки.");
  for (const pile of c.coinPiles ?? [])
    if (!carrierIds.has(pile.location))
      throw new Error("У монет отсутствует носильщик.");
  if (!carrierIds.has(c.moneyLocation))
    throw new Error("Неизвестное местонахождение кошелька.");
  return c;
}
export function emptyRepository(): Repository {
  return { version: 1, revision: 0, activeId: "", characters: [] };
}
export function loadRepository(
  storage: Pick<Storage, "getItem"> = localStorage,
): { repository: Repository; error: string; raw: string } {
  let raw = "";
  try {
    raw = storage.getItem(STORAGE_KEY) ?? "";
    if (!raw) return { repository: emptyRepository(), error: "", raw: "" };
    const value = JSON.parse(raw);
    safeKeys(value);
    const parsed = repositorySchema.parse(value);
    const repository: Repository = {
      ...parsed,
      characters: parsed.characters.map(validateCharacter),
    };
    if (
      new Set(repository.characters.map((x) => x.id)).size !==
      repository.characters.length
    )
      throw new Error("Повторяются идентификаторы персонажей.");
    return { repository, error: "", raw };
  } catch (e) {
    return {
      repository: emptyRepository(),
      error:
        "Не удалось прочитать локальное сохранение. " +
        (e instanceof Error ? e.message : String(e)),
      raw,
    };
  }
}
export function saveRepository(
  repository: Repository,
  expectedRevision: number,
  storage: Pick<Storage, "getItem" | "setItem"> = localStorage,
): Repository {
  const previous = storage.getItem(STORAGE_KEY);
  if (previous) {
    let remote: { revision: number };
    try {
      remote = repositorySchema.parse(JSON.parse(previous));
    } catch {
      throw new Error(
        "Сохранённые данные повреждены. Экспортируйте текущую работу; исходная запись сохранена для восстановления.",
      );
    }
    if (remote.revision !== expectedRevision)
      throw new Error(
        "Сохранение изменено в другой вкладке. Экспортируйте текущую работу или перечитайте сохранённые данные.",
      );
  }
  const next = { ...repository, revision: expectedRevision + 1 };
  const serialized = JSON.stringify(next);
  try {
    if (previous) storage.setItem(BACKUP_KEY, previous);
    storage.setItem(STORAGE_KEY, serialized);
  } catch {
    throw new Error(
      "Не удалось сохранить данные: хранилище недоступно или заполнено. Скачайте резервную копию JSON.",
    );
  }
  return next;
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
export function exportBackup(repository: Repository) {
  return JSON.stringify(
    {
      format: "psiu-backup",
      schemaVersion: 3,
      exportedAt: new Date().toISOString(),
      characters: repository.characters,
      activeId: repository.activeId,
    },
    null,
    2,
  );
}
export function importJson(text: string, existing: Character[] = []) {
  if (text.length > 20000000) throw new Error("Размер JSON превышает 20 МБ.");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(
      "Файл содержит повреждённый JSON. Существующие персонажи сохранены.",
    );
  }
  safeKeys(value);
  if (!value || typeof value !== "object")
    throw new Error(
      "JSON должен содержать объект персонажа или резервную копию.",
    );
  const data = value as Record<string, unknown>;
  if (![1, 2, 3].includes(Number(data.schemaVersion)))
    throw new Error(
      "Версия схемы не поддерживается. Старые листы ПсИУ и AiF переносят вручную: их механики отличаются.",
    );
  const items =
    data.format === "psiu-backup"
      ? data.characters
      : data.format === "psiu-character"
        ? [data.character]
        : data.id
          ? [data]
          : null;
  if (!Array.isArray(items) || items.length > 1000)
    throw new Error("Неизвестный формат файла.");
  const ids = new Set(existing.map((x) => x.id));
  let copies = 0;
  const characters = items.map((input) => {
    const c = validateCharacter(input);
    if (ids.has(c.id)) {
      c.id = newId();
      c.identity.name = (c.identity.name || "Без имени") + " (импорт)";
      copies++;
    }
    ids.add(c.id);
    return c;
  });
  return { characters, copies };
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
