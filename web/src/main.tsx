import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { core } from "../app.js";
import { App } from "./App";

// データはスマホの中にあるので、電波がなくても止めない（networkMode）
const always = { networkMode: "always" as const, retry: false };
const client = new QueryClient({
  defaultOptions: { queries: { ...always, staleTime: Infinity }, mutations: always },
});
core.subscribe(() => client.invalidateQueries({ queryKey: ["appearances"] }));
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);
