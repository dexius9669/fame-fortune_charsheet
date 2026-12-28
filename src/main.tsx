import { createRoot } from "react-dom/client";
import "@fontsource/noto-serif/cyrillic-400.css";
import "@fontsource/noto-serif/cyrillic-700.css";
import "@fontsource/noto-serif/cyrillic-400-italic.css";
import "@fontsource/noto-serif/latin-400.css";
import "@fontsource/noto-serif/latin-700.css";
import "@fontsource/noto-serif/latin-400-italic.css";
import "@fontsource/noto-sans-runic/runic-400.css";
import "./ui/style.css";
import { App } from "./ui/App";
import { applyTheme, themeFromStorage } from "./ui/theme";

applyTheme(themeFromStorage());
createRoot(document.getElementById("root")!).render(<App />);
