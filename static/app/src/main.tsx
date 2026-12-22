import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@atlaskit/css-reset";
import "./styles.css";
import { host } from "./lib/bridge";
import { RouterProvider, useRouter } from "./lib/router";
import { Home } from "./routes/Home";
import { ImportScript } from "./routes/ImportScript";
import { ProductionPage } from "./routes/Production";

function App() {
  const { parts } = useRouter();
  const [area, productionId, ...rest] = parts;
  if (area === "import") return <ImportScript />;
  if (area === "p" && productionId) return <ProductionPage key={productionId} productionId={productionId} parts={rest} />;
  return <Home />;
}

async function start(): Promise<void> {
  await host.enableTheme();
  const history = await host.history();
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<StrictMode><RouterProvider history={history}><App /></RouterProvider></StrictMode>);
}

void start();
