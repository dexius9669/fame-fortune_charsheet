import { carrierLoads, mountCarrier } from "../../engine/equipment";
import { Modal, type ScreenProps } from "../shared";
import { burdenName } from "./presentation";
export function MountCarrierDialog({
  c,
  change,
  id: mount,
  close,
}: ScreenProps & { id: string; close: () => void }) {
  const mountAnimal = carrierLoads(c).find((x) => x.id === mount);
  const mountPreview = mountAnimal
    ? (() => {
        const d = structuredClone(c);
        mountCarrier(d, mount, true);
        return carrierLoads(d).find((x) => x.id === mount)!;
      })()
    : undefined;
  if (!mountPreview) return null;
  return (
    <Modal title="Посадка всадника" close={close}>
      <p>
        После посадки Нагрузка {mountPreview.name}: {mountPreview.load}/
        {mountPreview.capacity} ·{" "}
        {burdenName(mountPreview.rank, mountPreview.encumbranceName)}.
      </p>
      <p>
        Всадник: {mountPreview.riderLoad} = 10 плюс всё снаряжение, включая
        основное оружие. Вещи остаются при Персонаже.
      </p>
      <button
        className="primary"
        onClick={() => {
          change((d) => mountCarrier(d, mount, true));
          close();
        }}
      >
        Подтвердить посадку
      </button>
    </Modal>
  );
}
