import { icon } from "./icons.js";

const INK = "#4b5563";
const FRAME = "#9aa7b6";
const SCREEN = "#e3ebf5";
const YELLOW = "#ffe27a";
const PEACH = "#ffc6b3";
const BLUE = "#c8e0ff";
const GREEN = "#cdebb8";
const PURPLE = "#ddd0ff";
const ACCENT = "#f2a93b";

const lines = (x, y, widths, gap = 9, color = "rgba(75,85,99,.35)") =>
  widths.map((width, index) => `<rect x="${x}" y="${y + index * gap}" width="${width}" height="4" rx="2" fill="${color}"/>`).join("");

const note = (x, y, w, h, color, rotate = 0, inner = "") => `
  <g transform="rotate(${rotate} ${x + w / 2} ${y + h / 2})">
    <rect x="${x + 2}" y="${y + 3}" width="${w}" height="${h}" rx="4" fill="rgba(0,0,0,.08)"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${color}"/>
    <rect x="${x}" y="${y}" width="${w}" height="${Math.max(6, h * 0.14)}" rx="4" fill="rgba(0,0,0,.06)"/>
    ${inner}
  </g>`;

const monitor = inner => `
  <rect x="30" y="12" width="180" height="104" rx="9" fill="#fff" stroke="${FRAME}" stroke-width="2.5"/>
  <rect x="38" y="20" width="164" height="88" rx="4" fill="${SCREEN}"/>
  ${inner}
  <rect x="106" y="116" width="28" height="11" fill="${FRAME}"/>
  <rect x="86" y="126" width="68" height="6" rx="3" fill="${FRAME}"/>`;

const key = (x, label, w = 50) => `
  <rect x="${x}" y="58" width="${w}" height="40" rx="9" fill="#d9dee6"/>
  <rect x="${x}" y="52" width="${w}" height="40" rx="9" fill="#fff" stroke="#c7ced8" stroke-width="2"/>
  <text x="${x + w / 2}" y="78" text-anchor="middle" font-size="16" font-weight="700" fill="${INK}">${label}</text>`;

const sparkle = (x, y, s = 1, color = ACCENT) =>
  `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -8 L2 -2 L8 0 L2 2 L0 8 L-2 2 L-8 0 L-2 -2 Z" fill="${color}"/>`;

const arrow = (d, color = ACCENT, dashed = false) => `
  <path d="${d}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" ${dashed ? 'stroke-dasharray="6 6"' : ""} marker-end="url(#arrowhead)"/>`;

const svg = (body, tint) => `
  <svg viewBox="0 0 240 140" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI, Microsoft JhengHei, sans-serif" style="--tint:${tint}">
    <defs><marker id="arrowhead" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${ACCENT}"/></marker></defs>
    ${body}
  </svg>`;

