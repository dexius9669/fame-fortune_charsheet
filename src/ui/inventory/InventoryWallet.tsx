import { useState } from "react";
import { coinCount, formatMoney, moneyValue } from "../../engine/core";
import { coinWallets, moveCoins } from "../../engine/equipment";
import { Num, Select, type ScreenProps } from "../shared";
import { coinText } from "../text";

export function InventoryWallet({
  c,
  change,
  carriers,
}: ScreenProps & { carriers: { value: string; label: string }[] }) {
  // В создании кошелёк нужен только для ввода монет; переводы и места — кампанийные.
  const creation = c.mode === "creation";
  const [coinSource, setCoinSource] = useState("self"),
    [coinTarget, setCoinTarget] = useState(""),
    [coinMetal, setCoinMetal] = useState<"gold" | "silver" | "bronze">(
      "bronze",
    ),
    [coinQuantity, setCoinQuantity] = useState(1);
  return (
    <details className="section details">
      <summary>
        Кошелёк · {formatMoney(moneyValue(c.money))} ·{" "}
        {coinText(coinCount(c.money))}
      </summary>
      <div className="fields three">
        {(
          [
            ["gold", "Золотые монеты"],
            ["silver", "Серебряные монеты"],
            ["bronze", "Бронзовые монеты"],
          ] as const
        ).map(([key, label]) => (
          <Num
            key={key}
            label={label}
            value={c.money[key]}
            min={0}
            disabled={c.mode === "creation" && !c.generation.manual}
            onChange={(n) =>
              change((d) => {
                d.money[key] = n;
              })
            }
          />
        ))}
      </div>
      {!creation && (
        <>
      <Select
        label="Где находится кошелёк"
        value={c.moneyLocation}
        options={carriers}
        onChange={(s) =>
          change((d) => {
            d.moneyLocation = s;
          })
        }
      />
      <details>
        <summary>Переложить часть монет</summary>
        <div className="fields two">
          <Select
            label="Откуда взять монеты"
            value={coinSource}
            options={carriers.filter((x) => coinWallets(c, x.value).length > 0)}
            onChange={setCoinSource}
          />
          <Select
            label="Кому передать монеты"
            value={coinTarget}
            options={[
              { value: "", label: "Выберите носильщика" },
              ...carriers.filter((x) => x.value !== coinSource),
            ]}
            onChange={setCoinTarget}
          />
          <Select
            label="Металл монет"
            value={coinMetal}
            options={[
              { value: "gold", label: "Золото" },
              { value: "silver", label: "Серебро" },
              { value: "bronze", label: "Бронза" },
            ]}
            onChange={(s) => setCoinMetal(s as typeof coinMetal)}
          />
          <Num
            label="Количество передаваемых монет"
            value={coinQuantity}
            min={1}
            onChange={setCoinQuantity}
          />
        </div>
        <button
          disabled={!coinTarget}
          onClick={() =>
            change((d) =>
              moveCoins(d, coinSource, coinTarget, coinMetal, coinQuantity),
            )
          }
        >
          Переложить монеты
        </button>
      </details>
      {carriers.map((place) => (
        <p key={place.value}>
          {place.label}:{" "}
          {coinText(
            coinWallets(c, place.value).reduce((n, x) => n + coinCount(x), 0),
          )}{" "}
          ·{" "}
          {formatMoney(
            coinWallets(c, place.value).reduce((n, x) => n + moneyValue(x), 0),
          )}
        </p>
      ))}
        </>
      )}
      <p className="micro">
        200 полных или неполных монет = 1 Нагрузки. Монеты спутников учитываются
        в их грузе.
      </p>
    </details>
  );
}
