import { currentMonitor, getCurrentWindow, PhysicalPosition, primaryMonitor } from "@tauri-apps/api/window";
import { call, isTauri, onStoreChange, saveNote, store } from "./store.js";
import { escapeHtml, noteTitle, plainText } from "./ui.js";
import { icon } from "./icons.js";
import { applyNoteLook } from "./themes.js";

const SNOOZE_MS = 10 * 60 * 1000;
const MARGIN = 16;
const STACK_GAP = 12;
const TASKBAR_FALLBACK = 48;

const app = document.querySelector("#app");
const win = isTauri ? getCurrentWindow() : null;

function chime() {
  try {
    const context = new AudioContext();
    [0, 0.24].forEach(offset => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime + offset;
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.2, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.22);
    });
    setTimeout(() => context.close(), 1000);
  } catch {
    // Sound is optional; the popup itself is the reminder.
  }
}

async function placeBottomRight(index) {
  const monitor = (await primaryMonitor()) || (await currentMonitor());
  if (!monitor) return;
  const scale = monitor.scaleFactor;
  const area = monitor.workArea || {
    position: monitor.position,
    size: { width: monitor.size.width, height: monitor.size.height - Math.round(TASKBAR_FALLBACK * scale) }
  };
  const size = await win.innerSize();
  const margin = Math.round(MARGIN * scale);
  const x = area.position.x + area.size.width - size.width - margin;
  const y = area.position.y + area.size.height - margin - (size.height + Math.round(STACK_GAP * scale)) * (index + 1) + Math.round(STACK_GAP * scale);
  await win.setPosition(new PhysicalPosition(x, Math.max(area.position.y, y)));
}

function render(note) {
  // The popup stays opaque so it is readable even for very transparent notes.
  applyNoteLook(document.body, { ...note, opacity: 1 });
  const locked = store.locked;
  const firedAt = new Date().toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" });
  const title = locked ? "PaperDesk 提醒" : noteTitle(note, "便條提醒");
  const body = locked
    ? "解鎖後查看內容"
    : note.title?.trim()
      ? plainText(note.text, "到了提醒時間")
      : (note.todos || []).filter(todo => !todo.done && todo.text).map(todo => `☐ ${todo.text}`).join("　") || "到了提醒時間";
  app.innerHTML = `
    <div class="reminder-pop">
      <div class="reminder-head"><span class="reminder-badge">${icon("bell", 14)}提醒</span><span>${escapeHtml(firedAt)}</span></div>
      <strong>${escapeHtml(title)}</strong>
      <p>${escapeHtml(body)}</p>
      <div class="reminder-actions">
        <button id="rmDone">${icon("check", 15)}完成</button>
        <button id="rmSnooze">${icon("clock", 15)}10 分鐘後</button>
        <button id="rmOpen" class="primary">${locked ? `${icon("unlock", 15)}解鎖` : `${icon("note", 15)}開啟便條`}</button>
      </div>
    </div>
  `;
  app.querySelector(".reminder-pop").addEventListener("mousedown", event => {
    if (event.button === 0 && !event.target.closest("button")) win.startDragging();
  });
  app.querySelector("#rmDone").addEventListener("click", () => win.close());
  app.querySelector("#rmSnooze").addEventListener("click", async () => {
    note.snoozeAt = Date.now() + SNOOZE_MS;
    await saveNote(note, { immediate: true });
    await win.close();
  });
  app.querySelector("#rmOpen").addEventListener("click", async () => {
    if (store.locked) {
      await call("show_main_window");
    } else {
      note.desk = { ...(note.desk || {}), open: true };
      await saveNote(note, { immediate: true });
      await call("open_note_window", { id: note.id });
    }
    await win.close();
  });
}

export async function startReminder({ id, index = 0 }) {
  const note = store.notes.find(item => item.id === id);
  if (!note) {
    await win.close();
    return;
  }
  onStoreChange((kind, detail) => {
    if (kind === "lock") render(note);
    if ((kind === "deleted" && detail === id) || kind === "replaced") win.close();
  });
  render(note);
  await placeBottomRight(index);
  await win.show();
  chime();
}
