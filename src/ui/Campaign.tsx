import { useState } from "react";
import { newId } from "../model/character";
import { Field, Section, Select, type ScreenProps } from "./shared";

/**
 * XVIII-09: ручное добавление только животных и транспорта. Люди ведутся
 * одной строкой в разделе имущества «Носильщики»; прежние записи сохраняются.
 */
export function Companions({ change }: ScreenProps) {
  const [name, setName] = useState(""),
    [kind, setKind] = useState("animal");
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
              name: name.trim(),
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
        Купленные животные и транспорт добавляются автоматически. Для своей
        записи параметры определяет Рефери. Снаряжение распределяется в разделе
        имущества.
      </p>
    </Section>
  );
}
