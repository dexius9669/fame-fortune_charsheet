import { useState } from "react";
import {
  ammunitionType,
  ammunitionVariants,
  consumeSupply,
  containerCapacity,
  containerType,
  inventoryGroups,
  inventoryName,
  isFeedStock,
  itemDefinition,
  owned,
  spendAmmunition,
  waterAmount,
} from "../engine/equipment";
import { waterStock } from "../engine/expedition";
import type { Character } from "../model/character";
import { AmmunitionChoice } from "./StockControls";
import type { ScreenProps } from "./shared";
import { count, numberText } from "./text";

type AmmunitionKind = "arrows" | "bolts" | "stones" | "javelins";

const ammunitionOrder: AmmunitionKind[] = [
  "arrows",
  "bolts",
  "stones",
  "javelins",
];
const ammunitionLabels: Record<AmmunitionKind, { name: string; one: string }> =
  {
    arrows: { name: "Стрелы", one: "стрела" },
    bolts: { name: "Болты", one: "болт" },
    stones: { name: "Камни", one: "камень" },
    javelins: { name: "Дротики", one: "дротик" },
  };
/** Короткие подписи расхода: торговое название остаётся в имуществе. */
const consumableLabels = new Map<string, { name: string; one: string }>([
  ["torches", { name: "Факелы", one: "факел" }],
  ["oil", { name: "Масло", one: "заправка масла" }],
  ["ration", { name: "Рационы", one: "рацион" }],
  ["ration-tinned", { name: "Сушёный паёк", one: "паёк" }],
  ["fodder", { name: "Фураж", one: "фураж" }],
]);

/** Одна строка листа: что видно и что делает кнопка быстрого расхода. */
export interface SupplyLine {
  key: string;
  name: string;
  detail: string;
  /** Подпись кнопки расхода. */
  action: string;
  /** Значение счётчика строки. */
  total: number;
  available: boolean;
  spend:
    | { type: "ammunition"; kind: AmmunitionKind; needsChoice: boolean }
    | { type: "water"; id: string }
    | { type: "stock"; id: string };
}

const norms = (n: number) =>
  count(n, "дневной нормы", "дневных норм", "дневных норм", "дневной нормы");
const quantityOf = (items: { quantity: number }[]) =>
  items.reduce((n, x) => n + x.quantity, 0);

/**
 * Припасы при себе: боеприпасы по разновидности, вода по фактическому остатку,
 * прочие расходуемые вещи по совместимым группам. Только расход.
 */
export function supplyLines(c: Character): SupplyLine[] {
  const atSelf = owned(c).filter((x) => x.location === "self"),
    containers = atSelf.filter((x) => containerType(x)),
    containerIds = new Set(containers.map((x) => x.id)),
    lines: SupplyLine[] = [];
  for (const kind of ammunitionOrder) {
    const stock = atSelf.filter((x) => ammunitionType(x) === kind);
    if (!stock.length) continue;
    // Содержимое колчана считается один раз: строка ёмкости отдельно не выводится.
    const inside = stock.filter(
        (x) => !!x.containerId && containerIds.has(x.containerId),
      ),
      reserve = stock.filter((x) => !inside.includes(x)),
      inContainers = quantityOf(inside),
      capacity = containers
        .filter((x) => containerType(x) === kind)
        .reduce((n, x) => n + containerCapacity(x), 0),
      label = ammunitionLabels[kind],
      detail = [
        capacity || inContainers
          ? `${inContainers}/${capacity} ${kind === "bolts" ? "в чехле" : "в колчане"}`
          : "",
        reserve.length ? `${quantityOf(reserve)} в запасе` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    lines.push({
      key: kind,
      name: label.name,
      detail,
      action: `Израсходовать: ${label.one}`,
      total: inContainers + quantityOf(reserve),
      available: true,
      spend: {
        type: "ammunition",
        kind,
        needsChoice: ammunitionVariants(c, kind).length > 1,
      },
    });
  }
  const skins = atSelf.filter((x) => itemDefinition(x).id === "waterskin");
  if (skins.length) {
    const stock = waterStock(
        c,
        skins.map((x) => x.id),
      ),
      parts = [
        stock.full
          ? count(
              stock.full,
              "полный бурдюк",
              "полных бурдюка",
              "полных бурдюков",
            )
          : "",
        stock.partial
          ? count(
              stock.partial,
              "частично наполненный бурдюк",
              "частично наполненных бурдюка",
              "частично наполненных бурдюков",
            )
          : "",
        stock.empty
          ? count(
              stock.empty,
              "пустой бурдюк",
              "пустых бурдюка",
              "пустых бурдюков",
            )
          : "",
      ].filter(Boolean),
      target = skins.find((x) => waterAmount(x) > 0);
    lines.push({
      key: "water",
      name: "Вода",
      // Фактический остаток и ёмкость в дневных нормах, а не признак «не пуст».
      detail: `${parts.join(" · ")} при себе · запас ${numberText(stock.water)} из ${norms(stock.capacity)}`,
      action: "Выпить воду из бурдюка",
      total: stock.quantity,
      available: !!target,
      spend: { type: "water", id: target?.id ?? "" },
    });
  }
  const others = atSelf.filter((x) => {
    const id = itemDefinition(x).id;
    return (
      !ammunitionType(x) &&
      id !== "waterskin" &&
      (consumableLabels.has(id) || isFeedStock(x))
    );
  });
  for (const group of inventoryGroups(others)) {
    const first = group[0],
      label = consumableLabels.get(itemDefinition(first).id) ?? {
        name: inventoryName(first),
        one: inventoryName(first),
      };
    lines.push({
      key: `stock:${first.id}`,
      name: label.name,
      detail: "",
      action: `Израсходовать: ${label.one}`,
      total: quantityOf(group),
      available: true,
      spend: { type: "stock", id: first.id },
    });
  }
  return lines;
}

function spendSupply(
  line: SupplyLine,
  change: ScreenProps["change"],
  choose: (kind: string) => void,
) {
  const spend = line.spend;
  if (spend.type === "ammunition") {
    // Разновидности различаются выбором, а не первым подходящим запасом.
    if (spend.needsChoice) choose(spend.kind);
    else change((d) => spendAmmunition(d, spend.kind));
    return;
  }
  change((d) => consumeSupply(d, spend.id));
}

export function SheetSupplies({ c, change, notice }: ScreenProps) {
  const [spending, setSpending] = useState("");
  const lines = supplyLines(c);
  if (!lines.length)
    return (
      <p className="empty">
        Припасов при себе нет. Запас воды, пищи и боеприпасов ведётся в
        имуществе.
      </p>
    );
  return (
    <>
      <div className="supplies-list">
        {lines.map((line) => (
          <div className="supply-row" key={line.key}>
            <span className="supply-name">
              <b>{line.name}</b>
              {line.detail && <small>{line.detail}</small>}
            </span>
            <span className="supply-controls">
              <button
                aria-label={line.action}
                disabled={!line.available}
                onClick={() => spendSupply(line, change, setSpending)}
              >
                −
              </button>
              <b className="item-qty">{line.total}</b>
            </span>
          </div>
        ))}
      </div>
      {spending && (
        <AmmunitionChoice
          c={c}
          change={change}
          notice={notice}
          kind={spending}
          close={() => setSpending("")}
        />
      )}
    </>
  );
}
