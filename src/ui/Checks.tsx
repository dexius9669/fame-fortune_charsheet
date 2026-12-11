import { catalogs } from "../data";
import type { Character } from "../model/character";
import { plus } from "../engine/core";
import {
  checkModifiers,
  moraleOutcome,
  sanityOutcome,
} from "../engine/checks";
import { Rule } from "./shared";

function source(title: string) {
  return catalogs.sections.find((x) => x.title === title && x.depth === 3);
}

export function Checks({ c }: { c: Character }) {
  const m = checkModifiers(c),
    save = source("Спасбросок"),
    morale = source("Мораль"),
    sanity = source("Рассудок");
  return (
    <details className="section details checks">
      <summary>Проверки</summary>
      <div className="reference-grid">
        <div>
          <h3>Спасбросок</h3>
          <p>
            Уклонение: 2к6 {plus(m.saveArmor)} (доспех). Яды и болезни: 2к6{" "}
            {m.saveHealth === null ? "определяет Рефери" : plus(m.saveHealth)}{" "}
            (Здоровье). Чары: 2к6 {plus(m.saveMagic)} (магия).
          </p>
          <p className="hint">
            Ситуативные поправки и выбор применяемой защиты определяет Рефери.
          </p>
          {save && (
            <Rule
              title="Правила спасброска"
              body={save.body}
              line={save.line}
            />
          )}
        </div>
        <div>
          <h3>Мораль</h3>
          <p>
            2к6 {plus(m.morale)} (Храбрость) + обстоятельства. Для отряда
            используется Храбрость командира; для одиночного Персонажа — своя.
          </p>
          <ul className="checks-outcomes">
            <li>
              <b>12+</b> — {moraleOutcome(12)}
            </li>
            <li>
              <b>10–11</b> — {moraleOutcome(10)}
            </li>
            <li>
              <b>7–9</b> — {moraleOutcome(7)}
            </li>
            <li>
              <b>5–6</b> — {moraleOutcome(5)}
            </li>
            <li>
              <b>4 и менее</b> — {moraleOutcome(4)}
            </li>
          </ul>
          {morale && (
            <Rule
              title="Правила Морали"
              body={morale.body}
              line={morale.line}
            />
          )}
        </div>
        <div>
          <h3>Рассудок</h3>
          <p>
            2к6 {plus(m.sanity)} (Храбрость) + обстоятельства.
          </p>
          <ul className="checks-outcomes">
            <li>
              <b>8+</b> — {sanityOutcome(8)}
            </li>
            <li>
              <b>7 и менее</b> — {sanityOutcome(7)}
            </li>
          </ul>
          <p className="hint">
            Форму Безумия и длительность определяет Рефери по правилам раздела.
          </p>
          {sanity && (
            <Rule
              title="Правила Рассудка"
              body={sanity.body}
              line={sanity.line}
            />
          )}
        </div>
      </div>
    </details>
  );
}
