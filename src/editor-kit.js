import { call, isTauri } from "./store.js";
import { icon } from "./icons.js";
import { dialog, escapeHtml, formatDuration, formatSize, mediaUrl, toast, uid } from "./ui.js";
import { caretRangeAt, insertChecklist, openFormatMenu, openHighlightMenu, setupRichText } from "./richtext.js";
import { createInk } from "./ink.js";

const MAX_IMAGE_SIZE = 1600;
const MAX_RECORDING_MS = 5 * 60 * 1000;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const NEW_IMAGE_WIDTH = "45%";

let activeRecording = null;

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function storeMedia(blob, extension) {
  const dataUrl = await blobToDataUrl(blob);
  if (!isTauri) return { data: dataUrl };
  const file = `${uid()}.${extension}`;
  await call("save_media", { name: file, data: dataUrl.slice(dataUrl.indexOf(",") + 1) });
  return { file };
}

function fileExtension(name) {
  const match = /\.([A-Za-z0-9]{1,10})$/.exec(name || "");
  return match ? match[1].toLowerCase() : "bin";
}

async function createFileChip(file) {
  const dataUrl = await blobToDataUrl(file);
  const chip = document.createElement("span");
  chip.className = "file-chip";
  chip.contentEditable = "false";
  chip.dataset.name = file.name;
  chip.dataset.size = String(file.size);
  if (isTauri) {
    chip.dataset.file = await call("save_attachment", { ext: fileExtension(file.name), data: dataUrl.slice(dataUrl.indexOf(",") + 1) });
  } else {
    chip.dataset.href = dataUrl;
  }
  chip.title = "點一下開啟";
  chip.innerHTML = `${icon("clip", 14)}<b>${escapeHtml(file.name)}</b><small>${formatSize(file.size)}</small>`;
  return chip;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("無法讀取這張圖片"));
    };
    image.src = url;
  });
}

async function compressImage(file) {
  const image = await loadImage(file);
  const scale = Math.min(1, MAX_IMAGE_SIZE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.85));
}

export function toolbarHtml({ reminder = false } = {}) {
  return `
    <button data-action="format" title="文字格式：粗體、字級、顏色、對齊、清單、連結">${icon("type", 17)}</button>
    <button data-action="highlight" title="螢光筆：選取文字後畫重點">${icon("highlighter", 17)}</button>
    <button data-action="checklist" title="插入待辦勾選框（可放在任何位置）">${icon("squareCheck", 17)}</button>
    <label class="tool-file" title="插入圖片（也可以直接把圖片拖進來或貼上）">${icon("image", 17)}<input type="file" accept="image/*" multiple data-action="image" /></label>
    <label class="tool-file" title="附加檔案（也可以直接把檔案拖進來）">${icon("clip", 17)}<input type="file" multiple data-action="attach" /></label>
    <button data-action="ink" title="手寫：用滑鼠或觸控筆畫畫、圈重點">${icon("pen", 17)}</button>
    <button data-action="record" title="錄製語音備忘">${icon("mic", 17)}</button>
    ${reminder ? `<button data-action="reminder" title="提醒">${icon("alarm", 17)}</button>` : ""}
    <span class="tool-gap"></span>
    <button data-command="undo" title="復原 (Ctrl+Z)">${icon("undo", 16)}</button>
    <button data-command="redo" title="重做 (Ctrl+Y)">${icon("redo", 16)}</button>
  `;
}

