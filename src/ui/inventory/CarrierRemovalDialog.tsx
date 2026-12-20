import { useState } from "react";
import { removeCarrier, returnPurchase } from "../../engine/equipment";
import { sellCarrier } from "../../engine/equipment/transactions";
import { Check, Modal, Num, Select, type ScreenProps } from "../shared";

export function CarrierRemovalDialog({
  c,
  change,
  id: removing,
  carriers,
  close,
}: ScreenProps & {
  id: string;
  carriers: { value: string; label: string }[];
  close: () => void;
}) {
  const [cargoTarget, setCargoTarget] = useState("stashed"),
    [lostCargo, setLostCargo] = useState(false),
    [salePrice, setSalePrice] = useState(0);
  return (
    <Modal title="Судьба груза носильщика" close={close}>
      <p>Вещи и монеты не удаляются вместе с носильщиком.</p>
      <Select
        label="Куда переместить груз"
        value={cargoTarget}
        options={carriers.filter((x) => x.value !== removing)}
        onChange={setCargoTarget}
      />
      <Check
        label="Отметить вещи утраченными"
        value={lostCargo}
        onChange={setLostCargo}
      />
      <Num
        label="Фактически получено бронзовых за животное или транспорт"
        value={salePrice}
        min={0}
        onChange={setSalePrice}
      />
      <p className="hint">
        Ноль означает передачу без оплаты. Сумма зачисляется бронзовыми монетами
        без автоматического размена. Груз и монеты переносятся к выбранному
        месту.
      </p>
      <button
        className="primary"
        onClick={() => {
          change((d) =>
            sellCarrier(d, removing, cargoTarget, lostCargo, salePrice),
          );
          close();
        }}
      >
        Переместить груз и удалить носильщика
      </button>
      {c.mode === "creation" && (
        <button
          onClick={() => {
            change((d) => {
              const purchase = d.items.find((x) =>
                x.carrierIds?.includes(removing),
              );
              if (!purchase)
                throw new Error("У носильщика нет начальной покупки.");
              const ids = [...(purchase.carrierIds ?? [])];
              for (const id of ids)
                removeCarrier(d, id, cargoTarget, lostCargo);
              returnPurchase(d, purchase.id);
            });
            close();
          }}
        >
          Переместить груз и отменить исходную покупку
        </button>
      )}
    </Modal>
  );
}
