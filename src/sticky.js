import {
  availableMonitors, currentMonitor, getCurrentWindow, LogicalSize, PhysicalPosition, PhysicalSize
} from "@tauri-apps/api/window";
import { addNote, call, isTauri, onStoreChange, onStoreError, removeNote, saveNote, store } from "./store.js";
import { createNoteData, dialog, escapeHtml, isEmptyNote, noteTitle, toast } from "./ui.js";
import { bindToolbar, renderAudios, toolbarHtml } from "./editor-kit.js";
import { noteHtml, syncFromEditor } from "./richtext.js";
import { icon } from "./icons.js";
import { DEFAULT_STYLE, applyNoteVars, isNoteStyle } from "./themes.js";
import { openLookPopover } from "./color-picker.js";

// Logical pixels; converted with the monitor scale factor.
const TAB_WIDTH = 34;
const TAB_HEIGHT = 132;
const DEFAULT_WIDTH = 300;
const DEFAULT_HEIGHT = 340;
const EDGE_GAP = 12;
const SNAP_TOLERANCE = 6;
const RELEASE_DISTANCE = 40;
const MOVE_SETTLE_MS = 350;
const PROGRAMMATIC_MOVE_GUARD_MS = 800;
const LOOK_MIN_WIDTH = 300;
const LOOK_MIN_HEIGHT = 500;

const app = document.querySelector("#app");
const win = isTauri ? getCurrentWindow() : null;

let note;
// This window owns the note's desktop geometry; remote copies of it may be stale.
let desk;
let ignoreMovesUntil = 0;
let moveTimer;
let resizeTimer;
let showReminderRow = false;

const clamp = (value, min, max) => Math.max(min, Math.min(value, Math.max(min, max)));
const guardMoves = () => { ignoreMovesUntil = Date.now() + PROGRAMMATIC_MOVE_GUARD_MS; };

function persist(immediate = false) {
  note.desk = desk;
  note.updatedAt = Date.now();
  saveNote(note, { immediate });
}

function saveDesk() {
  note.desk = desk;
  saveNote(note);
}

async function isOnScreen(rect) {
  const monitors = await availableMonitors();
  return monitors.some(monitor =>
    rect.x + rect.w > monitor.position.x + 10 &&
    rect.x < monitor.position.x + monitor.size.width - 10 &&
    rect.y >= monitor.position.y - 10 &&
    rect.y < monitor.position.y + monitor.size.height - 20
  );
}

async function restoreGeometry() {
  await win.setAlwaysOnTop(Boolean(desk.onTop));
  if (Number.isFinite(desk.x) && Number.isFinite(desk.w) && await isOnScreen(desk)) {
    guardMoves();
    await win.setResizable(!desk.collapsed);
    await win.setSize(new PhysicalSize(desk.w, desk.h));
    await win.setPosition(new PhysicalPosition(desk.x, desk.y));
    return;
  }
  desk.collapsed = false;
  const scale = await win.scaleFactor();
  const position = await win.outerPosition();
  const offset = (store.notes.filter(item => item.desk?.open && item.id !== note.id).length % 6) * Math.round(28 * scale);
  guardMoves();
  await win.setPosition(new PhysicalPosition(position.x + offset, position.y + offset));
}

async function outerEdge(position, size) {
  const monitor = await currentMonitor();
  if (!monitor) return null;
  const monitors = await availableMonitors();
  const tolerance = SNAP_TOLERANCE * monitor.scaleFactor;
  const left = monitor.position.x;
  const right = left + monitor.size.width;
  const probeY = position.y + Math.min(size.height, 40 * monitor.scaleFactor) / 2;
  // Only screen edges with no neighbouring monitor collapse the note.
  const hasNeighbour = x => monitors.some(other =>
    x >= other.position.x && x < other.position.x + other.size.width &&
    probeY >= other.position.y && probeY < other.position.y + other.size.height
  );
  if (position.x <= left + tolerance && !hasNeighbour(left - 5)) return { side: "left", monitor };
  if (position.x + size.width >= right - tolerance && !hasNeighbour(right + 5)) return { side: "right", monitor };
  return null;
}