// Wires the toolbar to the editor. `page` is the scrolling wrapper that hosts the ink layer and image frame.
export function bindToolbar(bar, { editor, page, host, note, persist, onReminder, audioContainer }) {
  setupRichText({ editor, page, persist });
  const ink = createInk({ page, barHost: host, note, persist });
  bar.querySelector('[data-action="ink"]').addEventListener("click", () => ink.toggle());
  ink.onToggle(on => bar.querySelector('[data-action="ink"]').classList.toggle("active", on));

  let range = null;
  const remember = () => {
    const selection = getSelection();
    if (selection.rangeCount && editor.contains(selection.anchorNode)) range = selection.getRangeAt(0).cloneRange();
  };
  ["keyup", "mouseup", "input", "blur"].forEach(type => editor.addEventListener(type, remember));
  const restore = () => {
    editor.focus();
    if (!range) return;
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  };
  const ensureFocus = () => {
    if (!editor.contains(document.activeElement) && document.activeElement !== editor) restore();
  };

  // Keep focus and selection in the editor when a toolbar button is pressed.
  bar.querySelectorAll("button").forEach(button => button.addEventListener("mousedown", event => event.preventDefault()));
  bar.querySelectorAll("[data-command]").forEach(button => button.addEventListener("click", () => {
    ensureFocus();
    document.execCommand(button.dataset.command, false, null);
    persist();
  }));

  const insertLink = async () => {
    const saved = range;
    const value = (await dialog({ title: "插入連結", input: true, placeholder: "https://", confirmText: "插入" }))?.trim();
    if (!value) return;
    const href = /^(https?:|mailto:)/i.test(value) ? value : `https://${value}`;
    range = saved;
    restore();
    if (!range || range.collapsed) {
      document.execCommand("insertHTML", false, `<a href="${escapeHtml(href)}" title="Ctrl + 點擊開啟連結">${escapeHtml(value)}</a>&nbsp;`);
    } else {
      document.execCommand("createLink", false, href);
    }
    persist();
  };

  const formatButton = bar.querySelector('[data-action="format"]');
  formatButton.addEventListener("click", () => openFormatMenu({ host, anchor: formatButton, editor, persist, onLink: insertLink, ensureFocus }));
  const highlightButton = bar.querySelector('[data-action="highlight"]');
  highlightButton.addEventListener("click", () => openHighlightMenu({ host, anchor: highlightButton, editor, persist, ensureFocus }));
  bar.querySelector('[data-action="checklist"]').addEventListener("click", () => {
    ensureFocus();
    insertChecklist(editor);
    persist(true);
  });
  bar.querySelector('[data-action="reminder"]')?.addEventListener("click", onReminder);

  const placeNode = (node, at) => {
    const target = at && editor.contains(at.startContainer) ? at : null;
    if (target) {
      target.collapse(false);
      target.insertNode(node);
      target.setStartAfter(node);
      target.collapse(true);
      return target;
    }
    // No position given: start a new line at the end of the note.
    const line = document.createElement("div");
    line.appendChild(node);
    editor.appendChild(line);
    const after = document.createRange();
    after.setStartAfter(node);
    after.collapse(true);
    return after;
  };

  // Inserts dropped, pasted or picked files: images become pictures, anything else an attachment chip.
  const insertFiles = async (files, at = null) => {
    let cursor = at || (range && editor.contains(range.startContainer) ? range.cloneRange() : null);
    let lastImage = null;
    for (const file of files) {
      if (file.size > MAX_FILE_BYTES) {
        toast({ title: `「${file.name}」太大了`, body: `單一檔案上限 ${formatSize(MAX_FILE_BYTES)}。`, tone: "error" });
        continue;
      }
      try {
        if (file.type.startsWith("image/")) {
          const media = await storeMedia(await compressImage(file), "webp");
          const image = document.createElement("img");
          if (media.file) image.dataset.media = media.file;
          image.src = mediaUrl(media);
          image.dataset.align = "left";
          image.style.width = NEW_IMAGE_WIDTH;
          cursor = placeNode(image, cursor);
          lastImage = image;
        } else {
          const chip = await createFileChip(file);
          cursor = placeNode(chip, cursor);
          cursor = placeNode(document.createTextNode("\u00a0"), cursor);
        }
      } catch (error) {
        toast({ title: `無法加入「${file.name}」`, body: String(error.message || error), tone: "error" });
      }
    }
    persist(true);
    if (lastImage) {
      const select = () => editor.dispatchEvent(new CustomEvent("pd-select-image", { detail: lastImage }));
      if (lastImage.complete) select();
      else lastImage.addEventListener("load", select, { once: true });
    }
  };

  bar.querySelector('input[data-action="image"]').addEventListener("change", async event => {
    const files = [...event.target.files];
    event.target.value = "";
    if (files.length) await insertFiles(files);
  });
  bar.querySelector('input[data-action="attach"]')?.addEventListener("change", async event => {
    const files = [...event.target.files];
    event.target.value = "";
    if (files.length) await insertFiles(files);
  });

  const hasFiles = event => [...(event.dataTransfer?.types || [])].includes("Files");
  let dragDepth = 0;
  host.addEventListener("dragenter", event => {
    if (!hasFiles(event)) return;
    dragDepth++;
    host.classList.add("drop-target");
  });
  host.addEventListener("dragleave", event => {
    if (!hasFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) host.classList.remove("drop-target");
  });
  host.addEventListener("dragover", event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  host.addEventListener("drop", event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepth = 0;
    host.classList.remove("drop-target");
    const onText = editor.contains(event.target);
    const at = onText ? caretRangeAt(event.clientX, event.clientY) : null;
    insertFiles([...event.dataTransfer.files], at && editor.contains(at.startContainer) ? at : null);
  });
  editor.addEventListener("paste", event => {
    const files = [...(event.clipboardData?.files || [])];
    if (!files.length) return;
    event.preventDefault();
    remember();
    insertFiles(files);
  });

  const recordButton = bar.querySelector('[data-action="record"]');
  const showRecordingState = () => {
    const mine = activeRecording?.note === note;
    recordButton.classList.toggle("recording", mine);
    recordButton.innerHTML = mine
      ? `<span class="rec-dot"></span>${formatDuration((Date.now() - activeRecording.startedAt) / 1000)}`
      : icon("mic", 17);
    recordButton.title = mine ? "停止錄音" : "錄製語音備忘";
  };
  const ticker = setInterval(() => {
    if (!recordButton.isConnected) {
      clearInterval(ticker);
      return;
    }
    showRecordingState();
  }, 500);
  showRecordingState();
  recordButton.addEventListener("click", async () => {
    if (activeRecording) {
      if (activeRecording.note === note) activeRecording.recorder.stop();
      else toast({ title: "另一張便條正在錄音", tone: "error" });
      return;
    }
    await startRecording(note, async clip => {
      note.audios = [...(note.audios || []), clip];
      persist(true);
      if (audioContainer?.isConnected) renderAudios(audioContainer, note, persist);
    });
    showRecordingState();
  });
  return { ink, insertFiles };
}

