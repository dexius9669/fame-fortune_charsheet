import type { ReactNode } from "react";
import { groupNames, type Spell } from "../data";
import type { Character } from "../model/character";
import {
  maintenanceCostNote,
  maintenanceReference,
  personalFormulaCosts,
  type PersonalFormulaMode,
} from "../engine/magic";
import { roundText } from "./text";
import { Rule } from "./shared";

function baseModesText(spell: Spell) {
  return spell.modes
    .map(
      (x) =>
        `${x.cost} Напр. · ${roundText(x.rounds)}${
          x.save ? ` · спасбросок ${x.save}+` : " · без спасброска"
        }`,
    )
    .join(" / ");
}

function personalModeText(m: PersonalFormulaMode) {
  const timing = `${roundText(m.rounds)}${
    m.save ? ` · спасбросок ${m.save}+` : " · без спасброска"
  }`;
  if (m.cost === null)
    return `${m.base} Напр. (недоступно на выбранном пути) · ${timing}`;
  const base =
    m.multiplier && m.multiplier !== 1
      ? ` (базовая ${m.base} × ${m.multiplier})`
      : "";
  return `${m.cost} Напр.${base} · ${timing}`;
}

export function FormulaCard({
  spell,
  c,
  personal = false,
  defaultOpen = false,
  badges,
  children,
}: {
  spell: Spell;
  c?: Character;
  personal?: boolean;
  defaultOpen?: boolean;
  badges?: ReactNode;
  children?: ReactNode;
}) {
  const support = maintenanceReference(spell);
  const modes = personal && c ? personalFormulaCosts(c, spell) : null;
  const note = personal && c ? maintenanceCostNote(c, spell) : "";
  const summary = modes
    ? modes.map(personalModeText).join(" / ")
    : `базовая: ${baseModesText(spell)}`;
  return (
    <details className="spell" open={defaultOpen}>
      <summary>
        <span>
          {spell.name}
          {badges}
        </span>
        <small>{summary}</small>
      </summary>
      <p className="micro">
        {groupNames[spell.group]} · {spell.distance} · {spell.duration}
      </p>
      {["rune:руна-кузнеца", "rune:руна-клинка"].includes(spell.id) && (
        <p className="hint">
          Временная прибавка +1 к спасброскам против Чар действует 24 часа.
          Учитывайте наибольшую прибавку от Рун или М. Сама по себе
          временная Руна не даёт БЗ против особого пробития.
        </p>
      )}
      {support && (
        <p className="hint">
          <b>Стоимость поддержания (справочно):</b> базовая стоимость —{" "}
          {support.replace(/\*\*/g, "")}
        </p>
      )}
      {note && <p className="hint">{note}</p>}
      <Rule title="Описание формулы" body={spell.body} />
      {children}
    </details>
  );
}
