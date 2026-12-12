import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

export const isTauri = "__TAURI_INTERNALS__" in window;

const STORAGE_KEY = "paperdesk.notes.v1";
const SETTINGS_KEY = "paperdesk.settings.v1";
const SAVE_DELAY_MS = 250;

export const store = {
  notes: [],
  settings: normalizeSettings({}),
  locked: false,
  mediaDir: ""
};

const listeners = new Set();
const timers = new Map();
const windowLabel = isTauri ? getCurrentWindow().label : "main";
let reportError = error => console.error(error);

function normalizeSettings(settings) {
  return {
    pinHash: settings?.pinHash || "",
    categories: Array.isArray(settings?.categories) ? settings.categories : [],
    removedCategories: Array.isArray(settings?.removedCategories) ? settings.removedCategories : [],
    theme: typeof settings?.theme === "string" ? settings.theme : "paper",
    defaultStyle: typeof settings?.defaultStyle === "string" ? settings.defaultStyle : "classic",
    defaultColor: typeof settings?.defaultColor === "string" ? settings.defaultColor : "",
    guideSeen: Boolean(settings?.guideSeen)
  };
}

export function onStoreChange(listener) {
  listeners.add(listener);
}

export function onStoreError(handler) {
  reportError = handler;
}

function notify(kind, detail) {
  listeners.forEach(listener => listener(kind, detail));
}

function readLocal() {
  try {
    return {
      notes: JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"),
      settings: JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}")
    };
  } catch {
    return { notes: [], settings: {} };
  }
}

function writeLocal() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store.notes));
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(store.settings));
  } catch (error) {
    reportError(error);
  }
}

function applyState(state) {
  store.notes = Array.isArray(state.notes) ? state.notes : [];
  store.settings = normalizeSettings(state.settings);
  store.locked = Boolean(state.locked);
  store.mediaDir = state.mediaDir || "";
}

// Keep the existing object so open editors that hold a reference stay in sync.
function mergeNote(note) {
  const existing = store.notes.find(item => item.id === note.id);
  if (!existing) {
    store.notes.unshift(note);
    return;
  }
  for (const key of Object.keys(existing)) {
    if (!(key in note)) delete existing[key];
  }
  Object.assign(existing, note);
}

export async function initStore({ migrate = false } = {}) {
  if (!isTauri) {
    const data = readLocal();
    applyState({ ...data, locked: Boolean(data.settings?.pinHash) });
    return;
  }
  let state = await invoke("get_state");
  if (migrate && state.fresh) {
    const legacy = readLocal();
    if (Array.isArray(legacy.notes) && legacy.notes.length) {
      const settings = normalizeSettings(legacy.settings);
      await invoke("replace_state", { notes: legacy.notes, settings, locked: Boolean(settings.pinHash) });
      state = await invoke("get_state");
    }
  }
  applyState(state);
  await listen("note-updated", ({ payload }) => {
    if (payload.source === windowLabel) return;
    mergeNote(payload.note);
    notify("note", payload.note.id);
  });
  await listen("note-deleted", ({ payload }) => {
    store.notes = store.notes.filter(note => note.id !== payload.id);
    notify("deleted", payload.id);
  });
  await listen("settings-updated", ({ payload }) => {
    if (payload.source === windowLabel) return;
    store.settings = normalizeSettings(payload.settings);
    notify("settings");
  });
  await listen("state-replaced", async () => {
    applyState({ ...(await invoke("get_state")) });
    notify("replaced");
  });
  await listen("lock-changed", ({ payload }) => {
    store.locked = payload.locked;
    notify("lock");
  });
}

function pushNote(note) {
  return invoke("upsert_note", { note }).catch(reportError);
}

export function saveNote(note, { immediate = false } = {}) {
  if (!isTauri) {
    writeLocal();
    return Promise.resolve();
  }
  clearTimeout(timers.get(note.id));
  timers.delete(note.id);
  if (immediate) return pushNote(note);
  timers.set(note.id, setTimeout(() => {
    timers.delete(note.id);
    pushNote(note);
  }, SAVE_DELAY_MS));
  return Promise.resolve();
}

export function flushSaves() {
  for (const [id, timer] of timers) {
    clearTimeout(timer);
    const note = store.notes.find(item => item.id === id);
    if (note) pushNote(note);
  }
  timers.clear();
}

export function addNote(note) {
  store.notes.unshift(note);
  return saveNote(note, { immediate: true });
}

export async function removeNote(id) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  store.notes = store.notes.filter(note => note.id !== id);
  if (isTauri) {
    await invoke("delete_note", { id }).catch(reportError);
  } else {
    writeLocal();
  }
}

export async function saveSettings() {
  if (isTauri) {
    await invoke("set_settings", { settings: store.settings }).catch(reportError);
  } else {
    writeLocal();
  }
}

export async function replaceLocalState(notes, settings) {
  store.notes = notes;
  store.settings = normalizeSettings(settings);
  store.locked = false;
  writeLocal();
}

export async function setLocked(locked) {
  store.locked = locked;
  if (isTauri) await invoke("set_locked", { locked }).catch(reportError);
}

export function call(command, args) {
  if (!isTauri) return Promise.reject(new Error("此功能僅在桌面版可用"));
  return invoke(command, args);
}

window.addEventListener("beforeunload", flushSaves);
