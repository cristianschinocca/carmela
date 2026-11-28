import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionProvider } from "./motion";
import "./styles/base.css";
import "./styles/shadcn.css";
import "./styles/products.css";
import "./styles/team.css";
import "./styles/workspace.css";
import "./styles/public-menu.css";
import "./styles/cash.css";
import "./styles/dialogs.css";
import "./styles/refinements.css";
import "./styles/stock.css";
import "./pos/table-pos.css";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 5 * 60_000 } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionProvider>
        <App />
      </MotionProvider>
    </QueryClientProvider>
  </StrictMode>,
);
