import { createRoot } from "react-dom/client";
import "@fontsource/gentium-book-plus/cyrillic-400.css";
import "@fontsource/gentium-book-plus/cyrillic-700.css";
import "@fontsource/gentium-book-plus/latin-400.css";
import "@fontsource/gentium-book-plus/latin-700.css";
import "@fontsource/averia-serif-libre/latin-400.css";
import "@fontsource/aladin/latin-400.css";
import "@fontsource/noto-sans-runic/runic-400.css";
import "./ui/style.css";
import { App } from "./ui/App";

createRoot(document.getElementById("root")!).render(<App />);
