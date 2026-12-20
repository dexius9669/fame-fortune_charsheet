import type { Character } from "../model/character";
import { plus } from "../engine/core";
import { checkModifiers, moraleOutcome, sanityOutcome } from "../engine/checks";
import { activeSaveBonuses } from "../engine/magic-items";
import { activeNaturalMaterialEffects } from "../engine/natural-materials";

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
/** Одна строка на проверку: название, поправка и её источник. */
function protectionLine(row: ReturnType<typeof activeSaveBonuses>[number]) {
  const head = row.bonus === 0 ? row.label : `${row.label} ${plus(row.bonus)}`;
  return [head, row.immune ? "Невосприимчивость" : "", row.source]
    .filter((part) => part)
    .join(" · ");
}
/**
 * Памятка: только значения, действующие на самого Персонажа. Внешние
 * обстоятельства броска определяет Рефери, поэтому списков выбора и таблиц
 * исходов здесь нет.
 */
export function Checks({ c }: { c: Character }) {
  const m = checkModifiers(c);
  const protections = activeSaveBonuses(c);
  // «Против Чар» — обычная строка спасброска: источник показываем в ней же,
  // чтобы одна и та же прибавка не печаталась дважды.
  const charm = protections.find((row) => row.context === "magic");
  const special = protections.filter((row) => row.context !== "magic");
  const materials = activeNaturalMaterialEffects(c);
  const charmText = [
    plus(m.saveMagic),
    charm?.immune ? "Невосприимчивость" : "",
    charm?.source ?? "",
  ]
    .filter((part) => part)
    .join(" · ");
  return (
    <details className="section details checks">
      <summary>Проверки: спасброски, Мораль и Рассудок</summary>
      <div className="memo-grid">
        <section className="memo">
          <h3>Спасбросок</h3>
          <table className="memo-table memo-table--numeric">
            <thead>
              <tr>
                <th scope="col">Проверка</th>
                <th scope="col">Поправка</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Уклонение</td>
                <td>{plus(m.saveArmor)}</td>
              </tr>
              <tr>
                <td>Яды и болезни</td>
                <td>{m.saveHealth === null ? "Рефери" : plus(m.saveHealth)}</td>
              </tr>
              <tr data-save="magic">
                <td>Против Чар</td>
                <td>{charmText}</td>
              </tr>
            </tbody>
          </table>
          <p className="hint">
            Бросок 2к6 плюс поправка; обстоятельства определяет Рефери.
          </p>
          {special.length > 0 && (
            <>
              <h4>Особые защиты</h4>
              <ul>
                {special.map((row) => (
                  <li key={row.context} data-save={row.context}>
                    {protectionLine(row)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {materials.length > 0 && (
            <>
              <h4>Свойства природных материалов</h4>
              <ul>
                {materials.map((x) => (
                  <li key={x.id}>
                    <b>{x.name}</b>: {x.summary}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="memo">
          <h3>Мораль</h3>
          <p>
            Поправка Храбрости: <b className="no-wrap">{plus(m.morale)}</b>.
          </p>
          <p className="hint">
            {`2к6 плюс поправка; 4 и менее — ${lower(moraleOutcome(4))}.`}
          </p>
        </section>

        <section className="memo">
          <h3>Рассудок</h3>
          <p>
            Поправка Храбрости: <b className="no-wrap">{plus(m.sanity)}</b>.
          </p>
          <p className="hint">
            {`2к6 плюс поправка: 8 и выше — ${lower(sanityOutcome(8))}; 7 и менее — ${lower(sanityOutcome(7))}.`}
          </p>
        </section>
      </div>
    </details>
  );
}
