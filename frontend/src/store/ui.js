import { createSlice } from "@reduxjs/toolkit";

function loadTheme() {
  try {
    const saved = globalThis.localStorage?.getItem("starkbid-theme");
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Continue with the system setting when storage is unavailable.
  }
  return globalThis.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
}

const ui = createSlice({
  name: "ui",
  initialState: () => ({ theme: loadTheme(), sessionExpired: false, signedOut: false }),
  reducers: {
    toggleTheme(state) { state.theme = state.theme === "light" ? "dark" : "light"; },
    setSessionExpired(state, action) { state.sessionExpired = action.payload; },
    setSignedOut(state, action) { state.signedOut = action.payload; },
  },
});
export const { toggleTheme, setSessionExpired, setSignedOut } = ui.actions;
export default ui.reducer;
