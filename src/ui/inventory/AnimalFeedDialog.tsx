import { useState } from "react";
import { makeItem } from "../../engine/equipment";
import { Modal, Num, type ScreenProps } from "../shared";

export function AnimalFeedDialog({
  change,
  id: feed,
  close,
}: ScreenProps & { id: string; close: () => void }) {
  const [feedQuantity, setFeedQuantity] = useState(1);
  return (
    <Modal title="Полученный корм" close={close}>
      <p>
        Одна единица — один предмет Нагрузки корма для выбранного животного.
        Цена и способ получения согласуются с Рефери.
      </p>
      <Num
        label="Корм, предметов Нагрузки"
        value={feedQuantity}
        min={1}
        onChange={setFeedQuantity}
      />
      <button
        onClick={() => {
          change((d) => {
            if (!Number.isSafeInteger(feedQuantity) || feedQuantity <= 0)
              throw new Error("Укажите целое положительное количество.");
            const item = makeItem("ration");
            item.catalogId = "custom";
            item.custom = {
              id: "animal-feed",
              name: "Корм",
              category: "provisions",
              priceBronze: null,
              packSize: 1,
              load: 1,
              loadGroup: "feed:" + feed,
              line: 1562,
              body: "Корм животного; количество отражает предметы Нагрузки.",
            };
            item.name = `Корм для ${d.companions.find((x) => x.id === feed)!.name}`;
            item.feedFor = feed;
            item.quantity = feedQuantity;
            item.location = feed;
            d.items.push(item);
          });
          close();
        }}
      >
        Записать полученный корм
      </button>
    </Modal>
  );
}
