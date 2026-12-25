import type { Character } from "../model/character";
import {
  movement,
  carrierLoads,
  inventoryLoad,
  personCarrier,
} from "../engine/equipment";
import { formatMoney, moneyValue } from "../engine/core";
import { burdenName, porterLoadText } from "./inventory/presentation";
export function LoadSummary({
  c,
  destination = "self",
}: {
  c: Character;
  destination?: string;
}) {
  const personal = movement(c);
  // Всадник со снаряжением — только животное или транспорт.
  const riding = c.companions.filter((x) => !personCarrier(x.kind) && x.rider);
  const visibleCompanions = c.mode === "creation" ? [] : c.companions;
  return (
    <div
      className="inventory-load-summary shop-summary"
      aria-label={c.mode === "creation" ? "Нагрузка" : "Нагрузка носильщиков"}
    >
      <strong aria-label="Бюджет и нагрузка">
        {formatMoney(moneyValue(c.money))}
      </strong>
      <strong>
        При себе: {personal.load}/{personal.capacity} ·{" "}
        {burdenName(personal.rank, personal.name)}
      </strong>
      <span>{personal.round} м/раунд</span>
      <span>
        Покупки:{" "}
        {destination === "self"
          ? "При себе"
          : destination === "stashed"
            ? "Хранилище"
            : (c.companions.find((x) => x.id === destination)?.name ??
              "При себе")}
      </span>
      {c.mode !== "creation" && (
        <details className="carrier-summary">
          <summary>Носильщики · {c.companions.length}</summary>
          {carrierLoads(c).map((x) => (
            <p key={x.id}>
              {x.name}:{" "}
              {personCarrier(x.kind)
                ? porterLoadText(x)
                : `${x.load}/${x.capacity} · ${burdenName(x.rank, x.encumbranceName)}`}
              {x.present ? "" : " · вне отряда"}
            </p>
          ))}
        </details>
      )}
      <details>
        <summary>Из чего складывается Нагрузка</summary>
        {[{ id: "self", name: "При себе" }, ...visibleCompanions].map((x) => (
          <div key={x.id}>
            <b>{x.name}</b>
            <ul>
              {inventoryLoad(c, x.id)
                .details.filter((x) => x.load)
                .map((row, i) => (
                  <li key={i}>
                    {row.name}: {row.load}
                  </li>
                ))}
            </ul>
            {inventoryLoad(c, x.id).unknown.length > 0 && (
              <p className="hint">
                Нагрузка не определена:{" "}
                {inventoryLoad(c, x.id).unknown.join(", ")}
              </p>
            )}
            {riding.some((y) => y.id === x.id) && (
              <p>
                Всадник со снаряжением:{" "}
                {carrierLoads(c).find((y) => y.id === x.id)?.riderLoad}
              </p>
            )}
          </div>
        ))}
      </details>
    </div>
  );
}
