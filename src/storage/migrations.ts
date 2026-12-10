export const CURRENT_SCHEMA_VERSION = 1;
type Migration = (value: Record<string, unknown>) => Record<string, unknown>;
// Add an explicit n -> n+1 adapter when the persisted schema changes.
// AiF and the old DOM-field sheet do not have a safe numerical conversion.
const migrations: Record<number, Migration> = {};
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
  return result;
}
