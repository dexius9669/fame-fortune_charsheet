import { useState } from "react";
import {
  assignFeed,
  isFeedStock,
  makeItem,
  owned,
} from "../../engine/equipment";
import { Modal, Num, Select, type ScreenProps } from "../shared";

function locationLabel(c: ScreenProps["c"], location: string) {
  if (location === "self") return "при себе";
  if (location === "stashed") return "в хранилище";
  return c.companions.find((x) => x.id === location)?.name ?? location;
}

export function AnimalFeedDialog({
  c,
  change,
  id: feed,
  close,
}: ScreenProps & { id: string; close: () => void }) {
  const [feedQuantity, setFeedQuantity] = useState(1);
  const [sourceId, setSourceId] = useState("");
  const [amount, setAmount] = useState(1);
  const animal = c.companions.find((x) => x.id === feed);
  const stock = owned(c).filter(
    (x) => isFeedStock(x) && x.status === "owned" && x.quantity > 0,
  );
  const chosen = stock.find((x) => x.id === sourceId) ?? stock[0];
  const allocation = Math.max(1, Math.min(amount, chosen?.quantity ?? 1));
  return (
    <Modal title={`Фураж для ${animal?.name ?? "животного"}`} close={close}>
      <h3>Выделить из запаса</h3>
      {chosen ? (
        <>
          <Select
            label="Купленный или полученный фураж"
            value={chosen.id}
            onChange={(value) => {
              setSourceId(value);
              setAmount(1);
            }}
            options={stock.map((x) => ({
              value: x.id,
              label: `${x.name} · ${x.quantity} шт. · ${locationLabel(c, x.location)}`,
            }))}
          />
          <Num
            label="Сколько предметов выделить животному"
            value={allocation}
            min={1}
            max={chosen.quantity}
            onChange={setAmount}
          />
          <p className="hint">
            Назначается уже имеющийся запас, новая вещь не создаётся. Носильщик
            не меняется; смена носильщика сама по себе не меняет потребителя.
          </p>
          <button
            className="primary"
            onClick={() => {
              change((d) => assignFeed(d, chosen.id, feed, allocation));
              close();
            }}
          >
            Выделить фураж животному
          </button>
        </>
      ) : (
        <p className="hint">
          Купленного фуража или записанного корма пока нет.
        </p>
      )}
      <details>
        <summary>Записать полученный корм без покупки</summary>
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
      </details>
    </Modal>
  );
}
