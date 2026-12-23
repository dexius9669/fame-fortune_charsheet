import {
  ammunitionType,
  inventoryName,
  recordReceivedStock,
  stockAdditionReason,
} from "../engine/equipment";
import { type ScreenProps } from "./shared";

/**
 * Диалоги выбора разновидности и приёмки боеприпасов убраны: расход и приёмка
 * боеприпасов ведутся числом в имуществе, здесь остаётся только запись
 * фактически полученного в конкретный запас.
 */
export function ReceiveStockButton({
  c,
  change,
  id,
}: Pick<ScreenProps, "c" | "change"> & { id: string }) {
  const item = c.items.find((x) => x.id === id)!;
  const reason = stockAdditionReason(c, id);
  const special =
    ammunitionType(item) &&
    (item.magic.enchanted || !!item.custom || !!item.material);
  return (
    <span className="stock-add-control">
      <button
        className="qty-button"
        aria-label={`Записать полученное: ${inventoryName(item)}`}
        disabled={!!reason}
        title={
          reason || `Записать фактически полученное: ${inventoryName(item)}`
        }
        onClick={() => {
          if (
            special &&
            !confirm(
              `Записать фактически полученный боеприпас «${item.name}» с теми же особыми свойствами?`,
            )
          )
            return;
          change((d) => recordReceivedStock(d, id));
        }}
      >
        +
      </button>
      {reason && c.mode !== "creation" && (
        <details className="stock-limit">
          <summary aria-label={`Причина ограничения: ${item.name}`}>?</summary>
          <p>{reason}</p>
        </details>
      )}
    </span>
  );
}
