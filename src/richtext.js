import { icon } from "./icons.js";
import { escapeHtml, renderHtml, storeHtml } from "./ui.js";

const TEXT_COLORS = ["#2b2924", "#d0533d", "#e08a00", "#2f8f46", "#2f6db5", "#8e44ad"];
const HIGHLIGHTS = ["#fff176", "#b9f6ca", "#ffc1e3", "#b3e5fc", "#ffd59e"];
const FONT_SIZES = [["小", 2], ["中", 3], ["大", 5], ["特大", 6]];
const CHECK_HIT = 26;
const MIN_IMAGE_PX = 48;

// Older notes kept todos in a separate list; fold them into the text as inline checkboxes.
export function noteHtml(note) {
  let html = note.text || "";
  if (note.todos?.length && !/class="check-item/.test(html)) {
    html += note.todos.map(todo =>
      `<div class="check-item" data-done="${todo.done ? "true" : "false"}">${escapeHtml(todo.text) || "<br>"}</div>`
    ).join("");
  }
  return renderHtml(html);
}

export function syncFromEditor(note, editor) {
  note.text = storeHtml(editor.innerHTML);
  note.todos = [...editor.querySelectorAll(".check-item")].map(item => ({
    text: item.textContent.trim(),
    done: item.dataset.done === "true"
  }));
}

function topBlock(editor) {
  let node = getSelection().anchorNode;
  if (!node || !editor.contains(node) || node === editor) return null;
  while (node.parentNode !== editor) node = node.parentNode;
  return node;
}

function placeCaret(element) {
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

export function insertChecklist(editor) {
  let block = topBlock(editor);
  if (block?.classList?.contains("check-item")) {
    block.classList.remove("check-item");
    block.removeAttribute("data-done");
    return;
  }
  if (!block || block.nodeType !== Node.ELEMENT_NODE || !["DIV", "P"].includes(block.tagName)) {
    if (block) document.execCommand("formatBlock", false, "div");
    block = topBlock(editor);
  }
  if (!block || block.nodeType !== Node.ELEMENT_NODE || block.tagName !== "DIV") {
    block = document.createElement("div");
    block.innerHTML = "<br>";
    editor.appendChild(block);
    placeCaret(block);
  }
  block.classList.add("check-item");
  block.dataset.done = "false";
}

export function setupRichText({ editor, page, persist }) {
  document.execCommand("defaultParagraphSeparator", false, "div");

  editor.addEventListener("mousedown", event => {
    const item = event.target.closest?.(".check-item");
    if (!item || !editor.contains(item)) return;
    const rect = item.getBoundingClientRect();
    if (event.clientX - rect.left > CHECK_HIT || event.clientY - rect.top > CHECK_HIT) return;
    event.preventDefault();
    item.dataset.done = item.dataset.done === "true" ? "false" : "true";
    persist(true);
  });

  editor.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing || event.shiftKey) return;
    const block = topBlock(editor);
    if (block?.classList?.contains("check-item") && !block.textContent.trim()) {
      event.preventDefault();
      block.classList.remove("check-item");
      block.removeAttribute("data-done");
      persist();
    }
  });

  editor.addEventListener("input", event => {
    if (event.inputType !== "insertParagraph") return;
    const block = topBlock(editor);
    if (block?.classList?.contains("check-item")) block.dataset.done = "false";
  });

  setupImageTools({ editor, page, persist });
}

const DRAG_THRESHOLD = 4;

export function caretRangeAt(x, y) {
  if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
  const position = document.caretPositionFromPoint?.(x, y);
  if (!position) return null;
  const range = document.createRange();
  range.setStart(position.offsetNode, position.offset);
  return range;
}

