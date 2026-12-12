import "./styles.css";
import { call, initStore, isTauri } from "./store.js";
import { startManager } from "./manager.js";
import { startSticky } from "./sticky.js";
import { startReminder } from "./reminder.js";
import { toast } from "./ui.js";

const view = window.__PAPERDESK_VIEW__ || { mode: "main" };
document.body.dataset.mode = view.mode;

function openAttachment(chip) {
  if (isTauri && chip.dataset.file) {
    call("open_attachment", { file: chip.dataset.file }).catch(error => {
      toast({ title: "無法開啟檔案", body: String(error), tone: "error" });
    });
    return;
  }
  if (chip.dataset.href) {
    const link = document.createElement("a");
    link.href = chip.dataset.href;
    link.download = chip.dataset.name || "file";
    link.click();
  }
}

document.addEventListener("click", event => {
  const chip = event.target.closest?.(".file-chip");
  if (chip) {
    event.preventDefault();
    openAttachment(chip);
    return;
  }
  // Links inside editors open with Ctrl+click; never let them navigate the app window itself.
  const link = event.target.closest?.("a[href]");
  if (!link) return;
  event.preventDefault();
  if (link.closest("[contenteditable=true]") && !(event.ctrlKey || event.metaKey)) return;
  if (isTauri) {
    call("open_link", { url: link.href }).catch(error => console.warn(error));
  } else {
    window.open(link.href, "_blank", "noopener");
  }
});

// A file dropped anywhere no handler claims must not replace the app with the file itself.
const carriesFiles = event => [...(event.dataTransfer?.types || [])].includes("Files");
window.addEventListener("dragover", event => {
  if (carriesFiles(event)) event.preventDefault();
});
window.addEventListener("drop", event => {
  if (carriesFiles(event)) event.preventDefault();
});

async function main() {
  await initStore({ migrate: view.mode === "main" });
  if (view.mode === "note") {
    await startSticky(view.id);
  } else if (view.mode === "reminder") {
    await startReminder(view);
  } else {
    await startManager();
  }
}

main().catch(error => {
  console.error(error);
  document.querySelector("#app").textContent = `PaperDesk 啟動失敗：${error?.message || error}`;
});
