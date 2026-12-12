import { preparationStatus } from "../model/preparation";

export function preparationStatusText(
  prep: Parameters<typeof preparationStatus>[0],
): string {
  const status = preparationStatus(prep);
  if (!status) return "";
  switch (status.state) {
    case "preparing":
      return "подготовка";
    case "completed":
      return "Завершено";
    case "cancelled":
      return status.reason === "legacy-cancellation"
        ? (status.reasonText ?? prep?.status ?? "Отменено")
        : status.reason === "legacy-review"
          ? "Отменено по решению Рефери"
          : "Отменено добровольно";
    case "requires-review":
      return status.reason === "missing-property"
        ? "Свойство требует решения Рефери"
        : `Требуется уточнить статус подготовки: ${prep?.status ?? "не указан"}`;
    case "interrupted":
      switch (status.reason) {
        case "hit":
          return "Прервано попаданием";
        case "blocked-condition":
          return "Прервано: состояние препятствует подготовке магии";
        case "broken-link":
          return "Прервано: связь разрушена";
        case "lost-contact":
          return "Прервано: утрачен контакт с предметом";
        case "legacy-review":
          return "Прервано по решению Рефери";
        default:
          return status.reasonText ?? prep?.status ?? "Прервано";
      }
  }
}
