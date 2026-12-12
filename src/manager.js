import { listen } from "@tauri-apps/api/event";
import {
  addNote, call, flushSaves, isTauri, onStoreChange, onStoreError, removeNote,
  replaceLocalState, saveNote, saveSettings, setLocked, store
} from "./store.js";
import {
  advanceReminder, categoriesOf, createNoteData, dialog, escapeHtml, formatReminder, hashPin, isEmptyNote, noteMedia,
  localDateKey, noteTitle, pad, plainText, toast
} from "./ui.js";
import { bindToolbar, renderAudios, toolbarHtml } from "./editor-kit.js";
import { noteHtml, syncFromEditor } from "./richtext.js";
import { icon } from "./icons.js";
import {
  DEFAULT_STYLE, DEFAULT_THEME, applyNoteLook, isNoteStyle, isTheme, noteLookStyle, noteStyles, presetColors, themes
} from "./themes.js";
import { openLookPopover } from "./color-picker.js";
import { guideHtml } from "./guide.js";

const REMINDER_INTERVAL_MS = 15_000;
const AUTO_BACKUP_INTERVAL_MS = 60 * 60 * 1000;

const app = document.querySelector("#app");

let activeId = null;
let view = "all";
let renderedView = null;
let search = "";
let welcome = false;
let calendarMonth = null;
let editorApi = null;

const isCategoryView = () => view.startsWith("cat:");
const findNote = id => store.notes.find(note => note.id === id);
const noteStyleOf = note => (isNoteStyle(note.style) ? note.style : DEFAULT_STYLE);

function applyTheme() {
  document.body.dataset.theme = isTheme(store.settings.theme) ? store.settings.theme : DEFAULT_THEME;
}

function navItem(id, iconName, label, extra = "") {
  return `<button class="nav-item ${view === id ? "active" : ""}" data-view="${id}">${icon(iconName, 18)}<span>${label}</span>${extra}</button>`;
}

function render() {
  applyTheme();
  // Mirror the current view in the URL so a reload returns to the same page.
  const hash = `#${encodeURIComponent(view)}`;
  if (location.hash !== hash) history.replaceState(null, "", hash);
  if (store.locked) {
    closeEditor({ rerender: false });
    renderLock();
    return;
  }
  const searchFocused = document.activeElement?.id === "searchInput";
  // Re-rendering the same page (e.g. after picking a style) must not jump back to the top.
  const sameView = renderedView === view;
  const contentScroll = sameView ? document.querySelector(".content")?.scrollTop || 0 : 0;
  const sidebarScroll = document.querySelector(".sidebar")?.scrollTop || 0;
  renderedView = view;
  const deskCount = store.notes.filter(note => note.desk?.open).length;
  app.innerHTML = `
    <aside class="sidebar">
      <div class="brand"><span class="brand-mark">${icon("note", 18, 2.2)}</span><span>PaperDesk</span></div>
      <button class="new-note" id="newNote">${icon("plus", 18, 2.4)}<span>新增便條</span><kbd>Alt N</kbd></button>
      <nav>
        ${navItem("all", "grid", "全部便條", `<em>${store.notes.length}</em>`)}
        ${navItem("desk", "window", "桌面上的便條", deskCount ? `<em>${deskCount}</em>` : "")}
        ${navItem("todo", "todos", "待辦清單")}
        ${navItem("calendar", "calendar", "行事曆")}
      </nav>
      <div class="sidebar-section">
        <div class="section-title"><span>分類</span><button id="addCategory" title="新增分類">${icon("plus", 15)}</button></div>
        ${categoriesOf().map(category => `
          <button class="nav-item category ${view === `cat:${category}` ? "active" : ""}" data-view="cat:${escapeHtml(category)}">
            ${icon("tag", 16)}<span>${escapeHtml(category)}</span>
            <em>${store.notes.filter(note => note.category === category).length}</em>
            <i class="cat-more" data-cat-menu="${escapeHtml(category)}" role="button" title="重新命名或刪除「${escapeHtml(category)}」">${icon("more", 15)}</i>
          </button>
        `).join("")}
      </div>
      <div class="sidebar-section sidebar-more">
        ${navItem("appearance", "palette", "外觀風格")}
        ${navItem("guide", "help", "使用說明")}
      </div>
      <div class="sidebar-bottom">
        <button id="lockApp" title="${store.settings.pinHash ? "鎖定或移除 PIN" : "設定 PIN 隱私鎖"}">${icon("lock", 17)}<span>${store.settings.pinHash ? "鎖定" : "隱私鎖"}</span></button>
        <button id="backup" title="匯出備份">${icon("download", 17)}<span>備份</span></button>
        <button id="restore" title="匯入備份">${icon("upload", 17)}<span>還原</span></button>
      </div>
    </aside>
    <main class="main">
      ${["guide", "appearance"].includes(view) ? "" : `
        <header class="topbar">
          <label class="search">${icon("search", 17)}<input id="searchInput" value="${escapeHtml(search)}" placeholder="搜尋便條、內容或分類" /></label>
        </header>
      `}
      <section class="content">
        ${view === "calendar" ? renderCalendar()
          : view === "guide" ? guideHtml({ welcome })
          : view === "appearance" ? renderAppearance()
          : renderNotes()}
      </section>
    </main>
  `;
  bind();
  document.querySelector(".content").scrollTop = contentScroll;
  document.querySelector(".sidebar").scrollTop = sidebarScroll;
  if (searchFocused) {
    const input = document.querySelector("#searchInput");
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }
}

