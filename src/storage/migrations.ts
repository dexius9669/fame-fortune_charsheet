import { normalizeHarness } from "../engine/harness";
import { magicProperties } from "../model/character";
import type { Character } from "../model/character";
import { makeItem } from "../engine/equipment";
import { normalizeMagicEffects } from "../engine/magic";
import { gearById } from "../data";

export const CURRENT_SCHEMA_VERSION = 3;
type Migration = (value: Record<string, unknown>) => Record<string, unknown>;
const LEGACY_POLEAXE = {
  id: "legacy-poleaxe",
  name: "Полэкс",
  category: "weapon",
  priceBronze: 1500,
  packSize: 1,
  load: 1,
  loadGroup: "",
  line: 1183,
  body: "Снижает Бросок Защиты цели дополнительно на 1",
  grade: 2,
  training: "poleaxe",
  ranges: null,
  twoHanded: true,
  ranged: false,
  piercing: false,
  rate: "1 за раунд",
};
function migrateLegacyPoleaxe(value: Record<string, unknown>) {
  if (!Array.isArray(value.items)) return;
  for (const raw of value.items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (item.catalogId !== "poleaxe" || item.custom) continue;
    const name =
      typeof item.name === "string" && item.name.trim()
        ? item.name
        : LEGACY_POLEAXE.name;
    item.custom = { ...LEGACY_POLEAXE, name };
    item.catalogId = "custom";
    item.notes = [
      typeof item.notes === "string" ? item.notes : "",
      "Полэкс исключён из каталога правил 3.3.22; предмет и история покупки сохранены как собственные.",
    ]
      .filter(Boolean)
      .join("\n");
  }
}
const renamedGearNames: Record<string, string> = {
  polearm: "Древковое оружие",
  greatsword: "Меч, двуручный",
  shortsword: "Меч, короткий",
  bastard: "Меч, полуторный / Бастард",
  "ration-tinned": "Консервированный паёк на 7 дней",
};
/** Renamed catalog entries update only untouched default names, never custom renames. */
function migrateRenamedItems(value: Record<string, unknown>) {
  if (!Array.isArray(value.items)) return;
  for (const raw of value.items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (item.custom) continue;
    const catalogId = String(item.catalogId);
    const oldName = Object.hasOwn(renamedGearNames, catalogId)
      ? renamedGearNames[catalogId]
      : undefined;
    const definition = Object.hasOwn(gearById, catalogId)
      ? gearById[catalogId]
      : undefined;
    if (!oldName || !definition) continue;
    if (
      typeof item.name === "string" &&
      (item.name.trim() === oldName ||
        (catalogId === "shortsword" &&
          item.name.trim() === "Меч, одноручный / Фальшион"))
    )
      item.name = definition.name;
  }
}
const migrations: Record<number, Migration> = {
  2: (value) => {
    // Storage history cannot prove current quantities or container contents.
    // Explicitly preserve loose stock at its known carrier; never auto-equip.
    if (Array.isArray(value.items))
      for (const raw of value.items) {
        const item = raw as Record<string, unknown>;
        if (
          ["arrows", "bolts", "stones", "javelins"].includes(
            String(item.catalogId),
          )
        )
          item.containerId ??= "";
        if (Number(item.paidBronze) > 0) item.purchaseId ??= String(item.id);
      }
    if (Array.isArray(value.companions))
      for (const raw of value.companions) {
        const carrier = raw as Record<string, unknown>;
        carrier.presence ??= "party";
        carrier.assignment ??= carrier.rider ? "mount" : "pack";
      }
    value.schemaVersion = 3;
    return value;
  },
  1: (value) => {
    const generation = value.generation as Record<string, unknown> | undefined;
    const inheritance = generation?.inheritance as
      | Record<string, unknown>
      | undefined;
    const oldStep = Number(value.step);
    const stages = [
      "traits",
      "origin",
      "education",
      "education",
      "equipment",
      "review",
    ];
    value.creationStage =
      oldStep === 5 && generation?.doubled && !inheritance?.checked
        ? "origin"
        : stages[oldStep];
    value.step = [
      "traits",
      "origin",
      "education",
      "equipment",
      "review",
    ].indexOf(String(value.creationStage));
    if (generation) {
      // Legacy flag, kept only so old records stay unchanged. Iteration 04 removed
      // the hidden age-confirmation requirement, so nothing reads this value.
      generation.ageChoiceMade = !!(generation.ageRoll || generation.manual);
      generation.educationApproved =
        Array.isArray(value.education) &&
        value.education.length > 0 &&
        value.education.every(
          (x) => (x as Record<string, unknown>).requirementsConfirmed,
        );
    }
    if (
      inheritance?.checked &&
      inheritance.received &&
      typeof inheritance.pending === "string" &&
      inheritance.pending.includes(
        "меч заклинаний, доступный только Заклинателю",
      ) &&
      Array.isArray(value.items)
    ) {
      const existing = value.items.find(
        (x) =>
          (x as { magic?: { gift?: string } }).magic?.gift === "Меч заклинаний",
      ) as { id?: unknown } | undefined;
      let swordId: string;
      if (existing) {
        swordId = String(existing.id);
      } else {
        const sword = makeItem("shortsword");
        // Missing historical properties were never rolled by the old engine.
        // Do not invent them during a deterministic migration.
        sword.id = String(value.id) + ":legacy-spell-sword";
        sword.name = "Меч заклинаний";
        sword.custom = {
          id: "legacy-spell-sword",
          name: sword.name,
          category: "weapon",
          priceBronze: null,
          packSize: 1,
          load: 1,
          loadGroup: "",
          line: 6619,
          body: "Профиль и прежние неопределённые свойства клинка требуют уточнения. Владеть может любой Персонаж.",
          training: "sword",
          grade: 1,
        };
        sword.catalogId = "custom";
        sword.magic = {
          ...magicProperties(),
          enchanted: true,
          gift: "Меч заклинаний",
          poolKind: "half",
          profilePending: true,
        };
        sword.notes =
          "Восстановлен прежний результат наследства без новых бросков. Исходная версия не определила профиль клинка, Б, металл, интеллект и запреты; уточните эти свойства с Рефери. Право владения от образования не зависит.";
        value.items.push(sword);
        swordId = sword.id;
      }
      const linked = Array.isArray(inheritance.itemIds)
        ? inheritance.itemIds.filter((x): x is string => typeof x === "string")
        : [];
      if (!linked.includes(swordId)) linked.push(swordId);
      inheritance.itemIds = [...new Set(linked)];
      inheritance.pending = "";
      inheritance.resolution = [
        inheritance.resolution,
        "Исправлено прежнее ограничение владения мечом заклинаний; результат сохранён без повторных бросков.",
      ]
        .filter(Boolean)
        .join("\n");
    }
    value.schemaVersion = 2;
    return value;
  },
};
export function migrateCharacter(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("В файле отсутствует объект персонажа.");
  let result = value as Record<string, unknown>;
  const version = result.schemaVersion;
  if (!Number.isInteger(version) || Number(version) > CURRENT_SCHEMA_VERSION)
    throw new Error("Версия схемы персонажа не поддерживается.");
  while (Number(result.schemaVersion) < CURRENT_SCHEMA_VERSION) {
    const adapter = migrations[Number(result.schemaVersion)];
    if (!adapter)
      throw new Error(
        "Для этой старой версии нет безопасной миграции. Перенесите персонажа вручную.",
      );
    const next = adapter(structuredClone(result));
    if (Number(next.schemaVersion) !== Number(result.schemaVersion) + 1)
      throw new Error("Ошибка миграции формата.");
    result = next;
  }
  migrateLegacyPoleaxe(result);
  migrateRenamedItems(result);
  normalizeMagicEffects(result as unknown as Character);
  normalizeHarness(result as unknown as Character);
  return result;
}