async function startRecording(note, onClip) {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    toast({ title: "此環境不支援錄音", tone: "error" });
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    toast({ title: "無法使用麥克風", body: "請確認已連接麥克風，並允許 PaperDesk 使用。", tone: "error" });
    return;
  }
  const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined);
  const chunks = [];
  const startedAt = Date.now();
  const limit = setTimeout(() => recorder.state === "recording" && recorder.stop(), MAX_RECORDING_MS);
  recorder.ondataavailable = event => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.onstop = async () => {
    clearTimeout(limit);
    stream.getTracks().forEach(track => track.stop());
    activeRecording = null;
    if (!chunks.length) return;
    try {
      const media = await storeMedia(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }), "webm");
      await onClip({ id: uid(), ...media, duration: Math.round((Date.now() - startedAt) / 1000), createdAt: Date.now() });
    } catch (error) {
      toast({ title: "儲存錄音失敗", body: String(error.message || error), tone: "error" });
    }
  };
  activeRecording = { note, recorder, startedAt };
  recorder.start();
}

export function renderAudios(container, note, persist) {
  const audios = note.audios || [];
  container.innerHTML = audios.map(audio => `
    <div class="audio-row" data-id="${escapeHtml(audio.id)}">
      ${icon("mic", 15)}
      <audio controls preload="metadata" src="${escapeHtml(mediaUrl(audio))}"></audio>
      <span>${formatDuration(audio.duration)}</span>
      <button class="audio-remove" title="刪除語音">${icon("trash", 14)}</button>
    </div>
  `).join("");
  container.querySelectorAll(".audio-row").forEach(row => {
    row.querySelector(".audio-remove").addEventListener("click", async () => {
      const confirmed = await dialog({ title: "刪除這段語音？", message: "刪除後無法從便條中復原。", confirmText: "刪除", danger: true });
      if (!confirmed) return;
      note.audios = (note.audios || []).filter(audio => audio.id !== row.dataset.id);
      persist(true);
      renderAudios(container, note, persist);
    });
  });
}