function renderLock() {
  app.innerHTML = `
    <div class="lock-screen">
      <form class="lock-panel" id="unlockForm">
        <span class="lock-mark">${icon("lock", 30, 2)}</span>
        <h1>PaperDesk 已鎖定</h1>
        <p>輸入 PIN 碼解鎖</p>
        <input id="pinInput" type="password" inputmode="numeric" maxlength="8" autocomplete="off" />
        <p class="lock-error" id="lockError"></p>
        <button class="primary" type="submit">${icon("unlock", 16)}解鎖</button>
      </form>
    </div>
  `;
  const input = document.querySelector("#pinInput");
  input.focus();
  document.querySelector("#unlockForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (await hashPin(input.value) === store.settings.pinHash) {
      await setLocked(false);
      render();
    } else {
      document.querySelector("#lockError").textContent = "PIN 碼錯誤";
      input.value = "";
      input.focus();
    }
  });
}

function visibleNotes() {
  let notes = [...store.notes];
  if (view === "todo") {
    notes = notes.filter(note => note.todos?.length);
  } else if (view === "desk") {
    notes = notes.filter(note => note.desk?.open);
  } else if (isCategoryView()) {
    const category = view.slice(4);
    notes = notes.filter(note => note.category === category);
  }
  if (search.trim()) {
    const needle = search.trim().toLowerCase();
    notes = notes.filter(note =>
      `${note.title} ${plainText(note.text, "")} ${note.category} ${(note.todos || []).map(todo => todo.text).join(" ")}`
        .toLowerCase()
        .includes(needle)
    );
  }
  return notes.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);
}

function viewTitle() {
  if (view === "all") return "全部便條";
  if (view === "desk") return "桌面上的便條";
  if (view === "todo") return "待辦清單";
  if (view === "calendar") return "行事曆";
  return view.slice(4);
}

