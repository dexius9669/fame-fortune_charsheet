import { useState } from "react";
import {
  ammunitionType,
  carrierLoads,
  containerCapacity,
  containerCount,
  containerType,
  inventoryLoad,
  movement,
  owned,
  personCarrier,
  transferStock,
} from "../../engine/equipment";
import { Modal, Num, type ScreenProps } from "../shared";
import { porterLoadText } from "./presentation";

export function TransferItemDialog({
  c,
  change,
  ids: movingIds,
  initialQuantity,
  carriers,
  close,
}: ScreenProps & {
  ids: string[];
  initialQuantity: number;
  carriers: { value: string; label: string }[];
  close: () => void;
}) {
  const [amount, setAmount] = useState(initialQuantity);
  const movingItem = c.items.find((x) => x.id === movingIds[0]);
  const movingQuantity = c.items
    .filter((x) => movingIds.includes(x.id))
    .reduce((n, x) => n + x.quantity, 0);
  if (!movingItem) return null;
  return (
    <Modal title={`Переложить: ${movingItem.name}`} close={close}>
      {movingQuantity > 1 && (
        <>
          <Num
            label="Сколько переложить"
            value={amount}
            min={1}
            max={movingQuantity}
            onChange={setAmount}
          />
          <button onClick={() => setAmount(movingQuantity)}>
            Переложить всё · {movingQuantity}
          </button>
        </>
      )}
      <div className="transfer-destinations">
        {[
          ...carriers.map((x) => ({ ...x, containerId: "" })),
          ...owned(c)
            .filter(
              (x) =>
                containerType(x) === ammunitionType(movingItem) &&
                containerType(x),
            )
            .map((x) => ({
              value: x.location,
              label: `${x.name} · ${containerCount(c, x.id)}/${containerCapacity(x)} · ${carriers.find((y) => y.value === x.location)?.label}`,
              containerId: x.id,
            })),
        ]
          .filter(
            (x) =>
              x.value !== movingItem.location ||
              x.containerId !== (movingItem.containerId ?? ""),
          )
          .map((target, i) => {
            let preview = "",
              error = "";
            try {
              const copy = structuredClone(c);
              transferStock(
                copy,
                movingIds,
                amount,
                target.value,
                target.containerId,
              );
              preview = [...new Set([movingItem.location, target.value])]
                .map((id) => {
                  const label = carriers.find((x) => x.value === id)?.label;
                  // Степень и подпись приходят из движка: один писатель состояния.
                  if (id === "self") {
                    const personal = movement(copy);
                    return `${label}: ${personal.load}/${personal.capacity} · ${personal.name}`;
                  }
                  const carrier = carrierLoads(copy).find((x) => x.id === id);
                  return carrier
                    ? `${label}: ${
                        personCarrier(carrier.kind)
                          ? porterLoadText(carrier)
                          : `${carrier.load}/${carrier.capacity} · ${carrier.encumbranceName}`
                      }`
                    : `Хранилище: ${inventoryLoad(copy, id).load}`;
                })
                .join("; ");
            } catch (e) {
              error = e instanceof Error ? e.message : String(e);
            }
            return (
              <button
                key={i}
                disabled={!!error}
                onClick={() => {
                  change((d) =>
                    transferStock(
                      d,
                      movingIds,
                      amount,
                      target.value,
                      target.containerId,
                    ),
                  );
                  close();
                }}
              >
                <b>{target.label}</b>
                <small>{error || preview}</small>
              </button>
            );
          })}
      </div>
      <p className="micro">
        Перенос меняет учёт. Игровое время и доступность груза в этих
        обстоятельствах определяет Рефери.
      </p>
    </Modal>
  );
}
