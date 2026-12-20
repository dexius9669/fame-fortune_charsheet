import { useState } from "react";
import { newId } from "../model/character";
import {
  carrierLoads,
  inventoryLoad,
  removeCarrier,
  mountCarrier,
} from "../engine/equipment";
import { coinCount, formatMoney, moneyValue } from "../engine/core";
import { Check, Field, Num, Section, Select, type ScreenProps } from "./shared";
import { hexText } from "./text";

export function Companions({ c, change }: ScreenProps) {
  const [name, setName] = useState(""),
    [kind, setKind] = useState("companion");
  const loads = carrierLoads(c).filter(
    (x) => !["animal", "transport"].includes(x.kind),
  );
  return (
    <Section title="Другие спутники">
      <div className="fields two">
        <Field
          label="Имя или название спутника"
          value={name}
          onChange={setName}
        />
        <Select
          label="Вид записи спутника"
          value={kind}
          onChange={setKind}
          options={[
            { value: "companion", label: "Соратник / наёмник" },
            { value: "mentor", label: "Наставник" },
            { value: "animal", label: "Животное" },
            { value: "transport", label: "Транспорт" },
          ]}
        />
      </div>
      <button
        className="primary"
        disabled={!name.trim()}
        onClick={() => {
          change((d) => {
            d.companions.push({
              id: newId(),
              name,
              kind,
              capacity: 0,
              speed: 0,
              roundSpeed: 0,
              feed: 0,
              water: 0,
              rider: false,
              passengers: 0,
              coins: { gold: 0, silver: 0, bronze: 0 },
              notes: "",
            });
          });
          setName("");
        }}
      >
        Добавить спутника
      </button>
      <p className="hint">
        Купленные животные и транспорт добавляются автоматически. Для своего
        носильщика параметры определяет Рефери. Снаряжение распределяется между
        носильщиками в разделе имущества.
      </p>
      {loads.map((x) => (
        <details key={x.id} className="companion">
          <summary>
            {x.name} · груз {x.load} / {x.capacity} ·{" "}
            {x.unsafe ? "вместимость транспорта превышена" : x.encumbranceName}
          </summary>
          <div className="fields three">
            <Field
              label="Имя спутника"
              value={x.name}
              onChange={(s) =>
                change((d) => {
                  d.companions.find((y) => y.id === x.id)!.name = s;
                })
              }
            />
            <Num
              label="Вместимость носильщика"
              value={x.capacity}
              min={0}
              step="any"
              onChange={(n) =>
                change((d) => {
                  d.companions.find((y) => y.id === x.id)!.capacity = n;
                })
              }
            />
            <Num
              label="Походная скорость, гексов в день"
              value={x.speed}
              min={0}
              step="any"
              onChange={(n) =>
                change((d) => {
                  d.companions.find((y) => y.id === x.id)!.speed = n;
                })
              }
            />
            <Num
              label="Корм, предметов в сутки"
              value={x.feed}
              min={0}
              step="any"
              onChange={(n) =>
                change((d) => {
                  d.companions.find((y) => y.id === x.id)!.feed = n;
                })
              }
            />
            <Num
              label="Вода, бурдюков в сутки"
              value={x.water}
              min={0}
              step="any"
              onChange={(n) =>
                change((d) => {
                  d.companions.find((y) => y.id === x.id)!.water = n;
                })
              }
            />
            <Num
              label="Дополнительные взрослые пассажиры"
              value={x.passengers}
              min={0}
              onChange={(n) =>
                change((d) => {
                  d.companions.find((y) => y.id === x.id)!.passengers = n;
                })
              }
            />
          </div>
          <Check
            label="Персонаж едет на этом животном или транспорте"
            value={x.rider}
            onChange={(v) =>
              change((d) => {
                mountCarrier(d, x.id, v);
              })
            }
          />
          <p>
            Груз: {inventoryLoad(c, x.id).load}; персонаж со всем снаряжением:{" "}
            {x.riderLoad}; пассажиры без записанного отдельно снаряжения:{" "}
            {x.passengers * 10}. Походная скорость с грузом:{" "}
            {hexText(x.actualSpeed)} в день.
          </p>
          <p className="hint">
            Всадник занимает 10 предметов плюс всё своё снаряжение, включая
            основное оружие. Снаряжение других пассажиров назначают этому
            носильщику отдельно. Повозка требует подходящей упряжки; скорость
            ограничивается самым медленным участником.
          </p>
          <div className="fields three">
            {(["gold", "silver", "bronze"] as const).map((key) => (
              <Num
                key={key}
                label={`Монеты спутника: ${{ gold: "золото", silver: "серебро", bronze: "бронза" }[key]}`}
                value={x.coins[key]}
                min={0}
                onChange={(n) =>
                  change((d) => {
                    d.companions.find((y) => y.id === x.id)!.coins[key] = n;
                  })
                }
              />
            ))}
          </div>
          <p className="micro">
            Монет: {coinCount(x.coins)}; стоимость{" "}
            {formatMoney(moneyValue(x.coins))}. Не включает кошелёк персонажа.
          </p>
          <Field
            label="Условия службы, плата, Лояльность и заметки"
            value={x.notes}
            multiline
            onChange={(s) =>
              change((d) => {
                d.companions.find((y) => y.id === x.id)!.notes = s;
              })
            }
          />
          <button
            onClick={() =>
              change((d) => {
                if (
                  d.items.some(
                    (y) => y.location === x.id || y.sharedWith.includes(x.id),
                  ) ||
                  d.moneyLocation === x.id ||
                  coinCount(x.coins) > 0
                )
                  throw new Error(
                    "Сначала переместите вещи и кошелёк с этого носильщика.",
                  );
                if (confirm("Удалить запись о спутнике?"))
                  removeCarrier(d, x.id, "stashed");
              })
            }
          >
            Удалить запись
          </button>
        </details>
      ))}
    </Section>
  );
}
