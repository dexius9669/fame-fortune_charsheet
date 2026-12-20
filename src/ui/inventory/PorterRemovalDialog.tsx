import { useState } from "react";
import { carrierHasCargo, removeCarrier } from "../../engine/equipment";
import { Check, Modal, Select, type ScreenProps } from "../shared";

/**
 * XVIII-09: единственное действие «Удалить носильщика». Груз переносится
 * действующей командой, выручка не начисляется, отмена покупки недоступна.
 */
export function PorterRemovalDialog({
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
    [lostCargo, setLostCargo] = useState(false);
  if (!carrierHasCargo(c, removing))
    return (
      <Modal title="Удалить носильщика?" close={close}>
        <button
          className="primary"
          onClick={() => {
            change((d) => removeCarrier(d, removing, "stashed"));
            close();
          }}
        >
          Удалить носильщика
        </button>
      </Modal>
    );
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
      <button
        className="primary"
        onClick={() => {
          change((d) => removeCarrier(d, removing, cargoTarget, lostCargo));
          close();
        }}
      >
        Переместить груз и удалить носильщика
      </button>
    </Modal>
  );
}
