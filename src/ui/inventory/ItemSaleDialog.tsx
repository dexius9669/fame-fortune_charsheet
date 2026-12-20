import { useState } from "react";
import { sellItem } from "../../engine/equipment";
import { Modal, Num, type ScreenProps } from "../shared";

export function ItemSaleDialog({
  change,
  id: sale,
  close,
}: ScreenProps & { id: string; close: () => void }) {
  const [salePrice, setSalePrice] = useState(0);
  return (
    <Modal title="Продажа или передача имущества" close={close}>
      <Num
        label="Фактически получено бронзовых монет"
        value={salePrice}
        min={0}
        onChange={setSalePrice}
      />
      <p className="hint">
        Ноль означает передачу без оплаты. Передаётся выбранная запись; часть
        сначала отделите через перенос. Сумма зачисляется бронзовыми монетами
        без автоматического размена.
      </p>
      <button
        className="primary"
        onClick={() => {
          change((d) => sellItem(d, sale, salePrice));
          close();
        }}
      >
        Записать передачу
      </button>
    </Modal>
  );
}
