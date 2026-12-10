import { useState } from "react";
import {
  ammunitionType,
  inventoryName,
  recordReceivedStock,
  recoverAmmunition,
  stockAdditionReason,
} from "../engine/equipment";
import { Modal, Num, Select, type ScreenProps } from "./shared";
import { gearById } from "../data";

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

/** An aggregate weapon counter must explicitly select which stock was received. */
export function AmmunitionReceipt({
  c,
  change,
  kind,
  close,
}: ScreenProps & { kind: string; close: () => void }) {
  const [target, setTarget] = useState(""),
    [quantity, setQuantity] = useState(1);
  const rows = c.items.filter(
    (x) => ammunitionType(x) === kind && ["owned", "used"].includes(x.status),
  );
  const chosen = c.items.find((x) => x.id === target);
  const reason = target ? stockAdditionReason(c, target, quantity) : "";
  return (
    <Modal title="Записать полученные боеприпасы" close={close}>
      <Select
        label="Какой запас получен"
        value={target}
        onChange={setTarget}
        options={[
          {
            value: "",
            label: `${gearById[kind].name} · новый обычный запас при себе`,
          },
          ...rows.map((x) => ({
            value: x.id,
            label: `${x.name} · ${x.location === "self" ? "при себе" : x.location === "stashed" ? "хранилище" : c.companions.find((v) => v.id === x.location)?.name}${x.containerId ? " · " + c.items.find((v) => v.id === x.containerId)?.name : ""}${x.magic.enchanted ? " · зачарован" : ""}`,
          })),
        ]}
      />
      <Num
        label="Фактически получено единиц"
        value={quantity}
        min={1}
        max={10000}
        onChange={setQuantity}
      />
      <p>
        {chosen
          ? `Сохраняются свойства и место запаса «${chosen.name}».`
          : "Обычные боеприпасы будут записаны отдельным запасом при себе. Колчан заполняется отдельно из имеющихся боеприпасов."}
      </p>
      <p className="hint">
        Это запись фактически полученного. Покупка оплачивается отдельно в
        магазине.
      </p>
      {reason && <p className="warning">{reason}</p>}
      <button
        className="primary"
        disabled={
          !!reason ||
          !Number.isSafeInteger(quantity) ||
          quantity < 1 ||
          quantity > 10000
        }
        onClick={() => {
          change((d) =>
            target
              ? recordReceivedStock(d, target, quantity)
              : recoverAmmunition(d, kind, quantity),
          );
          close();
        }}
      >
        Записать полученное
      </button>
    </Modal>
  );
}