function renderNotes() {
  const notes = visibleNotes();
  return `
    <div class="content-heading">
      <div><h1>${escapeHtml(viewTitle())}</h1><p>${notes.length} 張便條</p></div>
    </div>
    ${notes.length ? `
      <div class="note-grid">
        ${notes.map(note => {
          const todos = note.todos || [];
          const media = noteMedia(note);
          const preview = plainText(note.text, "");
          const done = todos.filter(todo => todo.done).length;
          return `
          <article class="note-card sticky-skin ${note.collapsed ? "collapsed" : ""}" data-id="${note.id}" data-note-style="${noteStyleOf(note)}" style="${noteLookStyle(note)}">
            <i class="look-deco"></i>
            <div class="note-card-top">
              <span class="category-pill">${escapeHtml(note.category || "未分類")}</span>
              ${note.desk?.open ? `<span class="category-pill" title="已貼在桌面上">${icon("window", 12)}桌面</span>` : ""}
              <span class="card-actions">
                <button class="mini-button desk" title="${note.desk?.open ? "在桌面上顯示" : "貼到桌面"}">${icon("window", 15)}</button>
                <button class="mini-button collapse" title="${note.collapsed ? "展開" : "收折"}">${icon(note.collapsed ? "right" : "minus", 15)}</button>
                <button class="mini-button pin ${note.pinned ? "active" : ""}" title="${note.pinned ? "取消置頂" : "置頂"}">${icon("pin", 15)}</button>
              </span>
            </div>
            <h2>${escapeHtml(note.title || "未命名便條")}</h2>
            ${media.thumb ? `<img class="card-thumb" src="${escapeHtml(media.thumb)}" alt="" />` : ""}
            ${preview || (!todos.length && !media.thumb) ? `<p class="note-preview">${escapeHtml(preview || "還沒有寫內容")}</p>` : ""}
            ${todos.length ? `
              <div class="todo-preview">
                ${todos.slice(0, 3).map(todo => `<span class="${todo.done ? "done" : ""}">${icon(todo.done ? "squareCheck" : "square", 14)}${escapeHtml(todo.text || "　")}</span>`).join("")}
                ${todos.length > 3 ? `<span class="more">還有 ${todos.length - 3} 項</span>` : ""}
              </div>
            ` : ""}
            <div class="card-meta">
              ${todos.length ? `<span>${icon("todos", 13)}${done}/${todos.length}</span>` : ""}
              ${note.audios?.length ? `<span>${icon("mic", 13)}${note.audios.length}</span>` : ""}
              ${note.ink?.length ? `<span>${icon("pen", 13)}手寫</span>` : ""}
              ${media.files ? `<span>${icon("clip", 13)}${media.files} 個檔案</span>` : ""}
              ${note.reminder ? `<span>${icon("alarm", 13)}${formatReminder(note.reminder)}${note.repeat ? ` · ${note.repeat === "weekly" ? "每週" : "每天"}` : ""}</span>` : ""}
            </div>
          </article>
        `;
        }).join("")}
      </div>
    ` : `
      <div class="empty">
        <div class="empty-art">${icon(search ? "search" : "note", 40, 1.6)}</div>
        <h2>${search ? "找不到符合的便條" : "這裡還沒有便條"}</h2>
        <p>${search ? "試試其他關鍵字" : "按 Alt + N，隨時在桌面貼上一張"}</p>
        ${search ? "" : `<button class="primary" id="emptyNew">${icon("plus", 16)}建立便條</button>`}
      </div>
    `}
  `;
}

function renderCalendar() {
  const now = new Date();
  const shown = calendarMonth || new Date(now.getFullYear(), now.getMonth(), 1);
  const year = shown.getFullYear();
  const month = shown.getMonth();
  const todayKey = localDateKey(now);
  const isThisMonth = year === now.getFullYear() && month === now.getMonth();
  const first = new Date(year, month, 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const days = [];
  for (let i = 0; i < 42; i++) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    const key = localDateKey(date);
    const items = store.notes.filter(note => note.reminder?.startsWith(key));
    days.push(`
      <div class="calendar-day ${date.getMonth() !== month ? "muted" : ""} ${key === todayKey ? "today" : ""}">
        <div class="day-head"><strong>${date.getDate()}</strong><button class="day-add" data-date="${key}" title="在 ${date.getMonth() + 1}/${date.getDate()} 新增提醒便條">${icon("plus", 14)}</button></div>
        ${items.map(note => `<button class="calendar-item" data-id="${note.id}" style="${noteLookStyle(note)}" title="${escapeHtml(noteTitle(note, "未命名"))}">${escapeHtml(note.reminder.slice(11, 16))} ${escapeHtml(noteTitle(note, "未命名"))}</button>`).join("")}
      </div>
    `);
  }
  return `
    <div class="content-heading">
      <div><h1>${year} 年 ${month + 1} 月</h1><p>有設定提醒的便條會出現在這裡；點日期旁的 ＋ 可以直接新增</p></div>
      <div class="month-nav">
        <button data-month="-1" title="上個月">${icon("left", 18)}</button>
        <button data-month="0" class="${isThisMonth ? "current" : ""}">今天</button>
        <button data-month="1" title="下個月">${icon("right", 18)}</button>
      </div>
    </div>
    <div class="calendar">
      ${["一", "二", "三", "四", "五", "六", "日"].map(day => `<div class="week">${day}</div>`).join("")}
      ${days.join("")}
    </div>
  `;
}