async function collapse({ side, monitor }, position, size) {
  const scale = monitor.scaleFactor;
  const width = Math.round(TAB_WIDTH * scale);
  const height = Math.round(TAB_HEIGHT * scale);
  const x = side === "left" ? monitor.position.x : monitor.position.x + monitor.size.width - width;
  const y = Math.round(clamp(position.y, monitor.position.y, monitor.position.y + monitor.size.height - height));
  Object.assign(desk, { collapsed: true, side, expanded: { w: size.width, h: size.height }, x, y, w: width, h: height });
  render();
  guardMoves();
  await win.setResizable(false);
  await win.setSize(new PhysicalSize(width, height));
  await win.setPosition(new PhysicalPosition(x, y));
  persist(true);
}

async function expand(dropPoint) {
  const monitor = await currentMonitor();
  const scale = monitor.scaleFactor;
  const size = desk.expanded || { w: Math.round(DEFAULT_WIDTH * scale), h: Math.round(DEFAULT_HEIGHT * scale) };
  const left = monitor.position.x;
  const right = left + monitor.size.width;
  const current = await win.outerPosition();
  const gap = Math.round(EDGE_GAP * scale);
  const preferredX = dropPoint ? dropPoint.x : desk.side === "left" ? left + gap : right - size.w - gap;
  const x = Math.round(clamp(preferredX, left + gap, right - size.w - gap));
  const y = Math.round(clamp(dropPoint ? dropPoint.y : current.y, monitor.position.y, monitor.position.y + monitor.size.height - size.h));
  Object.assign(desk, { collapsed: false, x, y, w: size.w, h: size.h });
  guardMoves();
  await win.setResizable(true);
  await win.setSize(new PhysicalSize(size.w, size.h));
  await win.setPosition(new PhysicalPosition(x, y));
  render();
  persist(true);
}

async function snapTabToEdge() {
  const monitor = await currentMonitor();
  const position = await win.outerPosition();
  const x = desk.side === "left" ? monitor.position.x : monitor.position.x + monitor.size.width - desk.w;
  const y = Math.round(clamp(position.y, monitor.position.y, monitor.position.y + monitor.size.height - desk.h));
  Object.assign(desk, { x, y });
  guardMoves();
  await win.setPosition(new PhysicalPosition(x, y));
  saveDesk();
}

async function onMoveSettled() {
  if (Date.now() < ignoreMovesUntil) return;
  const position = await win.outerPosition();
  const size = await win.innerSize();
  if (desk.collapsed) {
    const monitor = await currentMonitor();
    const left = monitor.position.x;
    const right = left + monitor.size.width;
    const distance = desk.side === "left" ? position.x - left : right - (position.x + size.width);
    if (distance > RELEASE_DISTANCE * monitor.scaleFactor) await expand({ x: position.x, y: position.y });
    else await snapTabToEdge();
    return;
  }
  const edge = await outerEdge(position, size);
  if (edge) {
    await collapse(edge, position, size);
    return;
  }
  Object.assign(desk, { x: position.x, y: position.y, w: size.width, h: size.height });
  saveDesk();
}

async function onResizeSettled() {
  if (Date.now() < ignoreMovesUntil || desk.collapsed) return;
  const size = await win.innerSize();
  Object.assign(desk, { w: size.width, h: size.height });
  saveDesk();
}

function startDragOnBackground(element) {
  element.addEventListener("mousedown", event => {
    if (event.button === 0 && !event.target.closest("button, input, select, label, .look-popover")) win.startDragging();
  });
}

function applyLook() {
  // Colour variables live on <body> (shared by tab, note and popovers); the paper style belongs to the note surface.
  applyNoteVars(document.body, note);
  const style = isNoteStyle(note.style) ? note.style : DEFAULT_STYLE;
  app.querySelectorAll(".sticky-skin").forEach(skin => { skin.dataset.noteStyle = style; });
}

function render() {
  if (desk.collapsed) {
    renderTab();
  } else if (store.locked) {
    renderLocked();
  } else {
    renderNote();
  }
  applyLook();
}

