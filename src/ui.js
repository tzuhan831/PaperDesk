import { convertFileSrc } from "@tauri-apps/api/core";
import { store, isTauri } from "./store.js";
import { DEFAULT_STYLE, isNoteStyle, normalizeHex } from "./themes.js";

export const colors = ["#fff1a8", "#ffd3c7", "#cce8ff", "#d8efc5", "#e5d7ff", "#ffffff"];
export const DEFAULT_CATEGORIES = ["工作", "生活", "靈感"];

const BLOCKED_TAGS = "script,style,iframe,object,embed,link,meta,base,form,input,button,textarea,select";
const MEDIA_NAME = /^[A-Za-z0-9-]{1,64}\.(webp|png|jpg|webm|ogg|m4a)$/;

export function uid() {
  return crypto.randomUUID();
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function pad(value) {
  return String(value).padStart(2, "0");
}

export function localDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toLocalInputValue(date) {
  return `${localDateKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatReminder(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(total / 60)}:${pad(total % 60)}`;
}

export function advanceReminder(value, repeat, now) {
  const date = new Date(value);
  const step = repeat === "weekly" ? 7 : 1;
  while (date.getTime() <= now) date.setDate(date.getDate() + step);
  return toLocalInputValue(date);
}

export function mediaUrl(entry) {
  if (entry?.file && MEDIA_NAME.test(entry.file) && isTauri && store.mediaDir) {
    return convertFileSrc(`${store.mediaDir}\\${entry.file}`);
  }
  return entry?.data || "";
}

// DOMParser documents are inert, so parsing here never runs scripts or loads images.
function parseHtml(html) {
  return new DOMParser().parseFromString(`<body>${html || ""}</body>`, "text/html").body;
}

export function renderHtml(html) {
  const body = parseHtml(html);
  body.querySelectorAll(BLOCKED_TAGS).forEach(element => element.remove());
  body.querySelectorAll("*").forEach(element => {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim().toLowerCase();
      const scriptUrl = ["href", "src", "xlink:href", "action"].includes(name) && value.startsWith("javascript:");
      if (name.startsWith("on") || scriptUrl) element.removeAttribute(attribute.name);
    }
  });
  body.querySelectorAll("img[data-media]").forEach(image => {
    image.src = mediaUrl({ file: image.dataset.media });
  });
  body.querySelectorAll("a[href]").forEach(link => {
    link.title = "Ctrl + 點擊開啟連結";
  });
  return body.innerHTML;
}

// Media images are stored by file name only; their URL depends on this machine's data folder.
export function storeHtml(html) {
  const body = parseHtml(html);
  body.querySelectorAll("img[data-media]").forEach(image => image.removeAttribute("src"));
  return body.innerHTML;
}

export function plainText(html, fallback = "點擊開始編輯") {
  const body = parseHtml(html);
  // Checklist lines are shown separately, attachments by name, and block boundaries become spaces.
  body.querySelectorAll(".check-item").forEach(item => item.remove());
  body.querySelectorAll(".file-chip").forEach(chip => chip.replaceWith(` ${chip.dataset.name || ""} `));
  body.querySelectorAll("br").forEach(br => br.replaceWith(" "));
  body.querySelectorAll("div, p, li, blockquote").forEach(block => block.append(" "));
  return (body.textContent || "").replace(/\s+/g, " ").trim().slice(0, 180) || fallback;
}

export function noteTitle(note, fallback = "未命名便條") {
  return note.title?.trim() || plainText(note.text, "") || fallback;
}

export function noteMedia(note) {
  const body = parseHtml(note.text);
  const image = body.querySelector("img");
  return {
    thumb: image ? mediaUrl({ file: image.dataset.media, data: image.dataset.media ? "" : image.getAttribute("src") }) : "",
    files: body.querySelectorAll(".file-chip").length
  };
}

export function isEmptyNote(note) {
  return !note.title?.trim()
    && !plainText(note.text, "")
    && !/<img|file-chip/.test(note.text || "")
    && !(note.todos || []).some(todo => todo.text?.trim())
    && !note.ink?.length
    && !note.audios?.length;
}

export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function categoriesOf() {
  const removed = new Set(store.settings.removedCategories);
  return [...new Set([
    ...DEFAULT_CATEGORIES.filter(category => !removed.has(category)),
    ...store.settings.categories,
    ...store.notes.map(note => note.category).filter(Boolean)
  ])];
}

export function createNoteData({ category = "工作", desk = false } = {}) {
  const now = Date.now();
  return {
    id: uid(),
    title: "",
    text: "",
    category,
    color: normalizeHex(store.settings.defaultColor) || colors[store.notes.length % colors.length],
    opacity: 1,
    style: isNoteStyle(store.settings.defaultStyle) ? store.settings.defaultStyle : DEFAULT_STYLE,
    todos: [],
    audios: [],
    reminder: "",
    repeat: "",
    pinned: false,
    collapsed: false,
    desk: desk ? { open: true } : undefined,
    createdAt: now,
    updatedAt: now
  };
}

export async function hashPin(pin) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`paperdesk:${pin}`));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export function dialog({ title, message = "", input = false, inputType = "text", placeholder = "", value = "", confirmText = "確定", danger = false, actions }) {
  const buttons = actions || [
    { label: "取消", value: null },
    { label: confirmText, value: true, primary: true, danger }
  ];
  return new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.className = "dialog";
    overlay.innerHTML = `
      <form class="dialog-panel">
        <h2>${escapeHtml(title)}</h2>
        ${message ? `<p>${escapeHtml(message)}</p>` : ""}
        ${input ? `<input class="dialog-input" type="${inputType}" placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(value)}" autocomplete="off" />` : ""}
        <div class="dialog-actions">
          ${buttons.map((button, index) => `
            <button type="${button.primary ? "submit" : "button"}" data-index="${index}" class="${button.primary ? "primary" : ""} ${button.danger ? "danger" : ""}">${escapeHtml(button.label)}</button>
          `).join("")}
        </div>
      </form>
    `;
    document.body.appendChild(overlay);
    const field = overlay.querySelector(".dialog-input");
    const close = value => {
      overlay.remove();
      resolve(value);
    };
    const primary = buttons.find(button => button.primary);
    overlay.querySelector("form").addEventListener("submit", event => {
      event.preventDefault();
      close(input ? field.value : primary?.value ?? true);
    });
    overlay.querySelectorAll("button[type=button]").forEach(button => button.addEventListener("click", () => {
      close(buttons[Number(button.dataset.index)].value);
    }));
    overlay.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close(null);
      }
    });
    (field || overlay.querySelector("[type=submit]")).focus();
  });
}

export function toast({ title, body = "", tone = "", sticky = false, actions = [] }) {
  let host = document.querySelector(".toasts");
  if (!host) {
    host = document.createElement("div");
    host.className = "toasts";
    document.body.appendChild(host);
  }
  const item = document.createElement("div");
  item.className = `toast ${tone}`;
  item.innerHTML = `
    <div class="toast-text"><strong>${escapeHtml(title)}</strong>${body ? `<span>${escapeHtml(body)}</span>` : ""}</div>
    <div class="toast-actions"></div>
  `;
  const bar = item.querySelector(".toast-actions");
  [...actions, { label: "知道了" }].forEach(action => {
    const button = document.createElement("button");
    button.textContent = action.label;
    button.addEventListener("click", () => {
      item.remove();
      action.run?.();
    });
    bar.appendChild(button);
  });
  host.appendChild(item);
  if (!sticky) setTimeout(() => item.remove(), 5000);
}