function renderAppearance() {
  const currentTheme = isTheme(store.settings.theme) ? store.settings.theme : DEFAULT_THEME;
  const defaultStyle = isNoteStyle(store.settings.defaultStyle) ? store.settings.defaultStyle : DEFAULT_STYLE;
  const defaultColor = store.settings.defaultColor;
  const sample = { color: defaultColor || presetColors[0], opacity: 1 };
  return `
    <div class="appearance-page ap-book">
      <header class="ap-book-head"><h1>外觀風格</h1></header>
      <section class="ap-book-section">
        <div class="ap-book-label"><h2>介面</h2><p>整個 App 的底色、側邊欄和強調色。</p></div>
        <div class="ap-book-themes">
          ${themes.map(theme => `
            <button class="ap-row ${theme.id === currentTheme ? "active" : ""}" data-theme-pick="${theme.id}" aria-pressed="${theme.id === currentTheme}">
              <span class="ap-radio"></span>
              <span class="ap-row-name"><strong>${escapeHtml(theme.name)}</strong><em>${escapeHtml(theme.desc)}</em></span>
              <span class="ap-strip" data-theme="${theme.id}"><i class="side"></i><i class="main"></i><i class="surface"></i><i class="accent"></i><i class="ink"></i></span>
            </button>
          `).join("")}
        </div>
      </section>
      <section class="ap-book-section">
        <div class="ap-book-label"><h2>新便條</h2><p>按 Alt + N 新增便條時，預設的款式和顏色。</p></div>
        <div class="ap-composer">
          <div class="ap-sample sticky-skin" data-note-style="${defaultStyle}" style="${noteLookStyle(sample)}">
            <i class="look-deco"></i><strong>週五會議</strong><span>準備簡報資料</span><span>寄出議程</span>
          </div>
          <div>
            <div class="ap-field">
              <span class="ap-field-label">款式</span>
              <div class="ap-chips">
                ${noteStyles.map(style => `<button class="ap-chip-btn ${style.id === defaultStyle ? "active" : ""}" data-default-style="${style.id}" aria-pressed="${style.id === defaultStyle}">${escapeHtml(style.name)}</button>`).join("")}
              </div>
            </div>
            <div class="ap-field">
              <span class="ap-field-label">顏色</span>
              <div class="ap-swatches">
                <button class="ap-color auto ${!defaultColor ? "active" : ""}" data-default-color="" aria-pressed="${!defaultColor}">${icon("sparkles", 14)}每張輪流</button>
                ${presetColors.map(color => `<button class="ap-color ${color === defaultColor ? "active" : ""}" data-default-color="${color}" style="background:${color}" title="${color}" aria-label="顏色 ${color}" aria-pressed="${color === defaultColor}"></button>`).join("")}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  `;
}

function bind() {
  document.querySelector("#newNote")?.addEventListener("click", () => createNote());
  document.querySelector("#emptyNew")?.addEventListener("click", () => createNote());
  const searchInput = document.querySelector("#searchInput");
  const onSearch = event => {
    // Re-rendering mid-composition would break Chinese IME input.
    if (event.isComposing) return;
    search = event.target.value;
    render();
  };
  searchInput?.addEventListener("input", onSearch);
  searchInput?.addEventListener("compositionend", onSearch);
  document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", event => {
    if (event.target.closest(".cat-more")) return;
    view = button.dataset.view;
    welcome = false;
    render();
  }));
  document.querySelectorAll("[data-cat-menu]").forEach(button => button.addEventListener("click", event => {
    event.stopPropagation();
    manageCategory(button.dataset.catMenu);
  }));
  document.querySelectorAll("[data-month]").forEach(button => button.addEventListener("click", () => {
    const step = Number(button.dataset.month);
    const now = new Date();
    const base = calendarMonth || new Date(now.getFullYear(), now.getMonth(), 1);
    calendarMonth = step ? new Date(base.getFullYear(), base.getMonth() + step, 1) : null;
    render();
  }));
  document.querySelectorAll(".day-add").forEach(button => button.addEventListener("click", () => {
    createNote({ reminder: `${button.dataset.date}T09:00`, stay: true });
  }));
  document.querySelectorAll(".note-card").forEach(card => {
    const note = findNote(card.dataset.id);
    card.querySelector(".desk").addEventListener("click", event => {
      event.stopPropagation();
      openOnDesk(note);
    });
    card.querySelector(".collapse").addEventListener("click", event => {
      event.stopPropagation();
      note.collapsed = !note.collapsed;
      saveNote(note, { immediate: true });
      render();
    });
    card.querySelector(".pin").addEventListener("click", event => {
      event.stopPropagation();
      note.pinned = !note.pinned;
      saveNote(note, { immediate: true });
      render();
    });
    card.addEventListener("click", () => openEditor(note.id));
  });
  document.querySelectorAll(".calendar-item").forEach(button => button.addEventListener("click", () => openEditor(button.dataset.id)));
  document.querySelector("#addCategory")?.addEventListener("click", addCategory);
  document.querySelector("#lockApp")?.addEventListener("click", onLockClick);
  document.querySelector("#backup")?.addEventListener("click", backup);
  document.querySelector("#restore")?.addEventListener("click", restore);
  document.querySelector("#guideStart")?.addEventListener("click", () => {
    welcome = false;
    view = "all";
    render();
  });
  document.querySelectorAll("[data-theme-pick]").forEach(button => button.addEventListener("click", async () => {
    store.settings.theme = button.dataset.themePick;
    render();
    await saveSettings();
  }));
  document.querySelectorAll("[data-default-style]").forEach(button => button.addEventListener("click", async () => {
    store.settings.defaultStyle = button.dataset.defaultStyle;
    render();
    await saveSettings();
  }));
  document.querySelectorAll("[data-default-color]").forEach(button => button.addEventListener("click", async () => {
    store.settings.defaultColor = button.dataset.defaultColor;
    render();
    await saveSettings();
  }));
}

