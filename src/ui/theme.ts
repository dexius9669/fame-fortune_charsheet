import { THEME_KEY } from "../storage";

export type Theme = "dark" | "light";
export const DEFAULT_THEME: Theme = "dark";
const DARK_META = "#0d0d0c";
const LIGHT_META = "#eeede8";

/** Сохранённый выбор темы; отсутствие или неизвестное значение — тёмная. */
export function themeFromStorage(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return DEFAULT_THEME;
  }
}

/** Применить тему к документу: data-theme, color-scheme через CSS и meta. */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta)
    meta.setAttribute("content", theme === "dark" ? DARK_META : LIGHT_META);
}

/** Запомнить выбор темы; ошибки хранилища не мешают переключению. */
export function saveTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Приватный режим или исчерпанная квота: тема действует до перезагрузки.
  }
}
