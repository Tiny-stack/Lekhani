import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./preview/katex.css";
import "./styles.css";
import "./view";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
