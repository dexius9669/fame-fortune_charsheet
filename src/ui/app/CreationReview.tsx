import { traitNames } from "../../model/character";
import {
  ageDetermined,
  fmtDays,
  formatMoney,
  missingTraits,
  moneyValue,
  originDetermined,
} from "../../engine/core";
import { educationResult, languageList } from "../../engine/education";
import { movement, scores } from "../../engine/equipment";
import { Section, type ScreenProps } from "../shared";

export function CreationReview({ c }: ScreenProps) {
  const edu = educationResult(c);
  const pace = movement(c);
  const manual = c.generation.manual;
  const traitsReady = manual || missingTraits(c).length === 0;
  // The referee may pick an origin and roll only the age, so check both values.
  const originReady = originDetermined(c) && ageDetermined(c);
  const remaining = Math.max(0, edu.remaining);
  return (
    <Section title="Проверьте готового персонажа">
      <dl className="review">
        {traitsReady && (
          <>
            <dt>Черты</dt>
            <dd>
              {Object.entries(scores(c))
                .map(
                  ([key, v]) =>
                    `${traitNames[key as keyof typeof traitNames]} ${v}`,
                )
                .join(" · ")}
            </dd>
          </>
        )}
        {originReady && (
          <>
            <dt>Профессии и подготовка</dt>
            <dd>
              {edu.entries
                .map(
                  (x) =>
                    x.course.name + (x.complete ? "" : " (не завершено)"),
                )
                .join("; ") || "Нет законченных курсов"}
            </dd>
            <dt>Образование</dt>
            <dd>
              Использовано: {fmtDays(edu.spent)}. Всего:{" "}
              {fmtDays(edu.budget.total)}.
              {remaining > 0 && (
                <>
                  {" "}Остаток {fmtDays(remaining)} после завершения
                  теряется.
                </>
              )}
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
          </>
        )}
        {traitsReady && originReady && (
          <>
            <dt>Нагрузка</dt>
            <dd>
              {pace.load} / {pace.capacity} · {pace.name}
            </dd>
          </>
        )}
        <dt>Остаток денег</dt>
        <dd>{formatMoney(moneyValue(c.money))}</dd>
      </dl>
    </Section>
  );
}
