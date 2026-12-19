import { useState } from "react";
import { catalogs } from "../../data";
import type { Item } from "../../model/character";
import { consumeSupply } from "../../engine/equipment";
import {
  makeNaturalMaterialItem,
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
import { Check, Field, Num, Rule, Select, type ScreenProps } from "../shared";

function availabilityText(material: (typeof catalogs.naturalMaterials)[number]) {
  if (!material.availability)
    return "Доступность: местная фауна, охота и торговля (2к6 — Рефери)";
  if (!material.awakeningRequired)
    return `Доступность (2к6): ${material.availability.unawakened}`;
  return `Доступность (2к6): непробуждённый ${material.availability.unawakened}; пробуждённый ${material.availability.awakened}`;
}

export function NaturalMaterialsCatalog({ change }: ScreenProps) {
  const materials = catalogs.naturalMaterials;
  const [materialId, setMaterialId] = useState(materials[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [awakened, setAwakened] = useState(false);
  const [query, setQuery] = useState("");
  const chosen = materials.find((x) => x.id === materialId) ?? materials[0];
  const visible = materials.filter((x) =>
    x.name.toLocaleLowerCase("ru").includes(query.toLocaleLowerCase("ru")),
  );
  return (
    <details className="section details">
      <summary>
        Природные материалы · каталог и добавление в имущество
      </summary>
      <p className="hint">
        Каталог и учёт доз. Пробуждение, случайные таблицы и последствия
        применения вносите вручную; движок не бросает кубики и не меняет Черты
        постоянно.
      </p>
      <div className="fields three">
        <Field
          label="Поиск природного материала"
          value={query}
          onChange={setQuery}
        />
        <Select
          label="Природный материал"
          value={chosen?.id ?? ""}
          onChange={(s) => {
            setMaterialId(s);
            setAwakened(false);
          }}
          options={materials.map((x) => ({
            value: x.id,
            label: `${x.name} · ${naturalMaterialCategories[x.category]}`,
          }))}
        />
        <Num
          label="Количество доз или экземпляров"
          value={quantity}
          min={1}
          max={10000}
          onChange={setQuantity}
        />
      </div>
      {chosen && (
        <Check
          label="Материал уже пробуждён (если пробуждение требуется)"
          value={awakened}
          disabled={!chosen.awakeningRequired}
          onChange={setAwakened}
        />
      )}
      <button
        className="primary"
        disabled={!chosen}
        onClick={() =>
          change((d) => {
            d.items.push(
              makeNaturalMaterialItem(
                chosen.id,
                quantity,
                chosen.awakeningRequired && awakened,
              ),
            );
          })
        }
      >
        Добавить в имущество
      </button>
      <div className="spell-list">
        {visible.map((material) => (
          <details key={material.id} className="spell" data-material={material.id}>
            <summary>
              <span>{material.name}</span>
              <small>
                {naturalMaterialCategories[material.category]} ·{" "}
                {material.awakeningRequired
                  ? "требует пробуждения"
                  : "не требует пробуждения"}
              </small>
            </summary>
            <p className="micro">
              {availabilityText(material)}
              {naturalMaterialPassiveInfo(material.id)
                ? " · " + naturalMaterialPassiveInfo(material.id)!.summary
                : ""}
            </p>
            <Rule
              title="Полное описание природного материала"
              body={material.body}
              line={material.line}
            />
          </details>
        ))}
      </div>
      {!visible.length && <p className="empty">Материалов по запросу нет.</p>}
    </details>
  );
}

export function NaturalMaterialItemCard({
  change,
  item,
}: Pick<ScreenProps, "change"> & { item: Item }) {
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
      {material.awakeningRequired ? (
        <Check
          label="Пробуждение отмечено (результат 2к6 записывает Игрок или Рефери)"
          value={item.naturalAwakened === true}
          onChange={(v) => change((d) => setNaturalMaterialAwakened(d, item.id, v))}
        />
      ) : (
        <p className="hint">Этот материал не требует пробуждения.</p>
      )}
      {passive && (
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
        Записать исход в журнал
      </button>
      <Rule
        title="Полное описание природного материала"
        body={material.body}
        line={material.line}
      />
    </div>
  );
}