async function createNote({ desk = false, reminder = "", stay = false } = {}) {
  if (store.locked) {
    if (isTauri) call("show_main_window");
    return null;
  }
  const available = categoriesOf();
  const category = isCategoryView() ? view.slice(4) : available.includes("工作") ? "工作" : available[0] || "";
  const note = createNoteData({ category, desk: desk && isTauri });
  note.reminder = reminder;
  await addNote(note);
  if (!stay && ["guide", "appearance", "calendar"].includes(view)) view = "all";
  render();
  if (desk && isTauri) {
    await call("open_note_window", { id: note.id });
  } else {
    openEditor(note.id);
  }
  return note;
}

async function openOnDesk(note) {
  if (!isTauri) {
    toast({ title: "貼到桌面僅在桌面版可用" });
    return;
  }
  note.desk = { ...(note.desk || {}), open: true };
  await saveNote(note, { immediate: true });
  await call("open_note_window", { id: note.id });
  render();
}

async function addCategory() {
  const name = (await dialog({ title: "新增分類", input: true, placeholder: "分類名稱", confirmText: "新增" }))?.trim();
  if (!name) return;
  if (!categoriesOf().includes(name)) {
    store.settings.categories.push(name);
    store.settings.removedCategories = store.settings.removedCategories.filter(item => item !== name);
    await saveSettings();
  }
  view = `cat:${name}`;
  render();
}

async function manageCategory(name) {
  const count = store.notes.filter(note => note.category === name).length;
  const choice = await dialog({
    title: `分類「${name}」`,
    message: count ? `目前有 ${count} 張便條在這個分類。` : "這個分類目前沒有便條。",
    actions: [
      { label: "取消", value: null },
      { label: "刪除分類", value: "delete" },
      { label: "重新命名", value: "rename", primary: true }
    ]
  });
  if (choice === "rename") {
    const next = (await dialog({ title: "重新命名分類", input: true, value: name, confirmText: "儲存" }))?.trim();
    if (!next || next === name) return;
    for (const note of store.notes.filter(item => item.category === name)) {
      note.category = next;
      saveNote(note, { immediate: true });
    }
    store.settings.categories = [...new Set(store.settings.categories.map(item => (item === name ? next : item)).concat(next))];
    store.settings.removedCategories = [...new Set([...store.settings.removedCategories.filter(item => item !== next), name])];
    if (view === `cat:${name}`) view = `cat:${next}`;
  } else if (choice === "delete") {
    if (count) {
      const confirmed = await dialog({
        title: `刪除分類「${name}」？`,
        message: `便條不會被刪除，${count} 張便條會改成「未分類」，仍然可以在「全部便條」找到。`,
        confirmText: "刪除分類",
        danger: true
      });
      if (!confirmed) return;
    }
    for (const note of store.notes.filter(item => item.category === name)) {
      note.category = "";
      saveNote(note, { immediate: true });
    }
    store.settings.categories = store.settings.categories.filter(item => item !== name);
    store.settings.removedCategories = [...new Set([...store.settings.removedCategories, name])];
    if (view === `cat:${name}`) view = "all";
  } else {
    return;
  }
  await saveSettings();
  render();
}

function closeEditor({ rerender = true } = {}) {
  const editor = document.querySelector(".editor");
  if (!editor) return;
  flushSaves();
  editor.remove();
  const note = findNote(activeId);
  activeId = null;
  editorApi = null;
  // A note that was opened and left empty is discarded instead of cluttering the list.
  if (note && isEmptyNote(note) && !note.desk?.open) {
    removeNote(note.id).then(() => rerender && render());
    return;
  }
  if (rerender) render();
}

