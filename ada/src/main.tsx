import { createRoot } from "react-dom/client";
import "./styles/app.css";
import { App } from "./ui/App";

const root = document.getElementById("root");
if (!root) throw new Error("#root bulunamadı");
createRoot(root).render(<App />);
