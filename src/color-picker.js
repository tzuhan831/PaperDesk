import { icon } from "./icons.js";
import {
  DEFAULT_STYLE, applyNoteLook, hexToHsl, hslToHex, isNoteStyle, noteOpacity, noteStyles, normalizeHex, presetColors
} from "./themes.js";
import { escapeHtml } from "./ui.js";

const MIN_L = 18;
const MAX_L = 96;

export function lookPreviewHtml(style, extraClass = "") {
  return `
    <div class="look-preview ${extraClass}" data-note-style="${style}">
      <i class="look-deco"></i>
      <span class="look-line w80"></span><span class="look-line w60"></span><span class="look-line w70"></span>
    </div>
  `;
}

// Builds the colour / style panel. `onChange(final)` fires on every tweak; `final` is true when a drag ends.
export function createLookPanel(note, onChange, { tab = "color" } = {}) {
  const start = hexToHsl(normalizeHex(note.color) || presetColors[0]);
  const state = { h: start.h, s: start.s, l: Math.min(MAX_L, Math.max(MIN_L, start.l)), a: noteOpacity(note) };
  const panel = document.createElement("div");
  panel.className = "look-panel";
  panel.innerHTML = `
    <div class="look-tabs">
      <button data-tab="color">${icon("palette", 15)}顏色</button>
      <button data-tab="style">${icon("layers", 15)}款式</button>
    </div>
    <div class="look-body" data-pane="color">
      <div class="swatches">
        ${presetColors.map(color => `<button class="swatch" data-color="${color}" style="background:${color}" title="${color}"></button>`).join("")}
      </div>
      <div class="field-wrap">
        <canvas class="field" width="240" height="96"></canvas>
        <span class="field-dot"></span>
      </div>
      <label class="slider-row"><span>深淺</span><input type="range" data-key="l" min="${MIN_L}" max="${MAX_L}" step="1" /></label>
      <label class="slider-row"><span>鮮豔</span><input type="range" data-key="s" min="0" max="100" step="1" /></label>
      <label class="slider-row"><span>透明</span><input type="range" data-key="a" min="30" max="100" step="1" /><em class="alpha-value"></em></label>
      <div class="hex-row">
        <span class="hex-chip"></span>
        <input class="hex-input" maxlength="7" spellcheck="false" />
      </div>
    </div>
    <div class="look-body" data-pane="style" hidden>
      <div class="style-grid">
        ${noteStyles.map(style => `
          <button class="style-option" data-style="${style.id}">
            ${lookPreviewHtml(style.id)}
            <span>${escapeHtml(style.name)}</span>
          </button>
        `).join("")}
      </div>
    </div>
  `;
  const canvas = panel.querySelector(".field");
  const dot = panel.querySelector(".field-dot");
  const sliders = Object.fromEntries([...panel.querySelectorAll("input[type=range]")].map(input => [input.dataset.key, input]));
  const hexInput = panel.querySelector(".hex-input");

  const drawField = () => {
    const context = canvas.getContext("2d");
    const { width, height } = canvas;
    const image = context.createImageData(width, height);
    for (let y = 0; y < height; y++) {
      const l = MAX_L - (y / (height - 1)) * (MAX_L - MIN_L);
      for (let x = 0; x < width; x++) {
        const hex = hslToHex((x / (width - 1)) * 360, state.s, l);
        const offset = (y * width + x) * 4;
        image.data[offset] = parseInt(hex.slice(1, 3), 16);
        image.data[offset + 1] = parseInt(hex.slice(3, 5), 16);
        image.data[offset + 2] = parseInt(hex.slice(5, 7), 16);
        image.data[offset + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
  };

  const sync = ({ redraw = false, skipHex = false } = {}) => {
    const hex = hslToHex(state.h, state.s, state.l);
    note.color = hex;
    note.opacity = Math.round(state.a * 100) / 100;
    if (redraw) drawField();
    dot.style.left = `${(state.h / 360) * 100}%`;
    dot.style.top = `${((MAX_L - state.l) / (MAX_L - MIN_L)) * 100}%`;
    dot.style.background = hex;
    sliders.l.value = Math.round(state.l);
    sliders.s.value = Math.round(state.s);
    sliders.a.value = Math.round(state.a * 100);
    sliders.l.style.setProperty("--track", `linear-gradient(90deg, ${hslToHex(state.h, state.s, MIN_L)}, ${hslToHex(state.h, state.s, 57)}, ${hslToHex(state.h, state.s, MAX_L)})`);
    sliders.s.style.setProperty("--track", `linear-gradient(90deg, ${hslToHex(state.h, 0, state.l)}, ${hslToHex(state.h, 100, state.l)})`);
    sliders.a.style.setProperty("--track", `linear-gradient(90deg, transparent, ${hex}), repeating-conic-gradient(#d9d9d9 0 25%, #fff 0 50%) 0 0 / 10px 10px`);
    panel.querySelector(".alpha-value").textContent = `${Math.round(state.a * 100)}%`;
    panel.querySelector(".hex-chip").style.background = hex;
    if (!skipHex) hexInput.value = hex;
    panel.querySelectorAll(".swatch").forEach(swatch => swatch.classList.toggle("active", swatch.dataset.color === hex));
    panel.querySelectorAll(".style-option .look-preview").forEach(preview => applyNoteLook(preview, { ...note, style: preview.dataset.noteStyle }));
  };

  const setFromHex = hex => {
    const hsl = hexToHsl(hex);
    const redraw = Math.round(hsl.s) !== Math.round(state.s);
    Object.assign(state, { h: hsl.h, s: hsl.s, l: Math.min(MAX_L, Math.max(MIN_L, hsl.l)) });
    return redraw;
  };

  panel.querySelectorAll(".swatch").forEach(swatch => swatch.addEventListener("click", () => {
    const redraw = setFromHex(swatch.dataset.color);
    sync({ redraw });
    onChange(true);
  }));

  const pickAt = event => {
    const rect = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    state.h = x * 360;
    state.l = MAX_L - y * (MAX_L - MIN_L);
    if (state.s < 15) {
      state.s = 75;
      sync({ redraw: true });
    } else {
      sync();
    }
    onChange(false);
  };
  const fieldWrap = panel.querySelector(".field-wrap");
  fieldWrap.addEventListener("pointerdown", event => {
    fieldWrap.setPointerCapture(event.pointerId);
    pickAt(event);
    const move = moveEvent => pickAt(moveEvent);
    const up = () => {
      fieldWrap.removeEventListener("pointermove", move);
      fieldWrap.removeEventListener("pointerup", up);
      onChange(true);
    };
    fieldWrap.addEventListener("pointermove", move);
    fieldWrap.addEventListener("pointerup", up);
  });

  Object.entries(sliders).forEach(([key, input]) => {
    input.addEventListener("input", () => {
      state[key] = key === "a" ? Number(input.value) / 100 : Number(input.value);
      sync({ redraw: key === "s" });
      onChange(false);
    });
    input.addEventListener("change", () => onChange(true));
  });

  hexInput.addEventListener("input", () => {
    const hex = normalizeHex(hexInput.value);
    if (!hex || hexInput.value.replace("#", "").length < 6) return;
    const redraw = setFromHex(hex);
    sync({ redraw, skipHex: true });
    onChange(true);
  });

  panel.querySelectorAll(".style-option").forEach(option => option.addEventListener("click", () => {
    note.style = option.dataset.style;
    panel.querySelectorAll(".style-option").forEach(item => item.classList.toggle("active", item === option));
    onChange(true);
  }));

  const showTab = name => {
    panel.querySelectorAll("[data-tab]").forEach(button => button.classList.toggle("active", button.dataset.tab === name));
    panel.querySelectorAll("[data-pane]").forEach(pane => { pane.hidden = pane.dataset.pane !== name; });
  };
  panel.querySelectorAll("[data-tab]").forEach(button => button.addEventListener("click", () => showTab(button.dataset.tab)));
  panel.addEventListener("pointerdown", event => event.stopPropagation());
  panel.addEventListener("mousedown", event => event.stopPropagation());

  const currentStyle = isNoteStyle(note.style) ? note.style : DEFAULT_STYLE;
  panel.querySelector(`.style-option[data-style="${currentStyle}"]`)?.classList.add("active");
  showTab(tab);
  sync({ redraw: true });
  return panel;
}

// Shows the panel as a floating popover; clicking outside or pressing Esc closes it.
export function openLookPopover(host, note, onChange, { onClose, tab } = {}) {
  host.querySelector(".look-popover")?.remove();
  const popover = document.createElement("div");
  popover.className = "look-popover";
  popover.appendChild(createLookPanel(note, onChange, { tab }));
  host.appendChild(popover);
  const panel = popover.querySelector(".look-panel");
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    popover.remove();
    document.removeEventListener("mousedown", outside, true);
    document.removeEventListener("keydown", escape, true);
    window.removeEventListener("blur", close);
    onClose?.();
  };
  // Anything outside the panel itself closes it, including the empty area around it.
  const outside = event => {
    if (!panel.contains(event.target) && !event.target.closest?.("[data-look-trigger]")) close();
  };
  const escape = event => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    close();
  };
  setTimeout(() => {
    if (closed) return;
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("keydown", escape, true);
    window.addEventListener("blur", close);
  });
  return { close, element: popover };
}
