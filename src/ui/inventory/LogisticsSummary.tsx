import { dailyRationText } from "../text";
import { dayText, waterskinText } from "../text";
import { type Character } from "../../model/character";
import { logistics, partyMovement } from "../../engine/equipment";
import { count, hexText } from "../text";

export function LogisticsSummary({ c }: { c: Character }) {
  const l = logistics(c),
    pace = partyMovement(c);
  return (
    <details className="section logistics-summary">
      <summary>
        Припасы и путь · пища: {dayText(l.consumers[0].foodDays)} · вода отряда{" "}
        {dayText(l.waterDays)}
      </summary>
      <p>
        Доступно: {dailyRationText(l.food)} · {waterskinText(l.water)} воды.
        Общая потребность воды: {waterskinText(l.waterRate)} в сутки.
      </p>
      <div className="logistics-consumers">
        {l.consumers.map((x) => (
          <div key={x.id}>
            <b>{x.name}</b>
            <span>
              {x.id === "self"
                ? `${dailyRationText(x.foodRate)}`
                : `${count(x.foodRate, "предмет", "предмета", "предметов")} корма`}{" "}
              в сутки · запас на{" "}
              {count(x.foodDays, "полный день", "полных дня", "полных дней")}
            </span>
            <span>
              Вода: {count(x.waterRate, "бурдюк", "бурдюка", "бурдюков")} в
              сутки
            </span>
          </div>
        ))}
      </div>
      <p>
        Вода общая:{" "}
        {count(l.waterDays, "полный день", "полных дня", "полных дней")} для
        всего отряда. Для одного Персонажа:{" "}
        {dayText(Math.floor(l.water / c.vitals.waterFactor))}, если всю воду
        выделить ему. Запас не считается одновременно выделенным каждому
        потребителю.
      </p>
      <p>
        Скорость отряда: {hexText(pace.day)} в день на открытой местности.{" "}
        {pace.restrictions.join(" ")}
      </p>
      <p className="micro">
        Припасы в лагере и у отсутствующих носильщиков недоступны. Корм не
        заменяется человеческими рационами. Расход и игровое время отмечает
        Игрок; выпас, источники и проходимость определяет Рефери.
      </p>
    </details>
  );
}
