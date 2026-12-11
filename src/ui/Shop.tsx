import { packText } from "./text";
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
  itemDefinition,
  movement,
  owned,
  returnPurchase,
  scores,
} from "../engine/equipment";
import { inheritanceMoney } from "../engine/inheritance";
import {
  Check,
  Field,
  Modal,
  Num,
  Rule,
  Section,
  Select,
  type ScreenProps,
} from "./shared";
import {
  shopGoods,
  proficiencyLabel,
  purchaseReceipts,
  masteryFilterApplies,
} from "../presentation/shop";
import { undoPurchasePack } from "../engine/equipment";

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
    [masteredOnly, setMasteredOnly] = useState(false),
    [affordableOnly, setAffordableOnly] = useState(false),
    [destination, setDestination] = useState("self"),
    [suggestion, setSuggestion] = useState(""),
    [expanded, setExpanded] = useState(""),
    [bulk, setBulk] = useState(""),
    [bulkCount, setBulkCount] = useState(1);
  const pace = movement(c),
    money = moneyValue(c.money),
    education = educationResult(c),
    creation = c.mode === "creation",
    capitalReady =
      !creation || !!c.generation.capitalRoll || c.generation.manual;
  const goods = shopGoods(c, query, category, masteredOnly, affordableOnly);
  const receipts = purchaseReceipts(c);
  const suggested = c.items.find((x) => x.id === suggestion);
  const purchase = (id: string, count = 1, wear = false) => {
    const good = catalogs.gear.find((g) => g.id === id)!;
    if (!capitalReady) return;
    change((d) => {
      const boughtId = buyItem(
        d,
        id,
        count,
        creation ? "self" : destination,
        wear,
      );
      const bought = d.items.find((x) => x.id === boughtId);
      if (
        creation &&
        education.weaponModifiers[good.training ?? ""] === 1 &&
        bought &&
        !bought.primary &&
        good.category === "weapon" &&
        good.id !== "javelins"
      )
        setSuggestion(boughtId);
    });
    notice(`Приобретено: ${good.name} ×${good.packSize * count}.`);
  };
  const reasonFor = (price: number | null, count = 1) =>
    !capitalReady
      ? "Определите начальный капитал перед закупкой снаряжения"
      : price === null
        ? "Цену определяет Рефери"
        : price * count > money
          ? `Не хватает ${formatMoney(price * count - money)}`
          : "";
  const selectedGood = catalogs.gear.find((g) => g.id === bulk);
  let projected = "";
  if (
    selectedGood &&
    !reasonFor(selectedGood.priceBronze, bulkCount) &&
    Number.isSafeInteger(bulkCount) &&
    bulkCount > 0
  ) {
    try {
      const draft = structuredClone(c);
      buyItem(
        draft,
        selectedGood.id,
        bulkCount,
        creation ? "self" : destination,
      );
      const next = movement(draft),
        carrier = carrierLoads(draft).find((x) => x.id === destination);
      projected =
        `После покупки: при себе ${next.load}/${next.capacity}` +
        (carrier
          ? ` · ${carrier.name} ${carrier.load}/${carrier.capacity}`
          : "");
    } catch {
      /* The purchase command validates the input. */
    }
  }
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
          </button>{" "}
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
      {(!capitalReady ||
        (creation && c.generation.manual && !c.generation.capitalRoll)) && (
        <div className="capital-callout">
          <p>
            {c.generation.manual
              ? "Капитал можно ввести в кошельке или определить броском. Введённые деньги уже доступны для закупки."
              : "Определите начальный капитал перед закупкой снаряжения."}
          </p>
          <button
            className="primary"
            onClick={() => change((d) => rollCapital(d))}
          >
            Определить начальный капитал
          </button>
          {inheritanceMoney(c) > 0 && (
            <p className="hint">
              Наследство уже учтено: {formatMoney(inheritanceMoney(c))}.
            </p>
          )}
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
      </div>
      {creation && (
        <details className="purchase-history">
          <summary>Капитал и история закупки</summary>
          <p>
            Капитал:{" "}
            {c.generation.capitalRoll
              ? formatMoney(sum(c.generation.capitalRoll) * 1000)
              : c.generation.manual
                ? "введён вручную"
                : "не определён"}{" "}
            · Наследство: {formatMoney(inheritanceMoney(c))} · Потрачено:{" "}
            {formatMoney(sum(c.items.map((x) => x.paidBronze)))}
          </p>
          {receipts.map((r) => (
            <div className="purchase-row" key={r.id}>
              <span>
                {r.parts[0].name} · {packText(r.packs)} ·{" "}
                {formatMoney(r.paidBronze)}
                {r.reason && <small>{r.reason}</small>}
              </span>
              <button
                aria-label={`Отменить покупку: ${r.parts[0].name}`}
                disabled={!!r.reason}
                title={r.reason || undefined}
                onClick={() => change((d) => returnPurchase(d, r.id))}
              >
                Отменить покупку
              </button>
            </div>
          ))}
        </details>
      )}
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
        {[
          ...new Set(
            catalogs.gear
              .filter((x) => !creation || x.category !== "service")
              .map((x) => x.category),
          ),
        ].map((id) => (
          <button
            key={id}
            aria-pressed={category === id}
            onClick={() => setCategory(id)}
          >
            {categoryNames[id] ?? id}
          </button>
        ))}
      </div>
      <div className="shop-filters">
        {masteryFilterApplies(category) && (
          <Check
            label="Только освоенное оружие"
            value={masteredOnly}
            onChange={setMasteredOnly}
          />
        )}
        <Check
          label="Только доступное по средствам"
          value={affordableOnly}
          onChange={setAffordableOnly}
        />
      </div>
      <div className="shop-list">
        {goods.map((g) => {
          const history = receipts.filter((r) => r.parts[0].catalogId === g.id),
            packs = Math.round(sum(history.map((r) => r.packs)) * 1e8) / 1e8,
            reversible = [...history].reverse().find((r) => !r.packReason),
            undoReason = reversible
              ? ""
              : history.find((r) => !r.reason)?.packReason ||
                history.at(-1)?.packReason ||
                "Начальных покупок этого товара нет",
            trained = education.weaponModifiers[g.training ?? ""] ?? -1,
            heavy =
              ["armor", "shield", "weapon"].includes(g.category) &&
              (g.grade ?? 0) > strengthCategory(scores(c).strength),
            buyReason = reasonFor(g.priceBronze),
            open = expanded === g.id;
          return (
            <article className="shop-row" key={g.id} data-good={g.id}>
              <h3>
                <button
                  className="shop-item-title"
                  aria-label={`Подробнее: ${g.name}`}
                  aria-expanded={open}
                  aria-controls={`good-${g.id}`}
                  onClick={() => setExpanded(open ? "" : g.id)}
                >
                  {g.name} <span aria-hidden="true">{open ? "▾" : "▸"}</span>
                </button>
              </h3>
              <b className="shop-price">
                {g.priceBronze === null
                  ? "Цена Рефери"
                  : formatMoney(g.priceBronze)}
              </b>
              <div className="shop-meta">
                <span>
                  Нагрузка {g.load === null ? "по условиям перевозки" : g.load}
                </span>
                {g.category === "weapon" && (
                  <span className={trained === 1 ? "positive" : ""}>
                    {proficiencyLabel(trained)}
                  </span>
                )}
                {heavy && (
                  <span className="danger">Требования Силы не выполнены</span>
                )}
              </div>
              <div
                className="shop-counter"
                role="group"
                aria-label={`Закупка: ${g.name}`}
              >
                {creation && (
                  <button
                    className="qty-button"
                    aria-label={`Отменить один комплект: ${g.name}`}
                    disabled={!reversible}
                    title={undoReason || "Отменить один начальный комплект"}
                    onClick={() =>
                      change((d) => undoPurchasePack(d, reversible!.id))
                    }
                  >
                    −
                  </button>
                )}
                <button
                  className="shop-count"
                  aria-label={`Массовая закупка: ${g.name}`}
                  title={`Куплено: ${packText(packs)}. Нажмите для массовой закупки`}
                  onClick={() => {
                    setBulk(g.id);
                    setBulkCount(1);
                  }}
                >
                  {packs}
                </button>
                <button
                  className="qty-button"
                  aria-label={`Купить ${g.name}`}
                  disabled={!!buyReason}
                  title={buyReason || "Купить один комплект"}
                  onClick={() => purchase(g.id)}
                >
                  +
                </button>
              </div>
              {creation && !reversible && history.some((r) => !r.reason) && (
                <small className="shop-description hint">{undoReason}</small>
              )}
              {open && (
                <div className="shop-description" id={`good-${g.id}`}>
                  <p>
                    {g.packSize > 1
                      ? `Один комплект: ${g.packSize} шт. · Куплено: ${packText(packs)} (${packs * g.packSize} шт.).`
                      : "Одно нажатие «+» — одна единица товара."}
                  </p>
                  {creation && undoReason && history.length > 0 && (
                    <p className="warning">{undoReason}</p>
                  )}
                  {capitalReady && buyReason && (
                    <p className="hint">{buyReason}.</p>
                  )}
                  <p>
                    {g.body ||
                      g.loadText ||
                      "Обычная вещь; применение зависит от обстоятельств."}
                  </p>
                  {heavy && (
                    <p className="danger">
                      {g.category === "armor"
                        ? "Скорость не быстрее половины."
                        : g.category === "shield"
                          ? "Защита этого щита неприменима."
                          : "Штраф к атаке; особые преимущества ограничены."}
                    </p>
                  )}
                  {g.ranges && <p>Дальность: {g.ranges.join(" / ")} м.</p>}
                  {!creation &&
                    destination === "self" &&
                    canEquip(makeItem(g.id)) && (
                      <button
                        disabled={!!buyReason}
                        onClick={() => purchase(g.id, 1, true)}
                      >
                        Купить и{" "}
                        {g.category === "weapon" ? "использовать" : "надеть"}
                      </button>
                    )}
                  <Rule
                    title="Первоисточник и полные свойства"
                    body={g.body || g.loadText || g.name}
                    line={g.line}
                  />
                </div>
              )}
            </article>
          );
        })}
      </div>
      {!goods.length && <p className="empty">Товаров по этому запросу нет.</p>}
      <p className="micro">
        «+» — оплачиваемая покупка{" "}
        {creation
          ? "· «−» отменяет один сохранный начальный комплект"
          : "· Продажа доступна отдельно в имуществе"}
        . Число — купленные комплекты; нажмите его для массовой закупки.
        Название раскрывает подробности.
      </p>
      {selectedGood && (
        <Modal
          title={`Закупка: ${selectedGood.name}`}
          close={() => setBulk("")}
        >
          <p>
            Один комплект: {selectedGood.packSize} шт. ·{" "}
            {selectedGood.priceBronze === null
              ? "Цена Рефери"
              : formatMoney(selectedGood.priceBronze)}
            .
          </p>
          <Num
            label={`Количество комплектов: ${selectedGood.name}`}
            value={bulkCount}
            min={1}
            max={1000}
            onChange={setBulkCount}
          />
          <p>
            Всего:{" "}
            {selectedGood.priceBronze === null
              ? "Цена Рефери"
              : formatMoney(selectedGood.priceBronze * bulkCount)}{" "}
            · {selectedGood.packSize * bulkCount} шт.
          </p>
          {reasonFor(selectedGood.priceBronze, bulkCount) && (
            <p className="hint">
              {reasonFor(selectedGood.priceBronze, bulkCount)}.
            </p>
          )}
          {projected && <p className="purchase-preview">{projected}</p>}
          <button
            className="primary"
            disabled={
              !!reasonFor(selectedGood.priceBronze, bulkCount) ||
              !Number.isSafeInteger(bulkCount) ||
              bulkCount < 1 ||
              bulkCount > 1000
            }
            onClick={() => {
              purchase(selectedGood.id, bulkCount);
              setBulk("");
            }}
          >
            Купить комплекты
          </button>
        </Modal>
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
