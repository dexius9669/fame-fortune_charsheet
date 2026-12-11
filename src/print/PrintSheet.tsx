import { groupNames, spellById } from "../data";
import {
  origins,
  traits,
  traitNames,
  type Character,
} from "../model/character";
import {
  fmtDays,
  formatMoney,
  modifiers,
  plus,
  woundLimit,
} from "../engine/core";
import {
  carrierLoads,
  containerType,
  containerCount,
  containerCapacity,
  inventoryLoad,
  itemDefinition,
  defense,
  healthStatus,
  movement,
  owned,
  scores,
} from "../engine/equipment";
import { attackProfile } from "../engine/combat";
import { educationResult, languageList } from "../engine/education";
import { arts, knownSpells, strainLimit } from "../engine/magic";
import { Markdown } from "../ui/shared";
import { studyTopic, trainingName } from "../presentation/education";
import { ageText, hexText, numberText, metalCoinText } from "../ui/text";

export function PrintSheet({ c, compact }: { c: Character; compact: boolean }) {
  const pace = movement(c),
    state = modifiers(c),
    known = knownSpells(c),
    education = educationResult(c),
    t = scores(c),
    protection = defense(c);
  return (
    <article className="print-sheet" aria-label="Печатная версия листа">
      <header>
        <p className="print-kicker">
          Поиски Славы и Удачи · 3.3.15 · {compact ? "Компактный" : "Полный"}{" "}
          лист
        </p>
        <h1>{c.identity.name || "Без имени"}</h1>
        <p>
          {c.identity.player && "Игрок: " + c.identity.player + " · "}
          {ageText(c.age)} · {c.identity.people} ·{" "}
          {origins[c.generation.origin].name} происхождение
        </p>
        <p>
          {c.identity.community} {c.identity.originPlace}
        </p>
      </header>
      <section className="print-core">
        <table className="print-traits">
          <thead>
            <tr>
              {traits.map((x) => (
                <th key={x}>{traitNames[x]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {traits.map((x) => (
                <td key={x}>{t[x]}</td>
              ))}
            </tr>
          </tbody>
        </table>
        <div className="print-stats">
          <p>
            <b>
              Ранения {numberText(c.vitals.wounds)} / {woundLimit(c)}
            </b>
            <br />
            {healthStatus(c)} · Физические действия {plus(state.physical)}
          </p>
          <p>
            <b>
              Нагрузка {pace.load} / {pace.capacity}
            </b>
            <br />
            {pace.name} · Движение {pace.round} м/раунд
          </p>
          {arts(c).length > 0 && (
            <p>
              <b>
                Напряжение {c.magic.strain} / {strainLimit(c)}
              </b>
              <br />
              {c.magic.path === "light"
                ? "Свет"
                : c.magic.path === "dark"
                  ? "Тьма"
                  : c.magic.path === "independent"
                    ? "Независимый путь"
                    : "Путь не определён"}
            </p>
          )}
        </div>
        <p>
          БА на 8+; БЗ на 9+. Обычная защита в ближнем бою:{" "}
          {protection.right ? plus(protection.modifier) : "нет применимого БЗ"}.
          М и магические прибавки к спасброску: {plus(protection.magicSave)}.
        </p>
        <p>
          Монеты: {metalCoinText(c.money.gold, "gold")};{" "}
          {metalCoinText(c.money.silver, "silver")};{" "}
          {metalCoinText(c.money.bronze, "bronze")}. Бег:{" "}
          {pace.run === null ? "невозможен" : pace.run + " м/раунд"}. Закрытый
          шлем: {c.combat.closedHelmet ? "да" : "нет"}.
        </p>
        {c.vitals.conditions
          .filter((x) => x.active)
          .map((x) => (
            <p key={x.id}>
              <b>{x.name}.</b> {x.notes}
            </p>
          ))}
      </section>
      <h2>Оружие</h2>
      <table>
        <thead>
          <tr>
            <th>Оружие</th>
            <th>БА</th>
            <th>Ранения</th>
            <th>Свойства</th>
          </tr>
        </thead>
        <tbody>
          {owned(c)
            .filter((x) => itemDefinition(x).category === "weapon")
            .map((x) => {
              const p = attackProfile(c, x),
                d = itemDefinition(x);
              return (
                <tr key={x.id}>
                  <td>
                    {x.name}
                    {x.primary ? " (основное)" : ""}
                  </td>
                  <td>{plus(p.modifier)}</td>
                  <td>{p.wounds || "приём"}</td>
                  <td>
                    {d.body} {d.ranges?.join(" / ")} {x.magic.gift}{" "}
                    {x.magic.ban}
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
      <h2>Образование и языки</h2>
      {education.entries.map((x) => (
        <p key={x.entry.id}>
          <b>
            {x.course.name}
            {studyTopic(x.entry) ? " (" + studyTopic(x.entry) + ")" : ""}.
          </b>{" "}
          {x.complete
            ? `Освоено · ${fmtDays(x.plan.days)}`
            : `Пройдено: ${fmtDays(x.progress)}. Полный срок: ${fmtDays(x.plan.days)}. Осталось: ${fmtDays(Math.max(0, x.plan.days - x.progress))}`}
          {!compact && x.entry.notes ? " · " + x.entry.notes : ""}
        </p>
      ))}
      <p>
        {[...education.known]
          .filter(
            (x) => !x.startsWith("language:") && !x.startsWith("literacy:"),
          )
          .map(trainingName)
          .join(" · ")}
      </p>
      <p>
        {languageList(c)
          .map((x) => x.name + (x.literate ? " (речь и письмо)" : " (устно)"))
          .join("; ")}
        .
      </p>
      <h2>Имущество</h2>
      <table>
        <thead>
          <tr>
            <th>Предмет</th>
            <th>Кол.</th>
            <th>Место</th>
            <th>Примечание</th>
          </tr>
        </thead>
        <tbody>
          {owned(c)
            .filter(
              (x) =>
                !["animal", "transport", "service"].includes(
                  itemDefinition(x).category,
                ),
            )
            .filter((x) => !compact || x.location === "self")
            .map((x) => (
              <tr key={x.id}>
                <td>{x.name}</td>
                <td>{x.quantity}</td>
                <td>
                  {x.location === "self"
                    ? "При себе"
                    : x.location === "stashed"
                      ? "Хранится"
                      : c.companions.find((y) => y.id === x.location)?.name}
                </td>
                <td>
                  {x.magic.enchanted
                    ? `Зачарован. Б ${x.magic.B}, М ${x.magic.M}. `
                    : ""}
                  {x.primary
                    ? "Основное оружие. "
                    : x.equipped && x.location === "self"
                      ? "Надето / используется. "
                      : ""}
                  {containerType(x)
                    ? `Содержимое ${containerCount(c, x.id)}/${containerCapacity(x)}. `
                    : ""}
                  {x.containerId
                    ? `В ёмкости: ${c.items.find((y) => y.id === x.containerId)?.name}. Нагрузка включена в ёмкость. `
                    : `Нагрузка${(inventoryLoad(c, x.location).details.find((y) => y.ids.includes(x.id))?.ids.length ?? 0) > 1 && !containerType(x) ? " группы" : ""}: ${inventoryLoad(c, x.location).details.find((y) => y.ids.includes(x.id))?.load ?? 0}. `}
                  {x.magic.gift} {x.notes}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      {(c.coinPiles ?? []).map((pile) => (
        <p key={pile.id}>
          Монеты ·{" "}
          {pile.location === "self"
            ? "При себе"
            : pile.location === "stashed"
              ? "Хранилище"
              : c.companions.find((x) => x.id === pile.location)?.name}
          : {pile.coins.gold} зол., {pile.coins.silver} сер.,{" "}
          {pile.coins.bronze} бронз.
        </p>
      ))}
      {c.companions.length > 0 && (
        <>
          <h2>Спутники и транспорт</h2>
          {carrierLoads(c).map((x) => (
            <p key={x.id}>
              <b>{x.name}</b> · груз {x.load}/{x.capacity}; скорость{" "}
              {hexText(x.actualSpeed)} в день;{" "}
              {x.present ? "сопровождает" : "вне отряда"}; корм {x.feed}, вода{" "}
              {x.water}. {x.notes}
            </p>
          ))}
        </>
      )}
      {known.length > 0 && (
        <>
          <h2>Чары, Песни и Руны</h2>
          {known.map((id) => {
            const s = spellById[id];
            return (
              <section className="print-formula" key={id}>
                <h3>
                  {s.name} · {groupNames[s.group]} ·{" "}
                  {s.modes.map((x) => x.cost).join("/")}
                </h3>
                {compact ? (
                  <p>
                    {s.distance}; {s.duration}.
                  </p>
                ) : (
                  <Markdown>{s.body}</Markdown>
                )}
              </section>
            );
          })}
        </>
      )}
      {!compact && owned(c).some((x) => x.magic.enchanted) && (
        <>
          <h2>Магические предметы</h2>
          {owned(c)
            .filter((x) => x.magic.enchanted)
            .map((x) => (
              <section key={x.id}>
                <h3>{x.name}</h3>
                <Markdown>{x.magic.notes}</Markdown>
              </section>
            ))}
        </>
      )}
      <h2>Характер и предыстория</h2>
      <p>{c.identity.description}</p>
      <p>{c.identity.personality}</p>
      <p>{c.identity.background}</p>
      <p>
        <b>Слабость:</b> {c.identity.weakness}
      </p>
      {!compact &&
        c.records.map((x) => (
          <section key={x.id}>
            <h2>{x.name}</h2>
            <p>
              {x.status} · {x.description}
            </p>
            <p>{x.obligations}</p>
            <p>{x.reward}</p>
            <p>{x.result}</p>
          </section>
        ))}
      <p className="print-notes">{c.identity.notes}</p>
      {!compact &&
        c.magic.enchantments.map((x) => (
          <section key={x.id}>
            <h3>
              {x.name} · {x.pattern} · стоимость {x.cost}
            </h3>
            <p>{x.notes}</p>
          </section>
        ))}
      <footer>
        Автор правил: @pcspeoplestoo · CC BY-NC-SA 4.0 · fame-fortune_charsheet
        · {formatMoney(c.items.reduce((n, x) => n + x.paidBronze, 0))} потрачено
        на покупки
      </footer>
    </article>
  );
}