function openEditor(id) {
  const note = findNote(id);
  if (!note || store.locked) return;
  activeId = id;
  document.querySelector(".editor")?.remove();
  const editor = document.createElement("div");
  editor.className = "editor";
  editor.innerHTML = `
    <div class="editor-backdrop"></div>
    <section class="editor-panel sticky-skin">
      <i class="look-deco"></i>
      <header class="editor-header">
        <button class="icon-button close-editor" title="關閉 (Esc)">${icon("x", 20)}</button>
        <div class="editor-tools">
          <button id="lookNote" data-look-trigger title="顏色與款式">${icon("palette", 17)}</button>
          <button id="deskNote" title="貼到桌面">${icon("window", 17)}</button>
          <button id="togglePinEditor" class="${note.pinned ? "active" : ""}" title="在列表中置頂">${icon("pin", 17)}</button>
          <button id="deleteNote" class="danger-hover" title="刪除">${icon("trash", 17)}</button>
        </div>
      </header>
      <div class="editor-body">
        <input class="title-input" id="titleInput" value="${escapeHtml(note.title)}" placeholder="未命名便條" />
        <div class="meta-row">
          <label class="meta-field">${icon("tag", 15)}<select id="categoryInput"><option value="" ${!note.category ? "selected" : ""}>未分類</option>${categoriesOf().map(category => `<option value="${escapeHtml(category)}" ${category === note.category ? "selected" : ""}>${escapeHtml(category)}</option>`).join("")}</select></label>
          <label class="meta-field">${icon("alarm", 15)}<input id="reminderInput" type="datetime-local" value="${note.reminder || ""}" /></label>
          <label class="meta-field">${icon("repeat", 15)}<select id="repeatInput" title="重複頻率">
            <option value="" ${!note.repeat ? "selected" : ""}>不重複</option>
            <option value="daily" ${note.repeat === "daily" ? "selected" : ""}>每天</option>
            <option value="weekly" ${note.repeat === "weekly" ? "selected" : ""}>每週</option>
          </select></label>
        </div>
        <div class="formatbar">${toolbarHtml()}</div>
        <div class="page editor-page">
          <div id="textEditor" class="text-editor" contenteditable="true" data-placeholder="寫點什麼…">${noteHtml(note)}</div>
        </div>
        <div id="audioList"></div>
      </div>
    </section>
  `;
  document.body.appendChild(editor);
  const panel = editor.querySelector(".editor-panel");
  applyNoteLook(panel, note);
  const textEditor = panel.querySelector("#textEditor");
  const audioList = panel.querySelector("#audioList");

  const persist = (immediate = false) => {
    if (!panel.isConnected) {
      saveNote(note, { immediate });
      return;
    }
    note.title = panel.querySelector("#titleInput").value;
    note.category = panel.querySelector("#categoryInput").value;
    note.reminder = panel.querySelector("#reminderInput").value;
    note.repeat = panel.querySelector("#repeatInput").value;
    syncFromEditor(note, textEditor);
    note.updatedAt = Date.now();
    saveNote(note, { immediate });
  };

  renderAudios(audioList, note, persist);
  editorApi = bindToolbar(panel.querySelector(".formatbar"), {
    editor: textEditor, page: panel.querySelector(".page"), host: panel, note, persist, audioContainer: audioList
  });

  panel.addEventListener("input", event => {
    if (!event.target.closest(".look-popover, .text-menu")) persist();
  });
  ["#categoryInput", "#reminderInput", "#repeatInput"].forEach(selector => {
    panel.querySelector(selector).addEventListener("change", () => persist(true));
  });
  panel.querySelector(".close-editor").addEventListener("click", () => closeEditor());
  editor.querySelector(".editor-backdrop").addEventListener("click", () => closeEditor());
  editor.addEventListener("keydown", event => {
    if (event.key === "Escape" && !document.querySelector(".dialog, .look-popover, .text-menu, .ink-bar")) closeEditor();
  });
  let look = null;
  panel.querySelector("#lookNote").addEventListener("click", () => {
    if (look) {
      look.close();
      return;
    }
    look = openLookPopover(panel, note, final => {
      applyNoteLook(panel, note);
      note.updatedAt = Date.now();
      saveNote(note, { immediate: final });
    }, { onClose: () => { look = null; } });
  });
  panel.querySelector("#deskNote").addEventListener("click", () => {
    persist(true);
    // Editing the same note in two places at once would overwrite changes, so hand it over to the desktop.
    closeEditor({ rerender: false });
    openOnDesk(note);
  });
  panel.querySelector("#deleteNote").addEventListener("click", async () => {
    const confirmed = await dialog({ title: "刪除這張便條？", message: "刪除後無法復原，桌面上的這張便條也會一併關閉。", confirmText: "刪除", danger: true });
    if (!confirmed) return;
    document.querySelector(".editor")?.remove();
    activeId = null;
    await removeNote(id);
    render();
  });
  panel.querySelector("#togglePinEditor").addEventListener("click", event => {
    note.pinned = !note.pinned;
    event.currentTarget.classList.toggle("active", note.pinned);
    persist(true);
  });
  // A brand-new note starts with the cursor in the title; an existing one in the text.
  if (isEmptyNote(note)) panel.querySelector("#titleInput").focus();
}