function renderTab() {
  const label = store.locked ? "" : [...noteTitle(note, "便條")].slice(0, 4).join("");
  app.innerHTML = `<div class="sticky-tab ${desk.side}" title="${escapeHtml(store.locked ? "已鎖定" : `${noteTitle(note, "便條")}（點一下展開）`)}">${store.locked ? icon("lock", 16) : `<span>${escapeHtml(label)}</span>`}</div>`;
  const tab = app.querySelector(".sticky-tab");
  let pressed = null;
  tab.addEventListener("mousedown", event => {
    if (event.button === 0) pressed = { x: event.screenX, y: event.screenY };
  });
  tab.addEventListener("mousemove", event => {
    if (pressed && Math.hypot(event.screenX - pressed.x, event.screenY - pressed.y) > 4) {
      pressed = null;
      win.startDragging();
    }
  });
  tab.addEventListener("mouseup", () => {
    if (!pressed) return;
    pressed = null;
    expand();
  });
}

function renderLocked() {
  app.innerHTML = `
    <div class="sticky sticky-skin sticky-locked">
      <i class="look-deco"></i>
      <span class="lock-mark">${icon("lock", 26, 2)}</span>
      <p>已鎖定</p>
      <button class="primary" id="unlock">${icon("unlock", 15)}開啟 PaperDesk 解鎖</button>
    </div>
  `;
  startDragOnBackground(app.querySelector(".sticky"));
  app.querySelector("#unlock").addEventListener("click", () => call("show_main_window"));
}

function renderNote() {
  const reminderVisible = showReminderRow || Boolean(note.reminder);
  app.innerHTML = `
    <div class="sticky sticky-skin">
      <i class="look-deco"></i>
      <header class="sticky-bar">
        <button id="stColor" data-look-trigger title="顏色與款式">${icon("palette", 16)}</button>
        <button id="stTop" class="${desk.onTop ? "active" : ""}" title="${desk.onTop ? "已置頂：點一下取消" : "視窗置頂（永遠在最上層）"}" aria-pressed="${Boolean(desk.onTop)}">${icon("pin", 16)}</button>
        <button id="stDelete" class="danger-hover" title="刪除這張便條">${icon("trash", 15)}</button>
        <div class="sticky-spacer"></div>
        <button id="stNew" title="新增便條 (Alt+N)">${icon("plus", 17)}</button>
        <button id="stHub" title="開啟便條管理">${icon("grid", 16)}</button>
        <button id="stClose" title="從桌面收起（便條仍保留在管理視窗）">${icon("x", 17)}</button>
      </header>
      <input id="stTitle" class="sticky-title" value="${escapeHtml(note.title)}" placeholder="標題" />
      <div class="sticky-reminder" ${reminderVisible ? "" : "hidden"}>
        ${icon("alarm", 15)}
        <input id="stReminder" type="datetime-local" value="${escapeHtml(note.reminder || "")}" />
        <select id="stRepeat" title="重複頻率">
          <option value="" ${!note.repeat ? "selected" : ""}>不重複</option>
          <option value="daily" ${note.repeat === "daily" ? "selected" : ""}>每天</option>
          <option value="weekly" ${note.repeat === "weekly" ? "selected" : ""}>每週</option>
        </select>
        <button id="stClearReminder" title="取消提醒">${icon("x", 14)}</button>
      </div>
      <div class="sticky-body">
        <div class="page sticky-page">
          <div id="stText" class="text-editor sticky-text" contenteditable="true" data-placeholder="寫點什麼…">${noteHtml(note)}</div>
        </div>
        <div id="stAudios"></div>
      </div>
      <footer class="sticky-tools">${toolbarHtml({ reminder: true })}</footer>
    </div>
  `;
  const sticky = app.querySelector(".sticky");
  const header = app.querySelector(".sticky-bar");
  const editor = app.querySelector("#stText");
  const audios = app.querySelector("#stAudios");
  const persistAll = (immediate = false) => {
    note.title = app.querySelector("#stTitle").value;
    syncFromEditor(note, editor);
    persist(immediate);
  };

  startDragOnBackground(header);
  renderAudios(audios, note, persistAll);
  bindToolbar(app.querySelector(".sticky-tools"), {
    editor,
    page: app.querySelector(".sticky-page"),
    host: sticky,
    note,
    persist: persistAll,
    audioContainer: audios,
    onReminder: () => {
      const row = app.querySelector(".sticky-reminder");
      row.hidden = !row.hidden;
      showReminderRow = !row.hidden;
      if (showReminderRow) app.querySelector("#stReminder").focus();
    }
  });
  editor.addEventListener("input", () => persistAll());
  app.querySelector("#stTitle").addEventListener("input", () => persistAll());
  app.querySelector("#stReminder").addEventListener("change", event => {
    note.reminder = event.target.value;
    persist(true);
  });
  app.querySelector("#stRepeat").addEventListener("change", event => {
    note.repeat = event.target.value;
    persist(true);
  });
  app.querySelector("#stClearReminder").addEventListener("click", () => {
    note.reminder = "";
    note.repeat = "";
    showReminderRow = false;
    persist(true);
    render();
  });

  let look = null;
  let sizeBeforeLook = null;
  app.querySelector("#stColor").addEventListener("click", async () => {
    if (look) {
      look.close();
      return;
    }
    // Give the colour panel room on small notes, then shrink back when it closes.
    if (window.innerHeight < LOOK_MIN_HEIGHT || window.innerWidth < LOOK_MIN_WIDTH) {
      sizeBeforeLook = await win.innerSize();
      guardMoves();
      await win.setSize(new LogicalSize(Math.max(window.innerWidth, LOOK_MIN_WIDTH), Math.max(window.innerHeight, LOOK_MIN_HEIGHT)));
    }
    look = openLookPopover(app.querySelector(".sticky"), note, final => {
      applyLook();
      persist(final);
    }, {
      onClose: async () => {
        look = null;
        if (!sizeBeforeLook) return;
        const size = sizeBeforeLook;
        sizeBeforeLook = null;
        guardMoves();
        await win.setSize(new PhysicalSize(size.width, size.height));
      }
    });
  });
  app.querySelector("#stTop").addEventListener("click", async () => {
    desk.onTop = !desk.onTop;
    await win.setAlwaysOnTop(desk.onTop);
    persist(true);
    const button = app.querySelector("#stTop");
    button.classList.toggle("active", desk.onTop);
    button.setAttribute("aria-pressed", String(desk.onTop));
    button.title = desk.onTop ? "已置頂：點一下取消" : "視窗置頂（永遠在最上層）";
  });
  app.querySelector("#stDelete").addEventListener("click", async () => {
    const confirmed = await dialog({ title: "刪除這張便條？", message: "刪除後無法復原。", confirmText: "刪除", danger: true });
    if (confirmed) await removeNote(note.id);
  });
  app.querySelector("#stNew").addEventListener("click", async () => {
    const created = createNoteData({ category: note.category || "工作", desk: true });
    await addNote(created);
    await call("open_note_window", { id: created.id });
  });
  app.querySelector("#stHub").addEventListener("click", () => call("show_main_window"));
  app.querySelector("#stClose").addEventListener("click", async () => {
    note.title = app.querySelector("#stTitle").value;
    syncFromEditor(note, editor);
    // A note closed without anything written in it is just discarded.
    if (isEmptyNote(note)) {
      await removeNote(note.id);
      return;
    }
    desk.open = false;
    note.desk = desk;
    await saveNote(note, { immediate: true });
    await call("close_note_window", { id: note.id });
  });
}

