import { characterSchema, type Character } from "../model/character";
import { courseById, gearById, naturalMaterialById, spellById } from "../data";
import {
  strengthTrainingCostFor,
  strengthTrainingStart,
} from "../engine/core";
import { normalizeThrowingCourses } from "../engine/education";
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

const forbidden = new Set(["__proto__", "constructor", "prototype"]);
export function safeKeys(value: unknown, depth = 0) {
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
  // В старых сохранениях единственный носитель определяется по location.
  for (const item of c.items) delete item.sharedWith;
  c.vitals.foodFactor = c.vitals.foodRate === "half" ? 2 : 1;
  c.vitals.waterFactor = c.vitals.waterRate === "half" ? 2 : 1;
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
  normalizeThrowingCourses(c);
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
    if (!carrierIds.has(item.location))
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
        container.location !== item.location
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
  return c;
}
