import { useState } from "react";
import type { Character } from "../model/character";
import {
  inventoryGroups,
  owned,
  isCarrierItem,
  inventoryLoad,
  movement,
  carrierLoads,
  isAccessible,
  personCarrier,
  waterAmount,
} from "../engine/equipment";
import {
  assignHarness,
  harnessOptions,
  harnessRule,
  setWaterStock,
  transferBatch,
  waterStock,
} from "../engine/expedition";
import { Check, Modal, Num, Select, type ScreenProps } from "./shared";
import { numberText, waterskinText } from "./text";
export const locations = (c: Character) => [
  { value: "self", label: "При себе" },
  { value: "stashed", label: "Хранилище" },
  ...c.companions.map((x) => ({ value: x.id, label: x.name })),
];
export function LoadComparison({
  before,
  after,
}: {
  before: Character;
  after: Character;
}) {
  // S06: степень и подпись приходят из движка — у своего груза rank/name,
  // у носильщика encumbranceName; локальных формулировок здесь нет.
  // XVIII-09: у человека с неуказанной Вместимостью печатается только Нагрузка.
  const view = (c: Character, id: string) => {
    if (id === "self") {
      const personal = movement(c);
      return {
        load: personal.load,
        capacity: personal.capacity,
        rank: personal.rank,
        degree: personal.name,
        unsafe: false,
        capacityKnown: true,
      };
    }
    const carrier = carrierLoads(c).find((x) => x.id === id);
    return carrier
      ? {
          load: carrier.load,
          capacity: carrier.capacity,
          rank: carrier.rank,
          degree: carrier.encumbranceName,
          unsafe: carrier.unsafe,
          capacityKnown: personCarrier(carrier.kind)
            ? carrier.capacityKnown
            : true,
        }
      : undefined;
  };
  return (
    <div className="table-scroll">
      <table className="transfer-comparison">
        <thead>
          <tr>
            <th>Носильщик</th>
            <th>До</th>
            <th>После</th>
          </tr>
        </thead>
        <tbody>
          {locations(before).map((x) => {
            const a = view(before, x.value),
              b = view(after, x.value),
              old = a?.load ?? inventoryLoad(before, x.value).load,
              next = b?.load ?? inventoryLoad(after, x.value).load;
            if (old === next) return null;
            return (
              <tr key={x.value}>
                <th>{x.label}</th>
                <td>
                  {old}
                  {a?.capacityKnown ? `/${a.capacity}` : ""}
                </td>
                <td>
                  {next}
                  {b?.capacityKnown ? `/${b.capacity}` : ""}
                  {b && b.capacityKnown && b.rank > 0 && (
                    <small>{b.degree}</small>
                  )}
                  {b?.unsafe && (
                    <small>Превышена безопасная вместимость транспорта</small>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
export function BulkTransfer({
  c,
  change,
  close,
}: ScreenProps & { close: () => void }) {
  const [source, setSource] = useState("self"),
    [target, setTarget] = useState(""),
    [selected, setSelected] = useState<Record<string, number>>({});
  const groups = inventoryGroups(
      owned(c).filter((x) => !isCarrierItem(x) && !x.containerId),
    ),
    rows = groups.filter((g) => source === "all" || g[0].location === source);
  const selection = groups.flatMap((g) => {
    let left = selected[g[0].id] ?? 0;
    return g.flatMap((x) => {
      const n = Math.min(left, x.quantity);
      left -= n;
      return n ? [{ id: x.id, quantity: n }] : [];
    });
  });
  let preview: Character | undefined,
    error = "";
  if (selection.length && target) {
    preview = structuredClone(c);
    try {
      transferBatch(preview, selection, target);
    } catch (e) {
      error = (e as Error).message;
      preview = undefined;
    }
  }
  return (
    <Modal title="Переложить несколько предметов" close={close}>
      <Select
        label="Раздел имущества"
        value={source}
        onChange={setSource}
        options={[{ value: "all", label: "Всё имущество" }, ...locations(c)]}
      />
      <div className="toolbar">
        <button
          onClick={() =>
            setSelected((s) => ({
              ...s,
              ...Object.fromEntries(
                rows.map((g) => [
                  g[0].id,
                  g.reduce((n, x) => n + x.quantity, 0),
                ]),
              ),
            }))
          }
        >
          Выбрать всё в разделе
        </button>
        <button onClick={() => setSelected({})}>Снять выбор</button>
      </div>
      <div className="batch-selection">
        {rows.map((g) => {
          const first = g[0],
            max = g.reduce((n, x) => n + x.quantity, 0),
            n = selected[first.id] ?? 0;
          return (
            <div className="batch-row" key={first.id}>
              <Check
                label={`${first.name} · ${max} шт. · ${locations(c).find((x) => x.value === first.location)?.label}`}
                value={n > 0}
                onChange={(v) =>
                  setSelected((s) => ({ ...s, [first.id]: v ? max : 0 }))
                }
              />
              {n > 0 && max > 1 && (
                <Num
                  label={`Переложить единиц: ${first.name}`}
                  min={1}
                  max={max}
                  value={n}
                  onChange={(v) =>
                    setSelected((s) => ({ ...s, [first.id]: v }))
                  }
                />
              )}
            </div>
          );
        })}
      </div>
      <Select
        label="Куда переложить выбранное"
        value={target}
        onChange={setTarget}
        options={[
          { value: "", label: "Выберите место назначения" },
          ...locations(c),
        ]}
      />
      {preview && <LoadComparison before={c} after={preview} />}
      <p className="micro">
        Ёмкость переносится с содержимым. Доступность груза и время переноса
        определяет Рефери.
      </p>
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <div className="toolbar">
        <button
          className="primary"
          disabled={!preview || !!error}
          onClick={() => {
            change((d) => transferBatch(d, selection, target));
            close();
          }}
        >
          Переложить выбранное
        </button>
        <button onClick={close}>Отмена</button>
      </div>
    </Modal>
  );
}
export function WaterControl({
  c,
  change,
  ids,
  close,
}: ScreenProps & { ids: string[]; close: () => void }) {
  const [quantity, setQuantity] = useState(1),
    [level, setLevel] = useState(1);
  const stock = waterStock(c, ids),
    rows = owned(c).filter((x) => ids.includes(x.id)),
    available = rows.every((x) => isAccessible(c, x.location));
  const countFor = (l: number) =>
    rows
      .filter((x) => waterAmount(x) !== l)
      .reduce((n, x) => n + x.quantity, 0);
  const apply = (n: number, l: number) => {
    change((d) => setWaterStock(d, ids, n, l));
    close();
  };
  return (
    <Modal title="Вода в бурдюках" close={close}>
      <p>
        {waterskinText(stock.quantity)}: полных {stock.full}, частично
        наполненных {stock.partial}, пустых {stock.empty}.
      </p>
      <p>Запас воды: {numberText(stock.water)} дневной нормы человека.</p>
      <div className="toolbar">
        <button
          disabled={!available || !countFor(1)}
          onClick={() => apply(countFor(1), 1)}
        >
          Наполнить все доступные
        </button>
        <button
          disabled={!available || !countFor(0)}
          onClick={() => apply(countFor(0), 0)}
        >
          Опорожнить все
        </button>
        <button
          disabled={!available || !countFor(1)}
          onClick={() => apply(1, 1)}
        >
          Наполнить один
        </button>
      </div>
      <Num
        label="Количество бурдюков"
        min={1}
        max={stock.quantity}
        value={quantity}
        onChange={setQuantity}
      />
      <Select
        label="Наполненность после операции"
        value={String(level)}
        onChange={(s) => setLevel(Number(s))}
        options={[
          { value: "1", label: "Полный" },
          { value: "0.5", label: "Половина" },
          { value: "0", label: "Пустой" },
        ]}
      />
      <Num
        label="Точная наполненность, доля от 0 до 1"
        min={0}
        max={1}
        step="any"
        value={level}
        onChange={setLevel}
      />
      {!available && <p className="warning">Носильщик сейчас недоступен.</p>}
      <p className="hint">
        Израсходовать воду: укажите оставшуюся наполненность. Источник воды и
        возможность наполнения определяет Рефери.
      </p>
      <button
        className="primary"
        disabled={
          !available ||
          !Number.isSafeInteger(quantity) ||
          quantity < 1 ||
          quantity > countFor(level)
        }
        onClick={() => apply(quantity, level)}
      >
        Применить к выбранному количеству
      </button>
    </Modal>
  );
}
export function HarnessControl({
  c,
  change,
  id,
  close,
}: ScreenProps & { id: string; close: () => void }) {
  const [ids, setIds] = useState(
    c.companions.filter((x) => x.draftFor === id).map((x) => x.id),
  );
  const options = harnessOptions(c, id),
    rule = harnessRule(c, id);
  let error = "";
  try {
    assignHarness(structuredClone(c), id, ids);
  } catch (e) {
    error = (e as Error).message;
  }
  return (
    <Modal title="Назначить упряжку" close={close}>
      <p>
        {c.companions.find((x) => x.id === id)?.name}
        {rule
          ? ` · от ${rule.min} до ${rule.max} животных`
          : " · условия нестандартного транспорта определяет Рефери"}
        .
      </p>
      {options.map((x) => (
        <Check
          key={x.id}
          label={x.name}
          value={ids.includes(x.id)}
          onChange={(v) =>
            setIds((a) => (v ? [...a, x.id] : a.filter((i) => i !== x.id)))
          }
        />
      ))}
      {!options.length && <p>Нет подходящего свободного животного в отряде.</p>}
      {error && <p className="warning">{error}</p>}
      <div className="toolbar">
        <button
          className="primary"
          disabled={!!error}
          onClick={() => {
            change((d) => assignHarness(d, id, ids));
            close();
          }}
        >
          Назначить упряжку
        </button>
        <button onClick={() => setIds([])}>Распрячь</button>
        <button onClick={close}>Отмена</button>
      </div>
    </Modal>
  );
}
