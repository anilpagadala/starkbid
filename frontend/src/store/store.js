import { configureStore } from "@reduxjs/toolkit";
import uiReducer from "./ui";

export function makeStore() {
  return configureStore({ devTools: import.meta.env.DEV, reducer: { ui: uiReducer } });
}

export const store = makeStore();
