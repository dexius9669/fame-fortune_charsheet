import { loadView } from "../engine/expedition";
import { magicDefinition } from "../engine/magic-items";
import { effectDurationText } from "../ui/MagicEffects";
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
  itemDefinition,
  defense,
  healthStatus,
  movement,
  owned,
  scores,
} from "../engine/equipment";
import { attackProfile } from "../engine/combat";
import { checkModifiers } from "../engine/checks";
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
    protection = defense(c),
    checks = checkModifiers(c);
  return (
    <article className="print-sheet" aria-label="Печатная версия листа">
      <header>
        <p className="print-kicker">
          Поиски Славы и Удачи · 3.3.16 · {compact ? "Компактный" : "Полный"}{" "}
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
        {!compact && (
          <p>
            Проверки: спасбросок — уклонение {plus(checks.saveArmor)}, яды и
            болезни{" "}
            {checks.saveHealth === null
              ? "определяет Рефери"
              : plus(checks.saveHealth)}
            , Чары {plus(checks.saveMagic)}. Мораль: 2к6 {plus(checks.morale)}{" "}
            (Храбрость). Рассудок: 2к6 {plus(checks.sanity)} (Храбрость).
          </p>
        )}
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
            .filter(
              (x) =>
                itemDefinition(x).category === "weapon" &&
                x.location === "self",
            )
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
                    {d.body}{" "}
                    {d.ranges
                      ? `${d.ranges.join(" / ")} м; средняя −1, предельная −2.`
                      : ""}{" "}
                    {x.magic.gift} {x.magic.ban}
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
                    : loadView(c, [x.id]).unknown
                      ? "Нагрузка не определена. "
                      : loadView(c, [x.id]).shared
                        ? `Нагрузка группы: ${loadView(c, [x.id]).groupLoad} (совместный расчёт). `
                        : `Нагрузка: ${loadView(c, [x.id]).load}. `}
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
                <Markdown>{magicDefinition(x)?.body || x.magic.notes}</Markdown>
              </section>
            ))}
        </>
      )}
      {c.magic.effects.some(
        (x) => x.durationKind && (x.active || x.status === "pending"),
      ) && (
        <>
          <h2>Действующие Чары и воздействия предметов</h2>
          {c.magic.effects
            .filter(
              (x) => x.durationKind && (x.active || x.status === "pending"),
            )
            .map((x) => (
              <p key={x.id}>
                <b>{x.name}</b> · {x.target} ·{" "}
                {x.status === "pending"
                  ? "Ожидает разрешения результата"
                  : effectDurationText(x)}
              </p>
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
