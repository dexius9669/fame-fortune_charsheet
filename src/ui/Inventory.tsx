import { InventoryWallet } from "./inventory/InventoryWallet";
import { InventoryCarriers } from "./inventory/InventoryCarriers";
import { InventoryPorters } from "./inventory/InventoryPorters";
import { InventoryStockGroup } from "./inventory/InventoryStockGroup";
import { LogisticsSummary } from "./inventory/LogisticsSummary";
import {
  inventoryLocations,
  inventorySections as groups,
  inventoryGroupFor as groupFor,
} from "./inventory/presentation";
import { InventoryItemRow } from "./inventory/InventoryItemRow";
import { TransferItemDialog } from "./inventory/TransferItemDialog";
import { CustomItemDialog } from "./inventory/CustomItemDialog";
import { ItemSaleDialog } from "./inventory/ItemSaleDialog";
import { editInventoryItem } from "../engine/equipment";

export { LoadSummary } from "./LoadSummary";
import { BulkTransfer, WaterControl } from "./ExpeditionControls";
import { loadView } from "../engine/expedition";

import { useState } from "react";
import { Shop } from "./Shop";
import { NaturalMaterialsCatalog } from "./inventory/NaturalMaterials";

import { type Item } from "../model/character";

import {
  ammunitionType,
  inventoryLoad,
  inventoryGroups,
  isCarrierItem,
} from "../engine/equipment";
import { Section, type ScreenProps } from "./shared";

export { LogisticsSummary } from "./inventory/LogisticsSummary";
export function Inventory(props: ScreenProps) {
  const { c, change } = props;
  const [batch, setBatch] = useState(false),
    [waterIds, setWaterIds] = useState<string[]>([]);
  const [openStock, setOpenStock] = useState<string[]>([]);
  const [stockLimits, setStockLimits] = useState<Record<string, number>>({});
  const [expanded, setExpanded] = useState(""),
    [custom, setCustom] = useState(false),
    [sale, setSale] = useState("");
  const [moving, setMoving] = useState<{
    ids: string[];
    quantity: number;
  } | null>(null);
  const rows = c.items.filter(
    (x) =>
      !isCarrierItem(x) &&
      ((x.status === "owned" && x.quantity > 0) ||
        (x.status === "used" && x.quantity === 0 && !!ammunitionType(x))),
  );
  const carriers = inventoryLocations(c);
  const edit = (id: string, fn: (x: Item) => void) =>
    change((d) => editInventoryItem(d, id, fn));
  const startMove = (item: Item) =>
    setMoving({ ids: [item.id], quantity: item.quantity });

  // One normative load projection per carrier and render, shared by item/group rows.
  const loadProjections = new Map<string, ReturnType<typeof inventoryLoad>>();
  const viewLoad = (ids: string[]) => {
    const location = c.items.find((x) => x.id === ids[0])?.location ?? "self";
    if (!loadProjections.has(location))
      loadProjections.set(location, inventoryLoad(c, location));
    return loadView(c, ids, location, loadProjections.get(location));
  };
  const renderItem = (item: Item) => (
    <InventoryItemRow
      {...props}
      key={item.id}
      item={item}
      carriers={carriers}
      details={viewLoad([item.id])}
      expanded={expanded === item.id}
      onToggle={() => setExpanded(expanded === item.id ? "" : item.id)}
      onTransfer={startMove}
      onSale={setSale}
      onWater={setWaterIds}
      renderStock={renderStock}
    />
  );
  const renderStock = (items: Item[]) =>
    inventoryGroups(items).map((group) => {
      if (group.length === 1) return renderItem(group[0]);
      const first = group[0],
        ids = group.map((item) => item.id);
      return (
        <InventoryStockGroup
          {...props}
          key={first.id}
          group={group}
          details={viewLoad(ids)}
          open={openStock.includes(first.id)}
          limit={stockLimits[first.id] ?? 100}
          onOpenChange={(open) =>
            setOpenStock((current) =>
              open
                ? [...new Set([...current, first.id])]
                : current.filter((id) => id !== first.id),
            )
          }
          onShowMore={() =>
            setStockLimits((current) => ({
              ...current,
              [first.id]: (current[first.id] ?? 100) + 100,
            }))
          }
          onTransfer={(ids, quantity) => setMoving({ ids, quantity })}
          onWater={setWaterIds}
          renderItem={renderItem}
        />
      );
    });

  return (
    <>
      <Shop {...props} />
      <LogisticsSummary c={c} />
      <InventoryWallet {...props} carriers={carriers} />
      <NaturalMaterialsCatalog {...props} />
      <Section
        title="Имущество"
        aside={
          <div className="toolbar">
            <button onClick={() => setBatch(true)}>Выбрать несколько</button>
            <button onClick={() => setCustom(true)}>Свой предмет</button>
          </div>
        }
      >
        {!rows.length && (
          <p className="empty">
            Вещей пока нет. Приобретите их в магазине или внесите собственный
            предмет.
          </p>
        )}
        {groups.map((g) => {
          const items = rows.filter(
            (x) => !x.containerId && groupFor(x) === g.id,
          );
          return items.length ? (
            <section className="inventory-group" key={g.id}>
              <h3>{g.name}</h3>
              <div className="inventory-head" aria-hidden="true">
                <span>Предмет</span>
                <span>Кол-во</span>
                <span>Нагрузка</span>
                <span />
              </div>
              {renderStock(items)}
            </section>
          ) : null;
        })}
        <details>
          <summary>Израсходованное, потерянное и переданное</summary>
          {c.items
            .filter((x) => x.status !== "owned" && !isCarrierItem(x))
            .map((x) => (
              <p key={x.id}>
                {x.name}: {x.status} · осталось {x.quantity}{" "}
                <button
                  onClick={() =>
                    edit(x.id, (v) => {
                      v.status = "owned";
                      if (v.quantity === 0) v.quantity = 1;
                      v.containerId = "";
                    })
                  }
                >
                  Вернуть в имущество
                </button>
              </p>
            ))}
        </details>
      </Section>
      <InventoryPorters
        {...props}
        carriers={carriers}
        rows={rows}
        renderStock={renderStock}
      />
      <InventoryCarriers
        {...props}
        carriers={carriers}
        rows={rows}
        renderStock={renderStock}
      />
      {rows.some((x) => x.location === "stashed") && (
        <Section title="Хранилище">
          {renderStock(
            rows.filter((x) => x.location === "stashed" && !x.containerId),
          )}
        </Section>
      )}
      {batch && <BulkTransfer {...props} close={() => setBatch(false)} />}
      {waterIds.length > 0 && (
        <WaterControl {...props} ids={waterIds} close={() => setWaterIds([])} />
      )}

      {moving && (
        <TransferItemDialog
          {...props}
          key={moving.ids[0]}
          ids={moving.ids}
          initialQuantity={moving.quantity}
          carriers={carriers}
          close={() => setMoving(null)}
        />
      )}

      <CustomItemDialog
        {...props}
        open={custom}
        close={() => setCustom(false)}
      />
      {sale && (
        <ItemSaleDialog
          {...props}
          key={sale}
          id={sale}
          close={() => setSale("")}
        />
      )}
    </>
  );
}
export { MagicItemEditor } from "./inventory/MagicItemEditor";
