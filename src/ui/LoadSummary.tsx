import type { Character } from "../model/character";
import { movement, carrierLoads, inventoryLoad } from "../engine/equipment";
import { formatMoney, moneyValue } from "../engine/core";
const burdenName = (rank: number, name: string) =>
  rank ? name : "Не обременён";
export function LoadSummary({
  c,
  destination = "self",
}: {
  c: Character;
  destination?: string;
}) {
  const personal = movement(c);
  return (
    <div
      className="inventory-load-summary shop-summary"
      aria-label="Нагрузка носильщиков"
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
      <details className="carrier-summary">
        <summary>Носильщики · {c.companions.length}</summary>
        {carrierLoads(c).map((x) => (
          <p key={x.id}>
            {x.name}: {x.load}/{x.capacity} ·{" "}
            {burdenName(x.rank, x.encumbranceName)}
            {x.present ? "" : " · вне отряда"}
          </p>
        ))}
      </details>
      <details>
        <summary>Из чего складывается Нагрузка</summary>
        {[{ id: "self", name: "При себе" }, ...c.companions].map((x) => (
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
            {c.companions.find((y) => y.id === x.id)?.rider && (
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