const art = {
  quick: svg(`
    ${key(14, "Alt")}
    <text x="78" y="79" text-anchor="middle" font-size="20" font-weight="700" fill="${FRAME}">+</text>
    ${key(92, "N", 42)}
    ${arrow("M142 72 L164 72")}
    ${note(176, 38, 50, 54, YELLOW, -6, lines(184, 56, [32, 26, 30]))}
    ${sparkle(222, 30, 0.9)}${sparkle(172, 104, 0.6)}`, "#fff6dc"),

  desk: svg(monitor(`
    ${note(52, 32, 40, 42, YELLOW, -5, lines(58, 46, [26, 20]))}
    ${note(102, 44, 40, 42, PEACH, 3, lines(108, 58, [26, 18]))}
    ${note(152, 30, 38, 40, BLUE, -2, lines(158, 44, [24, 20]))}
  `), "#e9f2ff"),

  edge: svg(monitor(`
    ${note(66, 46, 42, 44, BLUE, 0, lines(72, 60, [28, 20]))}
    ${arrow("M114 66 L176 66", ACCENT, true)}
    <rect x="188" y="40" width="14" height="52" rx="4" fill="${YELLOW}"/>
    <rect x="193" y="48" width="4" height="36" rx="2" fill="rgba(75,85,99,.35)"/>
  `), "#e9f2ff"),

  remind: svg(`
    <circle cx="70" cy="68" r="40" fill="#fff" stroke="${ACCENT}" stroke-width="5"/>
    <path d="M70 68 L70 44 M70 68 L88 78" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
    <circle cx="70" cy="68" r="4" fill="${INK}"/>
    <path d="M32 30 Q24 38 26 50 M108 30 Q116 38 114 50" stroke="${ACCENT}" stroke-width="3" fill="none" stroke-linecap="round"/>
    <g>
      <rect x="128" y="66" width="98" height="56" rx="9" fill="rgba(0,0,0,.08)"/>
      <rect x="126" y="62" width="98" height="56" rx="9" fill="${YELLOW}"/>
      ${lines(136, 72, [44, 64])}
      <rect x="136" y="98" width="24" height="12" rx="4" fill="#fff"/>
      <rect x="164" y="98" width="24" height="12" rx="4" fill="#fff"/>
      <rect x="192" y="98" width="24" height="12" rx="4" fill="${INK}"/>
    </g>
    <path d="M200 40 q8 6 0 12 M208 34 q14 12 0 24" stroke="${ACCENT}" stroke-width="3" fill="none" stroke-linecap="round"/>`, "#fff3e0"),

  look: svg(`
    <path d="M58 22 C24 22 12 56 18 80 C24 104 50 112 60 100 C68 90 60 82 70 76 C82 70 104 82 108 60 C112 38 90 22 58 22 Z" fill="#fff" stroke="#d8cfbf" stroke-width="2.5"/>
    <circle cx="40" cy="50" r="8" fill="#ff8a80"/><circle cx="62" cy="38" r="8" fill="${ACCENT}"/>
    <circle cx="86" cy="46" r="8" fill="#7bc67e"/><circle cx="38" cy="76" r="8" fill="#64a8ff"/>
    ${note(126, 40, 30, 40, PEACH, -6, lines(131, 56, [20, 16], 8))}
    <rect x="132" y="34" width="20" height="9" rx="1" fill="rgba(160,200,255,.75)" transform="rotate(-6 141 38)"/>
    ${note(164, 44, 30, 40, YELLOW, 2, lines(169, 60, [20, 16], 8))}
    <circle cx="179" cy="44" r="5" fill="#ef5350"/>
    ${note(202, 38, 30, 40, BLUE, 5, `<path d="M202 52 H232 M202 60 H232 M202 68 H232 M202 76 H232" stroke="rgba(75,85,99,.25)" stroke-width="1.5"/>`)}
    <rect x="24" y="112" width="96" height="8" rx="4" fill="#e9e4da"/>
    <rect x="24" y="112" width="60" height="8" rx="4" fill="${ACCENT}"/>
    <circle cx="84" cy="116" r="8" fill="#fff" stroke="${ACCENT}" stroke-width="3"/>
    ${sparkle(222, 104, 0.8)}`, "#fdf0f5"),

  todo: svg(`
    ${note(52, 14, 136, 112, GREEN, -2, `
      ${[0, 1, 2].map(index => `
        <rect x="66" y="${38 + index * 26}" width="16" height="16" rx="4" fill="#fff" stroke="#7fb069" stroke-width="2"/>
        ${index < 2 ? `<path d="M69 ${46 + index * 26} l4 4 l7 -8" stroke="#3f8f3a" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` : ""}
        <rect x="92" y="${44 + index * 26}" width="${[70, 56, 78][index]}" height="5" rx="2.5" fill="rgba(75,85,99,${index < 2 ? ".25" : ".45"})"/>
      `).join("")}
    `)}
    ${sparkle(198, 30, 0.8, "#7bc67e")}`, "#ecf8e6"),

  media: svg(`
    ${note(28, 16, 112, 110, PEACH, -2, `
      <rect x="40" y="32" width="88" height="48" rx="5" fill="#fff"/>
      <circle cx="112" cy="46" r="7" fill="${ACCENT}"/>
      <path d="M44 76 L66 52 L82 66 L94 56 L124 76 Z" fill="#7bc67e"/>
      ${[6, 14, 9, 18, 11, 15, 7, 12].map((h, i) => `<rect x="${46 + i * 9}" y="${100 - h / 2}" width="5" height="${h}" rx="2.5" fill="${INK}" opacity=".55"/>`).join("")}
    `)}
    <circle cx="182" cy="48" r="24" fill="#fff" stroke="#e3dcd0" stroke-width="2"/>
    <rect x="176" y="34" width="12" height="20" rx="6" fill="${INK}"/>
    <path d="M170 48 a12 12 0 0 0 24 0 M182 60 v6" stroke="${INK}" stroke-width="2.5" fill="none" stroke-linecap="round"/>
    <rect x="156" y="92" width="62" height="24" rx="12" fill="#fff" stroke="#e3dcd0" stroke-width="2"/>
    <path d="M176 104 h22" stroke="#2f6db5" stroke-width="3" stroke-linecap="round"/>
    <circle cx="170" cy="104" r="4" fill="none" stroke="#2f6db5" stroke-width="2.5"/>`, "#fff0ea"),

  lock: svg(`
    ${note(56, 18, 128, 104, PURPLE, 0, lines(70, 40, [96, 80, 90, 60], 14, "rgba(75,85,99,.18)"))}
    <circle cx="120" cy="62" r="28" fill="#fff" stroke="${INK}" stroke-width="2"/>
    <rect x="106" y="60" width="28" height="22" rx="4" fill="${INK}"/>
    <path d="M111 60 v-6 a9 9 0 0 1 18 0 v6" stroke="${INK}" stroke-width="4" fill="none"/>
    ${[0, 1, 2, 3].map(index => `<circle cx="${96 + index * 16}" cy="108" r="5" fill="${index < 3 ? INK : "#fff"}" stroke="${INK}" stroke-width="2"/>`).join("")}`, "#f1ecff"),

  tray: svg(`
    <rect x="16" y="14" width="120" height="76" rx="8" fill="#fff" stroke="${FRAME}" stroke-width="2"/>
    <rect x="16" y="14" width="120" height="16" rx="8" fill="#eef1f5"/>
    <path d="M118 18 l8 8 M126 18 l-8 8" stroke="#ef5350" stroke-width="2.5" stroke-linecap="round"/>
    ${arrow("M122 34 Q150 70 186 92", ACCENT, true)}
    <rect x="0" y="108" width="240" height="32" fill="#2f3542"/>
    <rect x="128" y="116" width="16" height="16" rx="3" fill="#6b7280"/>
    <rect x="152" y="116" width="16" height="16" rx="3" fill="#6b7280"/>
    <rect x="176" y="113" width="22" height="22" rx="6" fill="${ACCENT}" opacity=".35"/>
    <rect x="180" y="117" width="14" height="14" rx="3" fill="${YELLOW}"/>
    <text x="187" y="128" text-anchor="middle" font-size="10" font-weight="800" fill="${INK}">P</text>
    <rect x="206" y="116" width="16" height="16" rx="3" fill="#6b7280"/>
    <rect x="150" y="40" width="78" height="56" rx="7" fill="#fff" stroke="#d3d8df" stroke-width="2"/>
    ${lines(160, 52, [54, 46, 50], 13)}`, "#eef1f5"),

  backup: svg(`
    <path d="M30 46 h40 l10 10 h62 a6 6 0 0 1 6 6 v54 a6 6 0 0 1 -6 6 h-106 a6 6 0 0 1 -6 -6 v-70 a6 6 0 0 1 6 -6 z" fill="#f7c873"/>
    <rect x="24" y="64" width="124" height="58" rx="6" fill="#fbd98f"/>
    <path d="M86 16 v52" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
    <path d="M72 54 l14 14 l14 -14" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="162" y="30" width="62" height="70" rx="8" fill="#fff" stroke="#d3d8df" stroke-width="2"/>
    <rect x="162" y="30" width="62" height="16" rx="8" fill="#ef8a80"/>
    ${Array.from({ length: 9 }, (_, index) => `
      <rect x="${170 + (index % 3) * 17}" y="${54 + Math.floor(index / 3) * 14}" width="12" height="10" rx="2" fill="${index < 8 ? "#cdebb8" : "#eef1f5"}"/>
    `).join("")}`, "#fff7e6")
};

const keyChip = label => `<kbd class="key-chip">${label}</kbd>`;

export const guideItems = [
  { art: "quick", title: "一鍵記下", text: "不管正在用什麼程式，按下快捷鍵，桌面就跳出一張新便條。", how: `${keyChip("Alt")} + ${keyChip("N")}` },
  { art: "desk", title: "貼在桌面上", text: "便條就像真的便利貼，待在桌面上。位置和大小都會記住。", how: `卡片右上角 ${icon("window", 14)} 貼到桌面` },
  { art: "edge", title: "收到螢幕旁邊", text: "擋住畫面時，把便條拖到螢幕左右邊緣，它會縮成小標籤。點一下就展開。", how: "拖到邊緣 → 自動收起" },
  { art: "remind", title: "準時提醒", text: "設定時間，到時右下角跳出提醒並發出提示音。可以每天、每週重複，或 10 分鐘後再提醒。", how: `${icon("alarm", 14)} 設定提醒` },
  { art: "look", title: "換個樣子", text: "拖曳調色盤選顏色，還能調深淺和透明度；也有紙膠帶、圖釘、橫線紙等款式。", how: `${icon("palette", 14)} 顏色與款式` },
  { art: "todo", title: "待辦清單", text: "打勾就完成。輸入完按 Enter，直接加下一項。", how: `${icon("squareCheck", 14)} 新增待辦` },
  { art: "media", title: "圖片、語音、連結", text: "插入照片、錄一段語音，或放上網址。按住 Ctrl 點連結就會用瀏覽器打開。", how: `${icon("image", 14)} ${icon("mic", 14)} ${icon("link", 14)}` },
  { art: "lock", title: "隱私鎖", text: "設定 PIN 碼後，鎖住時所有便條都只會顯示鎖頭，旁人看不到內容。", how: `左下角 ${icon("lock", 14)} 設定 PIN` },
  { art: "tray", title: "安靜待命", text: "按 × 關閉視窗不會結束程式，它會躲在右下角。對圖示按右鍵，可以新增便條或設定開機啟動。", how: "右下角圖示 → 右鍵" },
  { art: "backup", title: "自動備份", text: "每天自動備份一次，保留最近 14 天。也可以手動備份到「文件」資料夾。", how: `左下角 ${icon("download", 14)} 備份` }
];

export function guideHtml({ welcome = false } = {}) {
  return `
    <div class="guide">
      <header class="guide-hero">
        <div class="guide-hero-art">${art.desk}</div>
        <div>
          <h1>${welcome ? "歡迎使用 PaperDesk！" : "PaperDesk 怎麼用"}</h1>
          <p>把想法貼在看得到的地方。下面每張卡片都是一個小功能，看圖就懂。</p>
          ${welcome ? `<button class="primary guide-start" id="guideStart">${icon("sparkles", 16)}開始使用</button>` : ""}
        </div>
      </header>
      <div class="guide-grid">
        ${guideItems.map((item, index) => `
          <article class="guide-card">
            <div class="guide-art">${art[item.art]}</div>
            <div class="guide-text">
              <h2><span class="guide-num">${index + 1}</span>${item.title}</h2>
              <p>${item.text}</p>
              <div class="guide-how">${item.how}</div>
            </div>
          </article>
        `).join("")}
      </div>
    </div>
  `;
}