function onRemoteChange(kind, id) {
  if (kind === "deleted" && id === note.id) {
    win.close();
    return;
  }
  if (kind === "replaced") {
    win.close();
    return;
  }
  if (kind === "lock") {
    render();
    return;
  }
  if (kind !== "note" || id !== note.id) return;
  note.desk = desk;
  // Don't overwrite what the user is typing in this window; only refresh its look.
  if (document.hasFocus() && !desk.collapsed && !store.locked) {
    applyLook();
    return;
  }
  render();
}

export async function startSticky(id) {
  note = store.notes.find(item => item.id === id);
  if (!note) {
    await win.close();
    return;
  }
  desk = { ...(note.desk || {}), open: true };
  note.desk = desk;
  onStoreError(error => toast({ title: "儲存失敗", body: String(error?.message || error), tone: "error" }));
  onStoreChange(onRemoteChange);
  await restoreGeometry();
  render();
  await win.show();
  const isNew = isEmptyNote(note);
  if (isNew && !desk.collapsed && !store.locked) {
    await win.setFocus();
    app.querySelector("#stText")?.focus();
  }
  const position = await win.outerPosition();
  const size = await win.innerSize();
  if (!desk.collapsed) Object.assign(desk, { x: position.x, y: position.y, w: size.width, h: size.height });
  persist(true);
  await win.onMoved(() => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(onMoveSettled, MOVE_SETTLE_MS);
  });
  await win.onResized(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(onResizeSettled, MOVE_SETTLE_MS);
  });
}
