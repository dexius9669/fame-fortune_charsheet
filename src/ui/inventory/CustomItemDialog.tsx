import { useState } from "react";
import { categoryNames, type Gear } from "../../data";
import { newId } from "../../model/character";
import { makeItem } from "../../engine/equipment";
import { Field, Modal, Num, Select, type ScreenProps } from "../shared";

export function CustomItemDialog({
  change,
  open,
  close,
}: ScreenProps & { open: boolean; close: () => void }) {
  const [name, setName] = useState(""),
    [customCategory, setCustomCategory] = useState("gear"),
    [load, setLoad] = useState(1),
    [body, setBody] = useState("");
  if (!open) return null;
  return (
    <Modal title="Свой предмет" close={close}>
      <div className="fields">
        <Field
          label="Название нового предмета"
          value={name}
          onChange={setName}
        />
        <Select
          label="Вид собственного предмета"
          value={customCategory}
          options={Object.entries(categoryNames)
            .filter(([id]) => !["animal", "transport", "service"].includes(id))
            .map(([value, label]) => ({
              value,
              label,
            }))}
          onChange={setCustomCategory}
        />
        <Num
          label="Нагрузка одной единицы"
          value={load}
          min={0}
          step="any"
          onChange={setLoad}
        />
        <Field
          label="Свойства и основание добавления"
          value={body}
          multiline
          onChange={setBody}
        />
      </div>
      <button
        className="primary"
        disabled={!name.trim() || !body.trim()}
        onClick={() => {
          const definition: Gear = {
            id: "custom:" + newId(),
            name,
            category: customCategory,
            priceBronze: null,
            packSize: 1,
            load,
            loadGroup: "",
            line: 0,
            body,
          };
          change((d) => {
            d.items.push({
              ...makeItem("rope"),
              catalogId: "custom",
              custom: definition,
              name,
              notes: body,
            });
          });
          close();
          setName("");
        }}
      >
        Добавить предмет по решению Рефери
      </button>
    </Modal>
  );
}
