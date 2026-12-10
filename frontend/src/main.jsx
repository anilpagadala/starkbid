import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { QueryClientProvider } from "@tanstack/react-query";
import "@fontsource-variable/manrope";
import "@fontsource-variable/inter";
import App from "./App.jsx";
import "./index.css";
import { store } from "@/store/store.js";
import { makeQueryClient } from "@/lib/queryClient";

createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <QueryClientProvider client={makeQueryClient()}><App /></QueryClientProvider>
  </Provider>
);
