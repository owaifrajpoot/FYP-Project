import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, MemoryRouter } from "react-router";

import { App } from "./App";
import { DemoBanner } from "./components/DemoBanner";
import { ToastProvider } from "./components/Toast";
import { ApiError, IS_DEMO } from "./lib/api";
import "./index.css";

// The online demo runs inside a hosted, sandboxed page, so it keeps its route in memory instead of the URL.
const Router = IS_DEMO ? MemoryRouter : BrowserRouter;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Router>
          <App />
          {IS_DEMO && <DemoBanner />}
        </Router>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
