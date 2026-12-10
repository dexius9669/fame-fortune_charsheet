import { useState } from "react";
import { catalogs, categoryNames } from "../data";
import {
  formatMoney,
  moneyValue,
  rollCapital,
  strengthCategory,
  sum,
} from "../engine/core";
import { educationResult } from "../engine/education";
import {
  buyItem,
  carrierLoads,
  canEquip,
  logisticsWarnings,
  makeItem,
  makePrimary,
  purchaseKey,
  itemDefinition,
  movement,
  owned,
  returnPurchase,
  scores,
} from "../engine/equipment";
import { inheritanceMoney } from "../engine/inheritance";
import { Field, Num, Rule, Section, Select, type ScreenProps } from "./shared";

export function travelRecommendations(c: ScreenProps["c"]) {
  const items = owned(c),
    has = (id: string) =>
      items.some((x) => itemDefinition(x).id === id && x.location === "self");
  const result: string[] = [];
  if (!has("torches") && !has("lantern"))
    result.push("Нет источника света: в темноте потребуется факел или фонарь.");
  if (!has("waterskin"))
    result.push("Нет бурдюка: предусмотрите запас воды в дороге.");
  else if (
    !items.some(
      (x) =>
        itemDefinition(x).id === "waterskin" && x.location === "self" && x.full,
    )
  )
    result.push(
      "Бурдюки пусты: наполните их перед дорогой. Запас воды и его Нагрузка учитываются отдельно.",
    );
  if (!has("ration") && !has("ration-tinned"))
    result.push("Нет дорожной пищи: предусмотрите пропитание.");
  if (
    items.some(
      (x) =>
        /bow$/.test(itemDefinition(x).training ?? "") &&
        itemDefinition(x).training !== "crossbow",
    ) &&
    !has("arrows")
  )
    result.push("Есть лук, но нет стрел.");
  if (
    items.some((x) => itemDefinition(x).training === "crossbow") &&
    !has("bolts")
  )
    result.push("Есть арбалет, но нет болтов.");
  if (has("lantern") && !has("oil"))
    result.push("Для фонаря нужен запас масла.");
  return [...new Set([...result, ...logisticsWarnings(c)])];
}
function ShopContent({ c, change, notice }: ScreenProps) {
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [quantities, setQuantities] = useState<Record<string, number>>({}),
    [destination, setDestination] = useState("self"),
    [suggestion, setSuggestion] = useState("");
  const pace = movement(c),
    money = moneyValue(c.money),
    education = educationResult(c),
    creation = c.mode === "creation";
  const goods = catalogs.gear.filter(
    (x) =>
      (!category || x.category === category) &&
      x.name.toLocaleLowerCase("ru").includes(query.toLocaleLowerCase("ru")),
  );
  const receipts = [
    ...new Set(
      c.items
        .filter((x) => x.purchasePacks > 0 || x.paidBronze > 0)
        .map(purchaseKey),
    ),
  ].map((id) => {
    const fragments = c.items.filter((x) => purchaseKey(x) === id);
    return {
      id: fragments[0].id,
      name: fragments[0].name,
      quantity: sum(fragments.map((x) => x.quantity)),
      paidBronze: sum(fragments.map((x) => x.paidBronze)),
    };
  });
  const suggested = c.items.find((x) => x.id === suggestion);
  return (
    <>
      {suggested && (
        <div className="capital-callout">
          <p>
            Вы обучены владению этим оружием: {suggested.name} (+1 к БА).
            Сделать его основным оружием?
          </p>
          <button
            onClick={() => {
              change((d) => makePrimary(d, suggested.id));
              setSuggestion("");
            }}
          >
            Сделать основным
          </button>
          <button onClick={() => setSuggestion("")}>Оставить прежнее</button>
        </div>
      )}
      {!creation && (
        <Select
          label="Куда положить покупку"
          value={destination}
          options={[
            { value: "self", label: "При себе" },
            { value: "stashed", label: "Хранилище" },
            ...c.companions.map((x) => ({ value: x.id, label: x.name })),
          ]}
          onChange={setDestination}
        />
      )}
      {creation && !c.generation.capitalRoll && (
        <div className="capital-callout">
          <p>Определите начальный капитал. Наследство уже учтено в кошельке.</p>
          <button
            className="primary"
            onClick={() => change((d) => rollCapital(d))}
          >
            Определить начальный капитал
          </button>
        </div>
      )}
      <div className="shop-summary" aria-label="Бюджет и нагрузка">
        <strong>{formatMoney(money)}</strong>
        <span>
          Нагрузка{" "}
          <b>
            {pace.load}/{pace.capacity}
          </b>
        </span>
        <span>{pace.rank === 0 ? "Не обременён" : pace.name}</span>
        <span>{pace.round} м/раунд</span>
        {creation && (
          <small>
            Капитал:{" "}
            {c.generation.capitalRoll
              ? formatMoney(sum(c.generation.capitalRoll) * 1000)
              : "не определён"}{" "}
            · Наследство: {formatMoney(inheritanceMoney(c))} · Потрачено:{" "}
            {formatMoney(sum(c.items.map((x) => x.paidBronze)))}
          </small>
        )}
      </div>
      <details className="travel-advice">
        <summary>
          Подготовка к путешествию ·{" "}
          {travelRecommendations(c).length
            ? "есть рекомендации"
            : "основные припасы есть"}
        </summary>
        <ul>
          {travelRecommendations(c).map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
        <p className="micro">
          Это рекомендации, они не мешают продолжить создание. Наполненность
          бурдюка и обстоятельства путешествия учитывайте отдельно.
        </p>
      </details>
      <Field
        label="Поиск товара"
        value={query}
        onChange={setQuery}
        placeholder="Кинжал, факел, верёвка…"
      />
      <div className="filter-tabs" role="group" aria-label="Категории товаров">
        <button aria-pressed={!category} onClick={() => setCategory("")}>
          Все
        </button>
        {[...new Set(catalogs.gear.map((x) => x.category))].map((id) => (
          <button
            key={id}
            aria-pressed={category === id}
            onClick={() => setCategory(id)}
          >
            {categoryNames[id] ?? id}
          </button>
        ))}
      </div>
      <div className="shop-list">
        {goods.map((g) => {
          const count = quantities[g.id] ?? 1,
            cost = (g.priceBronze ?? 0) * count;
          const short = g.priceBronze !== null && cost > money,
            trained = g.training
              ? education.weaponModifiers[g.training]
              : undefined;
          const heavy =
            ["armor", "shield", "weapon"].includes(g.category) &&
            (g.grade ?? 0) > strengthCategory(scores(c).strength);
          let projected = "";
          if (
            !short &&
            g.priceBronze !== null &&
            count > 0 &&
            Number.isSafeInteger(count)
          ) {
            try {
              const draft = structuredClone(c);
              buyItem(draft, g.id, count, creation ? "self" : destination);
              const next = movement(draft);
              projected = `После покупки: при себе ${next.load}/${next.capacity}`;
              const carrier = carrierLoads(draft).find(
                (x) => x.id === destination,
              );
              if (carrier)
                projected += ` · ${carrier.name} ${carrier.load}/${carrier.capacity}`;
            } catch {
              /* Invalid quantities are handled by the purchase command. */
            }
          }
          const purchase = (wear = false) => {
            change((d) => {
              const id = buyItem(
                d,
                g.id,
                count,
                creation ? "self" : destination,
                wear,
              );
              const bought = d.items.find((x) => x.id === id);
              if (
                creation &&
                trained === 1 &&
                bought &&
                !bought.primary &&
                g.category === "weapon" &&
                g.id !== "javelins"
              )
                setSuggestion(id);
            });
            notice(`Приобретено: ${g.name} ×${g.packSize * count}.`);
          };
          return (
            <article className="shop-row" key={g.id} data-good={g.id}>
              <div>
                <h3>{g.name}</h3>
                <small>
                  Нагрузка {g.load === null ? "по условиям перевозки" : g.load}
                  {g.packSize > 1 ? ` за ${g.packSize} шт.` : ""}
                  {g.defense ? ` · защита ${g.defense}` : ""}
                </small>
                {trained === 1 && (
                  <small className="positive">
                    Вы обучены: +1 к Броску Атаки
                  </small>
                )}
                {heavy && (
                  <small className="danger">
                    {g.category === "armor"
                      ? "Доспех выше вашей категории Силы: скорость не быстрее половины."
                      : g.category === "shield"
                        ? "Щит выше вашей категории Силы: его защита неприменима."
                        : "Категория выше вашей Силы: штраф к атаке; особые преимущества ограничены."}
                  </small>
                )}
                <details>
                  <summary>Подробнее</summary>
                  <p>
                    {g.body ||
                      g.loadText ||
                      "Обычная вещь; применение зависит от обстоятельств."}
                  </p>
                  {g.ranges && <p>Дальность: {g.ranges.join(" / ")} м.</p>}
                  <Rule
                    title="Первоисточник и полные свойства"
                    body={g.body || g.loadText || g.name}
                    line={g.line}
                  />
                </details>
              </div>
              <div className="shop-price">
                <b>
                  {g.priceBronze === null ? "Цена Рефери" : formatMoney(cost)}
                </b>
                <Num
                  label={`Количество комплектов: ${g.name}`}
                  value={count}
                  min={1}
                  max={1000}
                  onChange={(n) => setQuantities({ ...quantities, [g.id]: n })}
                />
                <button
                  aria-label={`Купить ${g.name}`}
                  disabled={g.priceBronze === null || short}
                  onClick={() => purchase()}
                >
                  Купить
                </button>
                {projected && (
                  <small className="purchase-preview">{projected}</small>
                )}
                {!creation &&
                  destination === "self" &&
                  canEquip(makeItem(g.id)) && (
                    <button
                      disabled={g.priceBronze === null || short}
                      onClick={() => purchase(true)}
                    >
                      Купить и{" "}
                      {g.category === "weapon" ? "использовать" : "надеть"}
                    </button>
                  )}
                {short && (
                  <small className="danger">
                    Не хватает {formatMoney(cost - money)}
                  </small>
                )}
                {g.priceBronze === null && (
                  <small>
                    Согласуйте цену с Рефери и добавьте собственный предмет.
                  </small>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {!goods.length && <p className="empty">Товаров по этому запросу нет.</p>}
      {creation && c.items.some((x) => x.purchasePacks > 0) && (
        <details className="initial-purchases" open>
          <summary>
            Стартовые покупки · отмена возвращает полную стоимость
          </summary>
          {receipts.map((x) => (
            <div className="purchase-row" key={x.id}>
              <span>
                {x.name} ×{x.quantity}{" "}
                <small>{formatMoney(x.paidBronze)}</small>
              </span>
              <button
                aria-label={`Отменить покупку: ${x.name}`}
                onClick={() => change((d) => returnPurchase(d, x.id))}
              >
                Отменить покупку
              </button>
            </div>
          ))}
        </details>
      )}
    </>
  );
}
export function Shop(props: ScreenProps) {
  return props.c.mode === "creation" ? (
    <Section title="Снарядитесь в дорогу">
      <ShopContent {...props} />
    </Section>
  ) : (
    <details className="section details">
      <summary>Магазин · приобрести снаряжение</summary>
      <ShopContent {...props} />
    </details>
  );
}
