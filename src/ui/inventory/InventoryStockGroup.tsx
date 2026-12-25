import { loadView, waterStock } from "../../engine/expedition";
import { numberText } from "../text";
import { waterskinText } from "../text";
import { ReceiveStockButton } from "../StockControls";
import { type Item } from "../../model/character";
import {
  ammunitionType,
  consumeSupply,
  inventoryName,
  isAccessible,
  isFeedStock,
  itemDefinition,
} from "../../engine/equipment";
import { type ScreenProps } from "../shared";
import type { ReactNode } from "react";
export function InventoryStockGroup({
  group,
  details,
  open,
  limit,
  onOpenChange,
  onShowMore,
  onTransfer,
  onWater,
  renderItem,
  ...props
}: ScreenProps & {
  group: Item[];
  details: ReturnType<typeof loadView>;
  open: boolean;
  limit: number;
  onOpenChange: (open: boolean) => void;
  onShowMore: () => void;
  onTransfer: (ids: string[], quantity: number) => void;
  onWater: (ids: string[]) => void;
  renderItem: (item: Item) => ReactNode;
}) {
  const { c, change } = props;
  const creation = c.mode === "creation";
  const quantityEditable = !creation;
  const first = group[0],
    quantity = group.reduce((n, x) => n + x.quantity, 0),
    ids = group.map((x) => x.id),
    groupDefinition = itemDefinition(first),
    groupAmmo = ammunitionType(first),
    groupConsumable =
      ["torches", "ration", "ration-tinned", "oil"].includes(
        groupDefinition.id,
      ) ||
      groupDefinition.category === "natural-material" ||
      isFeedStock(first);
  const water = groupDefinition.id === "waterskin",
    stock = water ? waterStock(c, ids) : null;
  return (
    <article
      className="inventory-row stock-group"
      key={first.id}
      data-stock={first.catalogId}
    >
      <div className="inventory-item-main">
        <strong>{inventoryName(first)}</strong>
        {stock && (
          <small>
            {waterskinText(stock.quantity)}: полных {stock.full}, частично
            наполненных {stock.partial}, пустых {stock.empty} · Запас воды:{" "}
            {numberText(stock.water)} дневной нормы человека
          </small>
        )}
      </div>
      <div className="item-qty">
        {quantity} <small>шт.</small>
      </div>
      <div className="item-load">
        {details.unknown ? (
          <small className="load-note" title="Нагрузка не определена">
            —
          </small>
        ) : details.shared ? (
          `В общей группе: ${details.groupLoad}`
        ) : (
          details.load
        )}
      </div>
      <div className="inventory-quick-actions">
        {water && !creation && (
          <button onClick={() => onWater(ids)}>Вода</button>
        )}
        {!creation && (
          <button
            onClick={() => {
              onTransfer(ids, quantity);
            }}
          >
            Переложить
          </button>
        )}
        {quantityEditable && (groupAmmo || groupConsumable) && (
          <>
            <button
              className="qty-button"
              disabled={!isAccessible(c, first.location) || first.quantity <= 0}
              aria-label={`Израсходовать: ${inventoryName(first)}`}
              onClick={() => change((d) => consumeSupply(d, first.id))}
            >
              −
            </button>
            <ReceiveStockButton c={c} change={change} id={first.id} />
          </>
        )}
      </div>
      <details
        className="inventory-expand"
        onToggle={(event) => onOpenChange(event.currentTarget.open)}
      >
        <summary>Части запаса и история · {group.length}</summary>
        {open && (
          <>
            {group.slice(0, limit).map(renderItem)}
            {group.length > limit && (
              <button onClick={onShowMore}>Показать ещё 100 предметов</button>
            )}
          </>
        )}
      </details>
    </article>
  );
}
