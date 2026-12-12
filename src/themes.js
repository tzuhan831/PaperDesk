export const themes = [
  { id: "paper", name: "紙感暖白", desc: "溫暖米白，像攤開的筆記本" },
  { id: "mint", name: "清新薄荷", desc: "乾淨明亮，帶一點綠意" },
  { id: "night", name: "夜間模式", desc: "深色背景，晚上不刺眼" },
  { id: "glass", name: "霧面玻璃", desc: "半透明霧面搭配漸層" },
  { id: "sakura", name: "粉彩櫻花", desc: "柔和粉紫，圓潤可愛" },
  { id: "mono", name: "極簡黑白", desc: "俐落線條，沒有多餘裝飾" }
];

export const noteStyles = [
  { id: "classic", name: "經典" },
  { id: "rounded", name: "圓潤" },
  { id: "tape", name: "紙膠帶" },
  { id: "pin", name: "圖釘" },
  { id: "lined", name: "橫線紙" },
  { id: "grid", name: "方格紙" },
  { id: "dots", name: "點點紙" },
  { id: "fold", name: "摺角" }
];

export const presetColors = [
  "#fff1a8", "#ffe2a8", "#ffd3c7", "#ffc9de", "#e5d7ff", "#cce4ff",
  "#c8efe4", "#d8efc5", "#f1e7d6", "#ffffff", "#5b6472", "#2f2b38"
];

export const DEFAULT_THEME = "paper";
export const DEFAULT_STYLE = "classic";

export function isTheme(id) {
  return themes.some(theme => theme.id === id);
}

export function isNoteStyle(id) {
  return noteStyles.some(style => style.id === id);
}

export function normalizeHex(value) {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value || "").trim());
  if (!match) return null;
  const hex = match[1].length === 3 ? [...match[1]].map(char => char + char).join("") : match[1];
  return `#${hex.toLowerCase()}`;
}

function hexToRgb(hex) {
  const value = parseInt((normalizeHex(hex) || "#fff1a8").slice(1), 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export function hexToHsl(hex) {
  const { r, g, b } = hexToRgb(hex);
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  if (max === min) return { h: 50, s: 0, l: l * 100 };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rr) h = (gg - bb) / d + (gg < bb ? 6 : 0);
  else if (max === gg) h = (bb - rr) / d + 2;
  else h = (rr - gg) / d + 4;
  return { h: h * 60, s: s * 100, l: l * 100 };
}

export function hslToHex(h, s, l) {
  const sat = s / 100;
  const light = l / 100;
  const a = sat * Math.min(light, 1 - light);
  const channel = n => {
    const k = (n + h / 30) % 12;
    const value = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

export function rgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function luminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const linear = value => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function isDarkColor(hex) {
  return luminance(hex) < 0.22;
}

export function noteOpacity(note) {
  const value = Number(note?.opacity);
  return Number.isFinite(value) ? Math.min(1, Math.max(0.3, value)) : 1;
}

export function noteLookVars(note, fallbackColor = "#fff1a8") {
  const color = normalizeHex(note?.color) || fallbackColor;
  const dark = isDarkColor(color);
  const ink = dark ? "#f6f3ea" : "#3a362c";
  return {
    "--note-solid": color,
    "--note-color": rgba(color, noteOpacity(note)),
    "--note-ink": ink,
    "--note-ink-soft": dark ? "rgba(246, 243, 234, .72)" : "rgba(58, 54, 44, .62)",
    "--note-line": dark ? "rgba(255, 255, 255, .14)" : "rgba(80, 70, 40, .13)",
    "--note-hover": dark ? "rgba(255, 255, 255, .14)" : "rgba(255, 255, 255, .55)"
  };
}

export function noteLookStyle(note, fallbackColor) {
  return Object.entries(noteLookVars(note, fallbackColor)).map(([key, value]) => `${key}:${value}`).join(";");
}

export function applyNoteVars(element, note, fallbackColor) {
  for (const [key, value] of Object.entries(noteLookVars(note, fallbackColor))) element.style.setProperty(key, value);
}

export function applyNoteLook(element, note, fallbackColor) {
  applyNoteVars(element, note, fallbackColor);
  element.dataset.noteStyle = isNoteStyle(note?.style) ? note.style : DEFAULT_STYLE;
}