function setupImageTools({ editor, page, persist }) {
  let selected = null;
  const frame = document.createElement("div");
  frame.className = "img-frame";
  frame.hidden = true;
  frame.title = "拖曳可以移動圖片";
  frame.innerHTML = `
    <div class="img-bar">
      <button data-align="left" title="靠左，文字排在右邊">${icon("alignLeft", 15)}</button>
      <button data-align="center" title="置中，單獨一行">${icon("alignCenter", 15)}</button>
      <button data-align="right" title="靠右，文字排在左邊">${icon("alignRight", 15)}</button>
      <button data-align="free" title="自由擺放：拖到便條上任何位置">${icon("move", 15)}</button>
      <span></span>
      <button data-img="delete" title="刪除圖片">${icon("trash", 15)}</button>
    </div>
    <span class="img-handle" title="拖曳調整大小"></span>
  `;
  const dropCaret = document.createElement("div");
  dropCaret.className = "drop-caret";
  dropCaret.hidden = true;
  page.append(frame, dropCaret);
  const handle = frame.querySelector(".img-handle");

  // Free images are absolutely positioned, so the editor must grow to keep them inside the page.
  const fitFree = () => {
    let bottom = 0;
    editor.querySelectorAll('img[data-align="free"]').forEach(image => {
      bottom = Math.max(bottom, image.offsetTop + image.offsetHeight);
    });
    editor.style.minHeight = bottom ? `${bottom + 16}px` : "";
  };

  const place = () => {
    if (!selected?.isConnected) {
      hide();
      return;
    }
    const pageRect = page.getBoundingClientRect();
    const rect = selected.getBoundingClientRect();
    Object.assign(frame.style, {
      left: `${rect.left - pageRect.left}px`,
      top: `${rect.top - pageRect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`
    });
    const align = selected.dataset.align || "center";
    frame.dataset.align = align;
    frame.querySelectorAll("[data-align]").forEach(button => button.classList.toggle("active", button.dataset.align === align));
  };
  const hide = () => {
    selected = null;
    frame.hidden = true;
  };
  const show = image => {
    selected = image;
    frame.hidden = false;
    place();
  };

  // Finds where a dropped image should go in the text, ignoring the image and frame themselves.
  const dropRange = (x, y) => {
    const visibility = selected.style.visibility;
    selected.style.visibility = "hidden";
    frame.hidden = true;
    const range = caretRangeAt(x, y);
    selected.style.visibility = visibility;
    frame.hidden = false;
    if (!range || !editor.contains(range.startContainer) || selected.contains(range.startContainer)) return null;
    return range;
  };

  const showDropCaret = range => {
    if (!range) {
      dropCaret.hidden = true;
      return;
    }
    let rect = range.getClientRects()[0];
    if (!rect || (!rect.width && !rect.height)) {
      const node = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement;
      rect = node.getBoundingClientRect();
    }
    const pageRect = page.getBoundingClientRect();
    Object.assign(dropCaret.style, {
      left: `${rect.left - pageRect.left}px`,
      top: `${rect.top - pageRect.top}px`,
      height: `${Math.max(18, Math.min(rect.height, 40))}px`
    });
    dropCaret.hidden = false;
  };

  const startDrag = (event, image) => {
    if (event.button !== 0) return;
    event.preventDefault();
    show(image);
    const startX = event.clientX;
    const startY = event.clientY;
    const free = image.dataset.align === "free";
    const startLeft = image.offsetLeft;
    const startTop = image.offsetTop;
    let moved = false;
    const move = moveEvent => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!moved) {
        moved = true;
        frame.classList.add("dragging");
      }
      if (free) {
        const width = editor.clientWidth;
        const left = Math.min(Math.max(0, width - image.offsetWidth), Math.max(0, startLeft + dx));
        image.style.left = `${((left / width) * 100).toFixed(2)}%`;
        image.style.top = `${Math.round(Math.max(0, startTop + dy))}px`;
        fitFree();
      } else {
        image.style.transform = `translate(${dx}px, ${dy}px)`;
        image.style.opacity = "0.65";
        showDropCaret(dropRange(moveEvent.clientX, moveEvent.clientY));
      }
      place();
    };
    const up = upEvent => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      frame.classList.remove("dragging");
      dropCaret.hidden = true;
      if (!moved) return;
      if (!free) {
        const range = dropRange(upEvent.clientX, upEvent.clientY);
        image.style.transform = "";
        image.style.opacity = "";
        if (range) range.insertNode(image);
      }
      fitFree();
      place();
      persist(true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  editor.addEventListener("pointerdown", event => {
    if (event.target.tagName === "IMG") startDrag(event, event.target);
  });
  editor.addEventListener("pd-select-image", event => show(event.detail));
  frame.addEventListener("pointerdown", event => {
    if (selected && !event.target.closest(".img-bar, .img-handle")) startDrag(event, selected);
  });
  const onDocumentPointer = event => {
    if (!page.isConnected) {
      document.removeEventListener("pointerdown", onDocumentPointer, true);
      return;
    }
    if (selected && !frame.contains(event.target) && event.target !== selected) hide();
  };
  document.addEventListener("pointerdown", onDocumentPointer, true);
  editor.addEventListener("input", () => {
    fitFree();
    if (selected) place();
  });
  editor.addEventListener("load", fitFree, true);
  editor.addEventListener("dragstart", event => {
    if (event.target.tagName === "IMG") event.preventDefault();
  });
  new ResizeObserver(() => {
    fitFree();
    if (selected) place();
  }).observe(editor);
  frame.addEventListener("mousedown", event => event.preventDefault());

  frame.querySelectorAll("[data-align]").forEach(button => button.addEventListener("click", () => {
    if (!selected) return;
    const align = button.dataset.align;
    if (align === "free" && selected.dataset.align !== "free") {
      // Keep the image where it currently is when switching to free placement.
      const left = selected.offsetLeft;
      const top = selected.offsetTop;
      selected.style.left = `${((left / editor.clientWidth) * 100).toFixed(2)}%`;
      selected.style.top = `${top}px`;
    } else if (align !== "free") {
      selected.style.left = "";
      selected.style.top = "";
    }
    selected.dataset.align = align;
    if (align === "center" && parseFloat(selected.style.width) < 30) selected.style.width = "60%";
    fitFree();
    place();
    persist(true);
  }));
  frame.querySelector('[data-img="delete"]').addEventListener("click", () => {
    if (!selected) return;
    selected.remove();
    hide();
    fitFree();
    persist(true);
  });

  handle.addEventListener("pointerdown", event => {
    if (!selected) return;
    event.preventDefault();
    event.stopPropagation();
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = selected.getBoundingClientRect().width;
    const sign = selected.dataset.align === "right" ? -1 : 1;
    const move = moveEvent => {
      const available = editor.clientWidth;
      const width = Math.min(available, Math.max(MIN_IMAGE_PX, startWidth + sign * (moveEvent.clientX - startX)));
      selected.style.width = `${((width / available) * 100).toFixed(1)}%`;
      selected.style.height = "auto";
      fitFree();
      place();
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      persist(true);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  });

  fitFree();
}

function closeTextMenu(host) {
  const open = host.querySelector(".text-menu");
  if (!open) return;
  if (open.closeMenu) open.closeMenu();
  else open.remove();
}

function openMenu(host, anchor, className, build, editor = null) {
  closeTextMenu(host);
  const menu = document.createElement("div");
  menu.className = `text-menu ${className}`;
  build(menu);
  // Keep the editor selection while clicking inside the menu.
  menu.addEventListener("mousedown", event => {
    if (event.target.tagName !== "INPUT") event.preventDefault();
    event.stopPropagation();
  });
  if (editor) {
    // Text menus dock next to the toolbar, on the side facing the text, so they push the text aside instead of covering it.
    const bar = anchor.parentElement;
    menu.classList.add("docked");
    const textBelow = editor.getBoundingClientRect().top >= bar.getBoundingClientRect().bottom;
    bar.insertAdjacentElement(textBelow ? "afterend" : "beforebegin", menu);
  } else {
    host.appendChild(menu);
    const hostRect = host.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    const left = Math.max(6, Math.min(anchorRect.left - hostRect.left - 8, hostRect.width - menu.offsetWidth - 6));
    menu.style.left = `${left}px`;
    const below = anchorRect.bottom - hostRect.top + 6;
    if (below + menu.offsetHeight > hostRect.height - 6) {
      menu.style.top = `${Math.max(6, anchorRect.top - hostRect.top - menu.offsetHeight - 6)}px`;
    } else {
      menu.style.top = `${below}px`;
    }
  }
  anchor.classList.add("active");
  menu.closeMenu = () => close();
  const close = () => {
    menu.remove();
    anchor.classList.remove("active");
    document.removeEventListener("mousedown", outside, true);
    document.removeEventListener("keydown", escape, true);
  };
  // The menu stays open while the user selects text in the editor, so they can pick text and style it in turns.
  const outside = event => {
    if (!menu.isConnected) return close();
    if (menu.contains(event.target) || anchor.contains(event.target) || editor?.contains(event.target)) return;
    close();
  };
  const escape = event => {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  };
  setTimeout(() => {
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("keydown", escape, true);
  });
  return { close, menu };
}

function run(command, value = null, css = false) {
  document.execCommand("styleWithCSS", false, css);
  document.execCommand(command, false, value);
}

// Character styles need a selection; with only a caret they would silently wait for the next keystroke.
// Apply them to the caret's whole line instead so every click shows a visible result.
function runInline(editor, command, value = null, css = false) {
  const selection = getSelection();
  let expanded = false;
  if (selection.rangeCount && selection.isCollapsed && editor.contains(selection.anchorNode)) {
    selection.modify("move", "backward", "paragraphboundary");
    selection.modify("extend", "forward", "paragraphboundary");
    expanded = !selection.isCollapsed;
  }
  run(command, value, css);
  if (expanded) selection.collapseToEnd();
}

const STATE_COMMANDS = ["bold", "italic", "underline", "strikeThrough", "justifyLeft", "justifyCenter", "justifyRight", "insertUnorderedList", "insertOrderedList"];
const INLINE_COMMANDS = new Set(["bold", "italic", "underline", "strikeThrough", "removeFormat"]);

export function openFormatMenu({ host, anchor, editor, persist, onLink, ensureFocus }) {
  if (host.querySelector(".text-menu.format-menu")) {
    closeTextMenu(host);
    return;
  }
  openMenu(host, anchor, "format-menu", menu => {
    menu.innerHTML = `
      <div class="tm-hint">選取文字再點；沒選取就套用整行</div>
      <div class="tm-row">
        <button data-cmd="bold" title="粗體 (Ctrl+B)">${icon("bold", 16)}</button>
        <button data-cmd="italic" title="斜體 (Ctrl+I)">${icon("italic", 16)}</button>
        <button data-cmd="underline" title="底線 (Ctrl+U)">${icon("underline", 16)}</button>
        <button data-cmd="strikeThrough" title="刪除線">${icon("strike", 16)}</button>
        <span class="tm-sep"></span>
        <button data-cmd="justifyLeft" title="靠左對齊">${icon("alignLeft", 16)}</button>
        <button data-cmd="justifyCenter" title="置中">${icon("alignCenter", 16)}</button>
        <button data-cmd="justifyRight" title="靠右對齊">${icon("alignRight", 16)}</button>
      </div>
      <div class="tm-row">
        <span class="tm-sizes" title="字級">
          ${FONT_SIZES.map(([label, size]) => `<button data-size="${size}" class="size-${size}" title="字級：${label}">${label}</button>`).join("")}
        </span>
        <span class="tm-sep"></span>
        ${TEXT_COLORS.map(color => `<button class="tm-swatch" data-color="${color}" style="--c:${color}" title="文字顏色"></button>`).join("")}
      </div>
      <div class="tm-row">
        <button data-cmd="insertUnorderedList" title="項目符號">${icon("list", 16)}</button>
        <button data-cmd="insertOrderedList" title="編號清單">${icon("olist", 16)}</button>
        <button data-cmd="formatBlock" data-value="blockquote" title="引用">${icon("quote", 16)}</button>
        <button data-link title="插入連結">${icon("link", 16)}</button>
        <span class="tm-sep"></span>
        <button data-cmd="removeFormat" title="清除粗體、顏色、字級等格式" class="tm-text">清除格式</button>
      </div>
    `;
    const refresh = () => {
      if (!menu.isConnected) {
        document.removeEventListener("selectionchange", refresh);
        return;
      }
      const inEditor = editor.contains(getSelection().anchorNode);
      for (const name of STATE_COMMANDS) {
        let on = false;
        try { on = inEditor && document.queryCommandState(name); } catch { /* unsupported command */ }
        menu.querySelector(`[data-cmd="${name}"]`)?.classList.toggle("on", on);
      }
      let size = "";
      try { size = inEditor ? String(document.queryCommandValue("fontSize")) : ""; } catch { /* unsupported command */ }
      menu.querySelectorAll("[data-size]").forEach(button => button.classList.toggle("on", button.dataset.size === size));
    };
    const apply = action => {
      ensureFocus();
      action();
      persist();
      refresh();
    };
    menu.querySelectorAll("[data-cmd]").forEach(button => button.addEventListener("click", () => apply(() => {
      const { cmd, value } = button.dataset;
      if (INLINE_COMMANDS.has(cmd)) runInline(editor, cmd);
      else run(cmd, value || null);
    })));
    menu.querySelectorAll("[data-size]").forEach(button => button.addEventListener("click", () => apply(() => runInline(editor, "fontSize", button.dataset.size))));
    menu.querySelectorAll("[data-color]").forEach(button => button.addEventListener("click", () => apply(() => runInline(editor, "foreColor", button.dataset.color, true))));
    menu.querySelector("[data-link]").addEventListener("click", () => {
      menu.remove();
      onLink();
    });
    document.addEventListener("selectionchange", refresh);
    refresh();
  }, editor);
}

export function openHighlightMenu({ host, anchor, editor, persist, ensureFocus }) {
  if (host.querySelector(".text-menu.highlight-menu")) {
    closeTextMenu(host);
    return;
  }
  openMenu(host, anchor, "highlight-menu", menu => {
    menu.innerHTML = `
      <div class="tm-hint">選取文字再點顏色；沒選取就畫整行</div>
      <div class="tm-row">
        ${HIGHLIGHTS.map(color => `<button class="tm-swatch marker" data-hl="${color}" style="--c:${color}" title="螢光筆"></button>`).join("")}
        <button class="tm-text" data-hl="transparent" title="移除螢光筆">清除</button>
      </div>
    `;
    menu.querySelectorAll("[data-hl]").forEach(button => button.addEventListener("click", () => {
      ensureFocus();
      runInline(editor, "hiliteColor", button.dataset.hl, true);
      persist(true);
    }));
  }, editor);
}
