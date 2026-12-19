import { preparationState } from "../model/preparation";
import { z } from "zod";
import { characterSchema, type Character } from "../model/character";
import { courseById, gearById, naturalMaterialById, spellById } from "../data";
import { reconcilePreparation } from "../engine/magic";
import { ticks } from "../engine/magic/clock";
import {
  strengthTrainingCostFor,
  strengthTrainingStart,
} from "../engine/core";
import { migrateCharacter } from "./migrations";
import {
  ammunitionType,
  containerType,
  containerCapacity,
  containerCount,
  isFeedStock,
  owned,
} from "../engine/equipment";
import {
  naturalMaterialCatalogId,
  naturalMaterialCatalogPrefix,
  naturalMaterialPassives,
  rosaModes,
} from "../engine/natural-materials";

export const STORAGE_KEY = "psiu:fame-fortune:characters:v1";
export const BACKUP_KEY = STORAGE_KEY + ":backup";
export const DAMAGED_KEY = STORAGE_KEY + ":damaged";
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
export function validateCharacter(
  input: unknown,
  warnings?: string[],
): Character {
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
  const training = c.generation.strengthTraining;
  if (training && training.levels > 0) {
    if (c.generation.doubled)
      throw new Error(
        "Начальная тренировка Силы недоступна при удвоенном возрасте.",
      );
    if (c.mode === "creation") {
      const days = strengthTrainingCostFor(
        strengthTrainingStart(c),
        training.levels,
      );
      if (days === null)
        throw new Error(
          "Начальная тренировка Силы ограничена значениями 2–12.",
        );
      training.days = days;
      delete training.startStrength;
    } else if (training.startStrength === undefined) {
      // Legacy campaign records kept their fixed spending even without a start value.
      if (training.days <= 0)
        throw new Error(
          "Не указана зафиксированная стоимость начальной тренировки Силы.",
        );
    } else {
      const days = strengthTrainingCostFor(
        training.startStrength,
        training.levels,
      );
      if (days === null)
        throw new Error(
          "Начальная тренировка Силы ограничена значениями 2–12.",
        );
      if (training.days !== days)
        throw new Error(
          "Стоимость начальной тренировки Силы не совпадает с зафиксированными данными.",
        );
    }
  } else if (training) {
    training.days = 0;
    delete training.startStrength;
  }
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
  for (const item of c.items) {
    const materialCatalog = item.catalogId.startsWith(
      naturalMaterialCatalogPrefix,
    )
      ? item.catalogId.slice(naturalMaterialCatalogPrefix.length)
      : "";
    if (
      item.naturalMaterialId &&
      !Object.hasOwn(naturalMaterialById, item.naturalMaterialId)
    )
      throw new Error(
        "Неизвестный природный материал: " + item.naturalMaterialId,
      );
    if (materialCatalog && !Object.hasOwn(naturalMaterialById, materialCatalog))
      throw new Error("Неизвестный природный материал: " + materialCatalog);
    if (
      item.naturalMaterialId &&
      item.catalogId !== naturalMaterialCatalogId(item.naturalMaterialId)
    )
      throw new Error("Противоречивое определение природного материала.");
    const materialId = item.naturalMaterialId || materialCatalog;
    if (!materialId) {
      if (
        item.naturalAwakened === true ||
        item.naturalActive === true ||
        (item.naturalMode ?? "") !== ""
      )
        throw new Error("Природные свойства указаны у обычного предмета.");
    } else {
      if (item.custom)
        throw new Error("Собственный предмет не может быть природным материалом.");
      if (!item.naturalMaterialId) item.naturalMaterialId = materialId;
      const material = naturalMaterialById[materialId];
      if (
        (item.naturalMode ?? "") !== "" &&
        !rosaModes.some((x) => x.value === item.naturalMode)
      )
        throw new Error("Недопустимый режим природного материала.");
      if ((item.naturalMode ?? "") !== "" && material.id !== "лунная-роза")
        throw new Error("Режим предусмотрен только для Лунной розы.");
      if (!material.awakeningRequired && item.naturalAwakened === true)
        item.naturalAwakened = false;
      if (item.naturalActive === true) {
        if (material.id === "лунная-роза")
          throw new Error(
            "Для Лунной розы свойство задаётся режимом плода, а не флагом активности.",
          );
        if (
          material.awakeningRequired &&
          item.naturalAwakened !== true &&
          material.id !== "шкура-беитира"
        )
          throw new Error("Пассивное свойство недоступно до пробуждения.");
        if (!naturalMaterialPassives[material.id])
          throw new Error("У этого материала нет пассивного свойства.");
      }
    }
    if (
      !item.custom &&
      !Object.hasOwn(gearById, item.catalogId) &&
      !(materialCatalog && Object.hasOwn(naturalMaterialById, materialCatalog))
    )
      throw new Error(
        "Неизвестный предмет без собственного определения: " + item.name,
      );
  }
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
  for (const item of c.items) {
    if (!item.feedFor) continue;
    if (!isFeedStock(item))
      throw new Error("Корм назначен не предмету фуража: " + item.name);
    if (
      !c.companions.some(
        (x) => x.id === item.feedFor && x.kind === "animal",
      )
    ) {
      delete item.feedFor;
      warnings?.push(
        `Потеряна связь корма «${item.name}» с отсутствующим животным; назначение снято, запас сохранён.`,
      );
    }
  }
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
  for (const list of [
    c.records,
    c.rulings,
    c.vitals.conditions,
    c.magic.effects,
  ])
    if (new Set(list.map((x) => x.id)).size !== list.length)
      throw new Error("Внутри персонажа повторяются идентификаторы записей.");
  const liveControlAnimations = new Set<string>();
  for (const effect of c.magic.effects) {
    const spellName = spellById[effect.formulaId]?.name;
    const live =
      effect.active ||
      ["active", "pending", "due", "suspended"].includes(effect.status ?? "");
    if (spellName === "Управление мёртвыми") {
      if (effect.undeadTargets) {
        if (
          new Set(effect.undeadTargets.map((x) => x.id)).size !==
          effect.undeadTargets.length
        )
          throw new Error("Повторяются идентификаторы целей контроля мёртвых.");
        for (const target of effect.undeadTargets)
          if (target.animationEffectId !== undefined) {
            const animation = c.magic.effects.find(
              (x) => x.id === target.animationEffectId,
            );
            if (
              !animation ||
              animation.id === effect.id ||
              spellById[animation.formulaId]?.name !== "Оживление мёртвых"
            )
              throw new Error(
                "Некорректная связь «Управления мёртвыми» с «Оживлением мёртвых».",
              );
            const animationLive =
              animation.active || animation.status === "active";
            if (live && !animationLive)
              throw new Error(
                "Живой контроль мёртвых ссылается на завершённое или неразрешённое «Оживление мёртвых».",
              );
            if (live && liveControlAnimations.has(target.animationEffectId))
              throw new Error(
                "Запись «Оживления мёртвых» подчинена несколькими контролями.",
              );
            if (live) liveControlAnimations.add(target.animationEffectId);
          }
        if (!effect.undeadTargets.length && live)
          throw new Error(
            "У «Управления мёртвыми» не указаны подчинённые мертвецы.",
          );
        if (effect.undeadTargets.length) {
          if (live && !effect.maintenance)
            throw new Error(
              "У «Управления мёртвыми» отсутствует поддержание.",
            );
          if (live) {
            effect.targetCount = effect.undeadTargets.length;
            if (effect.maintenance)
              effect.maintenance.cost = effect.undeadTargets.length;
            effect.nextDueHour = Math.min(
              ...effect.undeadTargets.map((x) => x.nextDueHour),
            );
            if (effect.maintenance && effect.status === "pending")
              effect.maintenance.pending = false;
            if (
              effect.maintenance &&
              effect.status !== "pending" &&
              (effect.status === "due" || effect.maintenance.pending) &&
              ticks(effect.nextDueHour) > ticks(c.magic.timeHours)
            ) {
              effect.status = "active";
              effect.active = true;
              effect.maintenance.pending = false;
            }
          }
        } else {
          delete effect.targetCount;
          if (effect.maintenance) effect.maintenance.cost = 0;
        }
      } else if (live && !effect.reviewRequired?.length) {
        effect.reviewRequired = [
          "Уточните, какие записи «Оживления мёртвых» подчинены, и срок следующей оплаты.",
        ];
      }
      if (
        effect.maintenance &&
        effect.maintenance.intervalHours !== 24
      )
        throw new Error(
          "Для «Управления мёртвыми» поддержание оплачивается каждые 24 часа.",
        );
      if (
        effect.animationEffectId &&
        !c.magic.effects.some(
          (x) =>
            x.id === effect.animationEffectId &&
            x.id !== effect.id &&
            spellById[x.formulaId]?.name === "Оживление мёртвых",
        )
      )
        delete effect.animationEffectId;
    } else {
      if (effect.undeadTargets)
        throw new Error(
          "Подчинённые мертвецы указаны у воздействия «Управления мёртвыми».",
        );
      if (effect.animationEffectId && !live) delete effect.animationEffectId;
    }
  }
  if (c.companions.some((x) => ["self", "stashed"].includes(x.id)))
    throw new Error("Недопустимый идентификатор носильщика.");
  const prep = c.magic.preparation;
  if (prep?.animationIds) {
    if (new Set(prep.animationIds).size !== prep.animationIds.length)
      throw new Error("Запись «Оживления мёртвых» выбрана повторно.");
    for (const id of prep.animationIds) {
      const animation = c.magic.effects.find((x) => x.id === id);
      if (
        !animation ||
        spellById[animation.formulaId]?.name !== "Оживление мёртвых"
      )
        throw new Error("Выбранное «Оживление мёртвых» не найдено.");
    }
    prep.targetCount = prep.animationIds.length || prep.targetCount;
  }
  if (prep && preparationState(prep) === "preparing") {
    if (prep.formulaId && !Object.hasOwn(spellById, prep.formulaId))
      throw new Error("Неизвестная формула подготовки.");
    if (prep.itemId && !c.items.some((x) => x.id === prep.itemId))
      throw new Error("Отсутствует предмет текущей подготовки.");
    if (
      prep.restoreEffectId &&
      !c.magic.effects.some((x) => x.id === prep.restoreEffectId)
    )
      throw new Error("Отсутствует восстанавливаемая магическая связь.");
  }
  reconcilePreparation(c);
  return c;
}
export function emptyRepository(): Repository {
  return { version: 1, revision: 0, activeId: "", characters: [] };
}
export function loadRepository(storage?: Pick<Storage, "getItem">): {
  repository: Repository;
  error: string;
  raw: string;
  warnings: string[];
} {
  let raw = "";
  try {
    raw = (storage ?? localStorage).getItem(STORAGE_KEY) ?? "";
    if (!raw)
      return { repository: emptyRepository(), error: "", raw: "", warnings: [] };
    const value = JSON.parse(raw);
    safeKeys(value);
    const parsed = repositorySchema.parse(value);
    const warnings: string[] = [];
    const repository: Repository = {
      ...parsed,
      characters: parsed.characters.map((x) => validateCharacter(x, warnings)),
    };
    if (
      new Set(repository.characters.map((x) => x.id)).size !==
      repository.characters.length
    )
      throw new Error("Повторяются идентификаторы персонажей.");
    if (
      repository.characters.length
        ? !repository.characters.some((c) => c.id === repository.activeId)
        : repository.activeId !== ""
    )
      throw new Error("Активный персонаж отсутствует в сохранении.");
    return { repository, error: "", raw, warnings };
  } catch (e) {
    return {
      repository: emptyRepository(),
      error:
        "Не удалось прочитать локальное сохранение. " +
        (e instanceof Error ? e.message : String(e)),
      raw,
      warnings: [],
    };
  }
}
export class StorageConflict extends Error {}
export interface SaveOptions {
  expectedRaw?: string;
  recoveryPoint?: Repository;
  replaceDamaged?: boolean;
}
export function saveRepository(
  repository: Repository,
  expectedRevision: number,
  storage?: Pick<Storage, "getItem" | "setItem">,
  options: SaveOptions = {},
): Repository {
  try {
    const target = storage ?? localStorage;
    const previous = target.getItem(STORAGE_KEY) ?? "";
    if (options.expectedRaw !== undefined && previous !== options.expectedRaw)
      throw new StorageConflict(
        "Сохранение изменено в другой вкладке. Ваши изменения остаются здесь. Скачайте их JSON или загрузите актуальное сохранение.",
      );
    let nextRevision = expectedRevision + 1;
    if (previous) {
      let remote: { revision: number } | undefined;
      try {
        remote = repositorySchema.parse(JSON.parse(previous));
      } catch {
        if (!options.replaceDamaged)
          throw new Error(
            "Сохранённые данные повреждены. Экспортируйте текущую работу; исходная запись сохранена для восстановления.",
          );
      }
      if (remote && options.replaceDamaged && options.expectedRaw !== undefined)
        nextRevision = Math.max(expectedRevision, remote.revision) + 1;
      else if (remote && remote.revision !== expectedRevision)
        throw new StorageConflict(
          "Сохранение изменено в другой вкладке. Ваши изменения остаются здесь. Скачайте их JSON или загрузите актуальное сохранение.",
        );
    } else if (expectedRevision !== 0)
      throw new StorageConflict(
        "Локальная запись удалена другой вкладкой. Скачайте текущую работу перед загрузкой актуального сохранения.",
      );
    const next = { ...repository, revision: nextRevision };
    const serialized = JSON.stringify(next);
    // One protected recovery point survives ordinary subsequent edits and reloads.
    if (options.replaceDamaged && previous)
      target.setItem(DAMAGED_KEY, previous);
    const previousBackup = target.getItem(BACKUP_KEY);
    let backupChanged = false;
    if (options.recoveryPoint) {
      target.setItem(
        BACKUP_KEY,
        JSON.stringify({ ...options.recoveryPoint, recoveryPoint: true }),
      );
      backupChanged = true;
    } else if (previous && !options.replaceDamaged) {
      const backup = previousBackup;
      let protectedPoint = false;
      try {
        protectedPoint = !!backup && JSON.parse(backup).recoveryPoint === true;
      } catch {
        /* replace invalid backup, never the main record */
      }
      if (!protectedPoint) {
        target.setItem(BACKUP_KEY, previous);
        backupChanged = true;
      }
    }
    try {
      target.setItem(STORAGE_KEY, serialized);
    } catch (error) {
      // A failed main write must not needlessly evict the earlier recovery point.
      if (backupChanged) {
        try {
          target.setItem(BACKUP_KEY, previousBackup ?? "");
        } catch {
          /* The main record and the pre-change recovery point still remain intact. */
        }
      }
      throw error;
    }
    return next;
  } catch (e) {
    if (e instanceof StorageConflict) throw e;
    if (e instanceof Error && e.message.startsWith("Сохранённые данные"))
      throw e;
    throw new Error(
      "Не удалось сохранить данные: хранилище недоступно или заполнено. Изменения остаются в этой вкладке; повторите сохранение или скачайте JSON.",
    );
  }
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
export function importJson(text: string) {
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
  const warnings: string[] = [];
  const validated = items.map((x) => validateCharacter(x, warnings));
  if (new Set(validated.map((c) => c.id)).size !== validated.length)
    throw new Error(
      "В файле повторяются идентификаторы персонажей. Импорт отменён целиком.",
    );
  const activeId =
    data.format === "psiu-backup" ? data.activeId : (validated[0]?.id ?? "");
  if (
    typeof activeId !== "string" ||
    (validated.length
      ? !validated.some((c) => c.id === activeId)
      : activeId !== "")
  )
    throw new Error("Активный персонаж отсутствует в резервной копии.");
  return {
    characters: validated,
    activeId,
    warnings,
    format:
      data.format === "psiu-backup"
        ? ("backup" as const)
        : ("character" as const),
  };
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
