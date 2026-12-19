import { catalogs } from "../../data";
import { creationStages, traitNames } from "../../model/character";
import { fmtDays, formatMoney, moneyValue } from "../../engine/core";
import { setCreationStage } from "../../engine/character";
import { educationResult, languageList } from "../../engine/education";
import { knownSpells } from "../../engine/magic";
import { scores } from "../../engine/equipment";
import { Section, type ScreenProps } from "../shared";

export function CreationReview({
  c,
  change,
  steps,
}: ScreenProps & { steps: string[] }) {
  const edu = educationResult(c);
  return (
    <Section title="Проверьте готового персонажа">
      <div className="toolbar">
        {steps.slice(0, 4).map((label, i) => (
          <button
            key={label}
            onClick={() =>
              change((d) => setCreationStage(d, creationStages[i]))
            }
          >
            Изменить: {label}
          </button>
        ))}
      </div>
      <dl className="review">
        <dt>Черты</dt>
        <dd>
          {Object.entries(scores(c))
            .map(
              ([key, v]) =>
                `${traitNames[key as keyof typeof traitNames]} ${v}`,
            )
            .join(" · ")}
        </dd>
        <dt>Профессии и подготовка</dt>
        <dd>
          {edu.entries
            .map((x) => x.course.name + (x.complete ? "" : " (не завершено)"))
            .join("; ") || "Нет законченных курсов"}
        </dd>
        <dt>Образование</dt>
        <dd>
          Использовано: {fmtDays(edu.spent)}. Всего: {fmtDays(edu.budget.total)}
          . Остаток {fmtDays(Math.max(0, edu.remaining))} после завершения
          теряется.
          {edu.strengthTrainingDays > 0 && (
            <>
              {" "}
              В том числе повышение Силы:{" "}
              {(c.generation.strengthTraining?.levels ?? 0) > 0
                ? `+${c.generation.strengthTraining!.levels}`
                : ""}{" "}
              за {fmtDays(edu.strengthTrainingDays)}.
            </>
          )}
        </dd>
        <dt>Языки</dt>
        <dd>
          {languageList(c)
            .map((x) => x.name + (x.literate ? " (письмо)" : ""))
            .join(", ")}
        </dd>
        <dt>Магические формулы</dt>
        <dd>{knownSpells(c).length}</dd>
        <dt>Оружейная подготовка</dt>
        <dd>
          {Object.entries(edu.weaponModifiers)
            .map(
              ([key, v]) =>
                `${catalogs.courses.find((x) => x.weapon === key)?.name ?? key}: ${v > 0 ? "+" : ""}${v}`,
            )
            .join("; ") || "Без подготовки: −1"}
        </dd>
        <dt>Имущество</dt>
        <dd>
          {c.items
            .filter((x) => x.status === "owned")
            .map((x) => `${x.name} ×${x.quantity}`)
            .join("; ") || "Нет"}
        </dd>
        <dt>Остаток денег</dt>
        <dd>{formatMoney(moneyValue(c.money))}</dd>
      </dl>
    </Section>
  );
}
