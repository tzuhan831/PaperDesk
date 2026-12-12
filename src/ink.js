import { icon } from "./icons.js";
import { dialog } from "./ui.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const PEN_COLORS = ["#2b2924", "#d0533d", "#2f6db5", "#2f8f46", "#8e44ad"];
const MARKER_COLORS = ["#ffe14d", "#7ee08a", "#ff9ecb", "#8fd3ff", "#ffb35c"];
const SIZES = { pen: [2, 3.5, 6], marker: [12, 18, 26] };
const MIN_POINT_GAP = 1.5;
const EXTRA_DRAW_SPACE = 260;

const settings = {
  tool: "pen",
  pen: { color: PEN_COLORS[0], size: 1 },
  marker: { color: MARKER_COLORS[0], size: 1 }
};

function pathData(points) {
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M${x} ${y} l0.01 0`;
  }
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    d += ` Q${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  const [lx, ly] = points[points.length - 1];
  return `${d} L${lx} ${ly}`;
}

function strokeElement(stroke) {
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", pathData(stroke.p));
  path.setAttribute("stroke", stroke.c);
  path.setAttribute("stroke-width", stroke.w);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  if (stroke.t === "marker") path.setAttribute("class", "ink-marker");
  return path;
}

// Adds a drawing layer over `page`; strokes live in note.ink as page-relative points.
export function createInk({ page, barHost, note, persist }) {
  note.ink = Array.isArray(note.ink) ? note.ink : [];
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.classList.add("ink-layer");
  page.appendChild(svg);
  let active = false;
  let current = null;
  let bar = null;

  const maxY = () => {
    let max = 0;
    for (const stroke of note.ink) for (const point of stroke.p) max = Math.max(max, point[1] + stroke.w);
    return max;
  };
  const fitPage = () => {
    const needed = Math.ceil(maxY() + 24 + (active ? EXTRA_DRAW_SPACE : 0));
    page.style.minHeight = needed > 0 ? `max(var(--page-min, 100%), ${needed}px)` : "";
  };
  const draw = () => {
    svg.replaceChildren(...note.ink.map(strokeElement));
    fitPage();
  };

  const pointFrom = event => {
    const rect = page.getBoundingClientRect();
    return [Math.round((event.clientX - rect.left) * 10) / 10, Math.round((event.clientY - rect.top) * 10) / 10];
  };

  const eraseAt = ([x, y]) => {
    const before = note.ink.length;
    note.ink = note.ink.filter(stroke => {
      const reach = Math.max(10, stroke.w / 2 + 6);
      return !stroke.p.some(([px, py]) => Math.hypot(px - x, py - y) <= reach);
    });
    if (note.ink.length !== before) draw();
    return note.ink.length !== before;
  };

  let erased = false;
  svg.addEventListener("pointerdown", event => {
    if (!active || event.button > 0) return;
    event.preventDefault();
    svg.setPointerCapture(event.pointerId);
    const point = pointFrom(event);
    if (settings.tool === "eraser") {
      erased = eraseAt(point);
      current = { erasing: true };
      return;
    }
    const tool = settings[settings.tool];
    current = { t: settings.tool, c: tool.color, w: SIZES[settings.tool][tool.size], p: [point] };
    current.el = strokeElement(current);
    svg.appendChild(current.el);
  });
  svg.addEventListener("pointermove", event => {
    if (!current) return;
    const events = event.getCoalescedEvents?.() || [event];
    for (const item of events) {
      const point = pointFrom(item);
      if (current.erasing) {
        erased = eraseAt(point) || erased;
        continue;
      }
      const [lx, ly] = current.p[current.p.length - 1];
      if (Math.hypot(point[0] - lx, point[1] - ly) >= MIN_POINT_GAP) current.p.push(point);
    }
    if (!current.erasing) current.el.setAttribute("d", pathData(current.p));
  });
  const finish = () => {
    if (!current) return;
    if (current.erasing) {
      if (erased) persist(true);
    } else {
      const { t, c, w, p } = current;
      note.ink.push({ t, c, w, p });
      fitPage();
      persist(true);
    }
    current = null;
    erased = false;
  };
  svg.addEventListener("pointerup", finish);
  svg.addEventListener("pointercancel", finish);

  const renderBar = () => {
    const toolSettings = settings[settings.tool === "eraser" ? "pen" : settings.tool];
    const palette = settings.tool === "marker" ? MARKER_COLORS : PEN_COLORS;
    const sizes = SIZES[settings.tool === "marker" ? "marker" : "pen"];
    bar.innerHTML = `
      <div class="ink-colors" ${settings.tool === "eraser" ? "hidden" : ""}>
        ${palette.map(color => `<button class="ink-color ${color === toolSettings.color ? "active" : ""}" data-color="${color}" style="--c:${color}" title="顏色"></button>`).join("")}
        <span class="ink-sep"></span>
        ${sizes.map((size, index) => `<button class="ink-size ${index === toolSettings.size ? "active" : ""}" data-size="${index}" title="粗細"><i style="width:${Math.min(16, size)}px;height:${Math.min(16, size)}px"></i></button>`).join("")}
      </div>
      <div class="ink-tools">
        <button data-tool="pen" class="${settings.tool === "pen" ? "active" : ""}" title="筆">${icon("pen", 17)}</button>
        <button data-tool="marker" class="${settings.tool === "marker" ? "active" : ""}" title="螢光筆">${icon("highlighter", 17)}</button>
        <button data-tool="eraser" class="${settings.tool === "eraser" ? "active" : ""}" title="橡皮擦（劃過筆跡即可擦掉）">${icon("eraser", 17)}</button>
        <span class="ink-sep"></span>
        <button data-ink="undo" title="復原上一筆">${icon("undo", 16)}</button>
        <button data-ink="clear" title="清除所有手寫">${icon("trash", 16)}</button>
        <button data-ink="done" class="ink-done" title="完成手寫（Esc）">${icon("check", 16, 2.6)}完成</button>
      </div>
    `;
    bar.querySelectorAll("[data-tool]").forEach(button => button.addEventListener("click", () => {
      settings.tool = button.dataset.tool;
      svg.dataset.tool = settings.tool;
      renderBar();
    }));
    bar.querySelectorAll("[data-color]").forEach(button => button.addEventListener("click", () => {
      settings[settings.tool].color = button.dataset.color;
      renderBar();
    }));
    bar.querySelectorAll("[data-size]").forEach(button => button.addEventListener("click", () => {
      settings[settings.tool].size = Number(button.dataset.size);
      renderBar();
    }));
    bar.querySelector('[data-ink="undo"]').addEventListener("click", () => {
      if (!note.ink.length) return;
      note.ink.pop();
      draw();
      persist(true);
    });
    bar.querySelector('[data-ink="clear"]').addEventListener("click", async () => {
      if (!note.ink.length) return;
      const confirmed = await dialog({ title: "清除所有手寫？", message: "文字和圖片不會受影響。", confirmText: "清除", danger: true });
      if (!confirmed) return;
      note.ink = [];
      draw();
      persist(true);
    });
    bar.querySelector('[data-ink="done"]').addEventListener("click", () => setActive(false));
  };

  const onKey = event => {
    if (event.key === "Escape" && !document.querySelector(".dialog")) {
      event.stopPropagation();
      setActive(false);
    }
  };

  const setActive = on => {
    active = on;
    svg.classList.toggle("drawing", on);
    svg.dataset.tool = settings.tool;
    barHost.classList.toggle("inking", on);
    if (on) {
      document.activeElement?.blur?.();
      bar = document.createElement("div");
      bar.className = "ink-bar";
      bar.addEventListener("mousedown", event => event.stopPropagation());
      barHost.appendChild(bar);
      renderBar();
      document.addEventListener("keydown", onKey, true);
    } else {
      bar?.remove();
      bar = null;
      document.removeEventListener("keydown", onKey, true);
    }
    fitPage();
    onToggle?.(on);
  };

  let onToggle = null;
  draw();
  return {
    toggle: () => setActive(!active),
    get active() { return active; },
    onToggle: handler => { onToggle = handler; },
    redraw: draw
  };
}