async function onLockClick() {
  if (!store.settings.pinHash) {
    const pin = await dialog({ title: "設定 PIN 碼", message: "輸入 4–8 位數字。設定後，開啟 App 或按「鎖定」時都需要 PIN 才能查看便條，桌面上的便條也會一起隱藏內容。", input: true, inputType: "password", confirmText: "下一步" });
    if (pin === null) return;
    if (!/^\d{4,8}$/.test(pin)) {
      toast({ title: "PIN 碼需為 4–8 位數字", tone: "error" });
      return;
    }
    const again = await dialog({ title: "再輸入一次 PIN 碼", input: true, inputType: "password", confirmText: "設定" });
    if (again === null) return;
    if (again !== pin) {
      toast({ title: "兩次輸入的 PIN 碼不一致", tone: "error" });
      return;
    }
    store.settings.pinHash = await hashPin(pin);
    await saveSettings();
    render();
    toast({ title: "PIN 已設定", body: "按左下角「鎖定」即可隨時鎖住。" });
    return;
  }
  const choice = await dialog({
    title: "隱私鎖",
    message: "鎖定後需要輸入 PIN 才能查看便條。",
    actions: [
      { label: "取消", value: null },
      { label: "移除 PIN", value: "remove" },
      { label: "立即鎖定", value: "lock", primary: true }
    ]
  });
  if (choice === "lock") {
    flushSaves();
    await setLocked(true);
    render();
  } else if (choice === "remove") {
    const pin = await dialog({ title: "輸入目前的 PIN 碼", input: true, inputType: "password", confirmText: "移除 PIN", danger: true });
    if (pin === null) return;
    if (await hashPin(pin) !== store.settings.pinHash) {
      toast({ title: "PIN 碼錯誤", tone: "error" });
      return;
    }
    store.settings.pinHash = "";
    await saveSettings();
    render();
    toast({ title: "已移除 PIN" });
  }
}

function backupFileName() {
  const now = new Date();
  return `paperdesk-backup-${localDateKey(now)}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.json`;
}

