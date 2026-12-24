import { useState } from "react";
import { catalogs } from "../../data";
import type { Item } from "../../model/character";
import { consumeSupply } from "../../engine/equipment";
import {
  naturalMaterialAwakened,
  naturalMaterialCategories,
  naturalMaterialEffectActive,
  naturalMaterialOf,
  naturalMaterialPassiveInfo,
  recordNaturalMaterialOutcome,
  setNaturalMaterialActive,
  setNaturalMaterialAwakened,
  setNaturalMaterialMode,
} from "../../engine/natural-materials";
import { Check, Field, Rule, Select, type ScreenProps } from "../shared";

function availabilityText(material: (typeof catalogs.naturalMaterials)[number]) {
  if (!material.availability)
    return "Доступность: местная фауна, охота и торговля (2к6 — Рефери)";
  if (!material.awakeningRequired)
    return `Доступность (2к6): ${material.availability.unawakened}`;
  return `Доступность (2к6): непробуждённый ${material.availability.unawakened}; пробуждённый ${material.availability.awakened}`;
}

export function NaturalMaterialItemCard({
  change,
  item,
  creation = false,
}: Pick<ScreenProps, "change"> & { item: Item; creation?: boolean }) {
  const [action, setAction] = useState("");
  const [result, setResult] = useState("");
  const material = naturalMaterialOf(item);
  if (!material) return null;
  const passive = naturalMaterialPassiveInfo(material.id);
  const awakened = naturalMaterialAwakened(item);
  const active = naturalMaterialEffectActive(item);
  return (
    <div className="natural-material-card">
      <p>
        <b>{material.name}</b> · {naturalMaterialCategories[material.category]} ·{" "}
        {material.awakeningRequired
          ? awakened
            ? "пробуждён"
            : "не пробуждён"
          : "пробуждение не требуется"}
        {active ? " · пассивное свойство включено" : ""}
      </p>
      <p className="micro">{availabilityText(material)}</p>
      {!creation &&
        (material.awakeningRequired ? (
          <Check
            label="Пробуждение отмечено (результат 2к6 записывает Игрок или Рефери)"
            value={item.naturalAwakened === true}
            onChange={(v) => change((d) => setNaturalMaterialAwakened(d, item.id, v))}
          />
        ) : (
          <p className="hint">Этот материал не требует пробуждения.</p>
        ))}
      {!creation && passive && (
        <>
          {passive.modes ? (
            <Select
              label="Явно выбранный режим свойства"
              ariaLabel={`Режим природного материала: ${material.name}`}
              value={item.naturalMode ?? ""}
              onChange={(v) =>
                change((d) => setNaturalMaterialMode(d, item.id, v))
              }
              options={passive.modes.map((x) => ({ value: x.value, label: x.label }))}
            />
          ) : (
            <Check
              label={
                material.awakeningRequired && !awakened &&
                material.id !== "шкура-беитира"
                  ? `Пассивное свойство действует (сначала отметьте пробуждение: ${material.name})`
                  : `Пассивное свойство действует (включено вручную: ${material.name})`
              }
              value={item.naturalActive === true}
              disabled={
                material.awakeningRequired &&
                !awakened &&
                material.id !== "шкура-беитира"
              }
              onChange={(v) =>
                change((d) => setNaturalMaterialActive(d, item.id, v))
              }
            />
          )}
          <p className="hint">
            {passive.summary} Срок и окончание эффекта отмечайте вручную; в
            расчёты входит только явно включённое свойство.
          </p>
        </>
      )}
      {!creation && (
        <>
          <div className="toolbar">
            <button
              className="qty-button"
              disabled={item.quantity <= 0 || item.status !== "owned"}
              onClick={() => change((d) => consumeSupply(d, item.id))}
            >
              Израсходовать 1 дозу
            </button>
            <span className="micro">Осталось: {item.quantity}</span>
          </div>
          <div className="fields two">
            <Field
              label="Ручное действие или применение"
              value={action}
              onChange={setAction}
            />
            <Field
              label="Исход по решению Игрока или Рефери"
              value={result}
              onChange={setResult}
            />
          </div>
          <button
            disabled={!action.trim() && !result.trim()}
            onClick={() => {
              change((d) =>
                recordNaturalMaterialOutcome(d, item.id, action, result),
              );
              setAction("");
              setResult("");
            }}
          >
            Записать исход
          </button>
        </>
      )}
      <Rule
        title="Полное описание природного материала"
        body={material.body}
        line={material.line}
      />
    </div>
  );
}