async function backup() {
  flushSaves();
  const fileName = backupFileName();
  if (isTauri) {
    try {
      const path = await call("export_backup", { fileName });
      toast({ title: "備份完成", body: path, sticky: true });
    } catch (error) {
      toast({ title: "備份失敗", body: String(error), tone: "error", sticky: true });
    }
    return;
  }
  const contents = JSON.stringify({ version: 2, notes: store.notes, settings: store.settings }, null, 2);
  const url = URL.createObjectURL(new Blob([contents], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function restore() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json,.json";
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    const contents = await file.text();
    let data;
    try {
      data = JSON.parse(contents);
      if (!Array.isArray(data.notes)) throw new Error("Invalid backup");
    } catch {
      toast({ title: "備份檔格式無效", tone: "error" });
      return;
    }
    const confirmed = await dialog({
      title: "還原備份？",
      message: `將以備份中的 ${data.notes.length} 張便條取代目前的 ${store.notes.length} 張便條，桌面上的便條會依備份重新開啟。`,
      confirmText: "還原",
      danger: true
    });
    if (!confirmed) return;
    closeEditor({ rerender: false });
    try {
      if (isTauri) {
        await call("import_backup", { contents });
      } else {
        await replaceLocalState(data.notes, data.settings);
        render();
      }
      toast({ title: "備份已還原" });
    } catch (error) {
      toast({ title: "還原失敗", body: String(error), tone: "error", sticky: true });
    }
  };
  input.click();
}

function showReminder(note, index) {
  if (isTauri) {
    call("show_reminder", { id: note.id, index }).catch(error => console.warn(error));
    return;
  }
  const locked = store.locked;
  toast({
    title: locked ? "PaperDesk 提醒" : noteTitle(note, "便條提醒"),
    body: locked ? "解鎖後查看內容" : plainText(note.text, "到了提醒時間"),
    sticky: true,
    tone: "reminder",
    actions: locked ? [] : [{ label: "開啟", run: () => openEditor(note.id) }]
  });
}

function checkReminders() {
  const now = Date.now();
  const editingId = document.querySelector(".editor") ? activeId : null;
  let fired = 0;
  for (const note of store.notes) {
    let fire = false;
    if (note.snoozeAt && note.snoozeAt <= now) {
      delete note.snoozeAt;
      fire = true;
    }
    // Skip the note being edited so half-typed reminder times don't fire.
    if (note.reminder && note.id !== editingId) {
      const time = new Date(note.reminder).getTime();
      if (!Number.isNaN(time) && time <= now && note._notifiedAt !== time) {
        note._notifiedAt = time;
        if (note.repeat) note.reminder = advanceReminder(note.reminder, note.repeat, now);
        fire = true;
      }
    }
    if (!fire) continue;
    saveNote(note, { immediate: true });
    showReminder(note, fired++);
  }
  if (fired && !document.querySelector(".editor")) render();
}

function reopenDeskNotes() {
  for (const note of store.notes) {
    if (note.desk?.open) call("open_note_window", { id: note.id }).catch(error => console.warn(error));
  }
}

function autoBackup() {
  call("auto_backup", { dateKey: localDateKey(new Date()) }).catch(error => console.warn(error));
}

export async function startManager() {
  // Dropping files on the note list (with no note open) starts a new note holding them.
  const carriesFiles = event => [...(event.dataTransfer?.types || [])].includes("Files");
  let dropDepth = 0;
  app.addEventListener("dragenter", event => {
    if (!carriesFiles(event) || document.querySelector(".editor") || store.locked) return;
    dropDepth++;
    app.classList.add("app-drop");
  });
  app.addEventListener("dragleave", event => {
    if (!carriesFiles(event)) return;
    dropDepth = Math.max(0, dropDepth - 1);
    if (!dropDepth) app.classList.remove("app-drop");
  });
  app.addEventListener("dragover", event => {
    if (!carriesFiles(event) || document.querySelector(".editor") || store.locked) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  app.addEventListener("drop", async event => {
    dropDepth = 0;
    app.classList.remove("app-drop");
    if (!carriesFiles(event) || document.querySelector(".editor") || store.locked) return;
    event.preventDefault();
    const files = [...event.dataTransfer.files];
    const note = await createNote({ stay: view === "calendar" });
    if (note && editorApi) await editorApi.insertFiles(files);
  });
  onStoreError(error => {
    if (document.querySelector(".toast.error")) return;
    toast({ title: "儲存失敗，最近的變更可能沒有存到", body: String(error?.message || error), tone: "error", sticky: true });
  });
  onStoreChange((kind, id) => {
    if (kind === "deleted" && id === activeId) {
      document.querySelector(".editor")?.remove();
      activeId = null;
    }
    if (kind === "replaced") {
      document.querySelector(".editor")?.remove();
      activeId = null;
      reopenDeskNotes();
    }
    // Keep an open editor in sync with changes made on the desktop note.
    if (kind === "note" && id === activeId) {
      const panel = document.querySelector(".editor-panel");
      if (panel && !document.hasFocus()) {
        openEditor(id);
      } else if (panel) {
        applyNoteLook(panel, findNote(id));
      }
    }
    render();
  });
  const savedView = decodeURIComponent(location.hash.slice(1));
  const hasSavedView = ["all", "desk", "todo", "calendar", "appearance", "guide"].includes(savedView) || savedView.startsWith("cat:");
  if (hasSavedView) view = savedView;
  if (!store.settings.guideSeen && !hasSavedView) {
    welcome = true;
    view = "guide";
    store.settings.guideSeen = true;
    saveSettings();
  }
  render();
  checkReminders();
  setInterval(checkReminders, REMINDER_INTERVAL_MS);
  if (isTauri) {
    await listen("global-new-note", () => createNote({ desk: true }));
    reopenDeskNotes();
    autoBackup();
    setInterval(autoBackup, AUTO_BACKUP_INTERVAL_MS);
  } else {
    window.addEventListener("keydown", event => {
      if (event.altKey && event.key.toLowerCase() === "n" && !store.locked && !document.querySelector(".dialog")) {
        event.preventDefault();
        createNote();
      }
    });
  }
}
