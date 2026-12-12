# PaperDesk 桌面便利貼

把想法貼在看得到的地方。PaperDesk 是一個 **Windows 本機桌面便利貼工具**：便條可以直接貼在桌面上、收到螢幕邊緣，也能設定提醒、畫重點、手寫、插入圖片和檔案。

所有資料**只存在你自己的電腦**，不需要帳號、不連網路、不上傳雲端。

![PaperDesk 主畫面](docs/main.png)

---

## 下載與安裝

執行檔放在 [`release/`](release/) 資料夾，兩種任選一種：

| 檔案 | 說明 |
| --- | --- |
| [`PaperDesk.exe`](release/PaperDesk.exe) | **免安裝版**，下載後直接雙擊執行 |
| [`PaperDesk_0.1.0_x64-setup.exe`](release/PaperDesk_0.1.0_x64-setup.exe) | **安裝版**，會建立開始功能表捷徑，也可以從「新增或移除程式」解除安裝 |

> **系統需求**：Windows 10 / 11（64 位元）。需要 Microsoft Edge WebView2 執行階段，Windows 11 和大部分 Windows 10 已經內建；安裝版會在缺少時自動安裝。
>
> 第一次執行時，Windows SmartScreen 可能顯示「Windows 已保護您的電腦」，這是因為執行檔沒有數位簽章。請點「其他資訊」→「仍要執行」。

---

## 功能一覽

### 便條
- **一鍵新增**：不管正在用什麼程式，按 <kbd>Alt</kbd> + <kbd>N</kbd> 就會跳出一張新便條。
- **貼在桌面上**：便條就像真的便利貼一樣待在桌面，位置和大小都會記住；可以設定「永遠在最上層」。
- **收到螢幕邊緣**：把便條拖到螢幕左右邊緣，會縮成一個小標籤，點一下就展開。
- **系統匣常駐**：關掉主視窗後仍在右下角系統匣，可以設定開機自動啟動。

### 編輯
- **文字格式**：粗體、斜體、底線、刪除線、對齊、字級、文字顏色、項目符號與編號清單、引用、連結。
  沒選取文字時，格式會直接套用到游標所在的那一行。
- **螢光筆**：五種顏色幫文字畫重點。
- **待辦勾選框**：可以插在內文任何位置，勾選後自動畫刪除線。
- **圖片**：直接拖進來、貼上（<kbd>Ctrl</kbd> + <kbd>V</kbd>）或從按鈕插入；可以拖曳移動、縮放，並設定文字繞圖。
- **附件**：把 PDF、Word 等檔案拖進便條，會變成附件標籤，點一下就用電腦上的預設程式開啟。
- **手寫**：用滑鼠或觸控筆直接在便條上畫圖、圈重點。
- **語音備忘**：錄一段語音存在便條裡。

![編輯畫面與文字格式列](docs/editor.png)

### 整理
- **分類**：內建「工作、生活、靈感」，可以新增、改名或刪除分類。
- **待辦清單**：集中查看所有便條裡的待辦事項。
- **行事曆**：依日期查看有提醒的便條，可以切換月份，也可以直接在某一天新增便條。
- **提醒**：設定日期時間，到時跳出提醒視窗，可設定每天或每週重複。
- **搜尋**：用標題、內容或分類快速找到便條。

![行事曆](docs/calendar.png)

### 外觀
- **6 種介面主題**：紙感暖白、清新薄荷、夜間模式、霧面玻璃、粉彩櫻花、極簡黑白。
- **8 種便條款式**：經典、圓潤、紙膠帶、圖釘、橫線紙、方格紙、點點紙、摺角。
- **自訂顏色**：調色盤自由選色，並可調整深淺與透明度。

![外觀風格設定](docs/appearance.png)

### 安全與備份
- **隱私鎖**：設定 PIN 碼，鎖定後桌面便條內容會隱藏。
- **備份與還原**：一鍵匯出所有便條（含圖片與附件），也能從備份檔還原。
- **自動備份**：每天自動備份一次，保留最近 14 天。

內建圖解「使用說明」頁，第一次使用也能很快上手：

![使用說明](docs/guide.png)

---

## 資料存放位置

| 內容 | 位置 |
| --- | --- |
| 便條資料 | `%APPDATA%\com.local.paperdesk\paperdesk-data.json` |
| 圖片、語音 | `%APPDATA%\com.local.paperdesk\media\` |
| 附件 | `%APPDATA%\com.local.paperdesk\attachments\` |
| 自動備份 | `%APPDATA%\com.local.paperdesk\auto-backups\` |

換電腦時，在舊電腦用「備份」匯出，到新電腦用「還原」匯入即可。

---

## 從原始碼建置

### 需要的工具
- [Node.js](https://nodejs.org/) 20 以上（開發時使用 22）
- [Rust](https://www.rust-lang.org/tools/install)（stable）
- [Visual Studio 2022 Build Tools](https://visualstudio.microsoft.com/downloads/#build-tools-for-visual-studio-2022)，勾選「使用 C++ 的桌面開發」
- Microsoft Edge WebView2 Runtime

### 指令

```powershell
# 安裝相依套件
npm install

# 開發模式（開啟 App 視窗，修改程式碼會即時更新）
npm run dev

# 只在瀏覽器預覽介面（http://127.0.0.1:1420）
npm run dev:web

# 打包成執行檔
npm run build:app
```

打包完成後，執行檔會在：
- `src-tauri\target\release\paperdesk.exe`（免安裝版）
- `src-tauri\target\release\bundle\nsis\PaperDesk_0.1.0_x64-setup.exe`（安裝版）
- `src-tauri\target\release\bundle\msi\PaperDesk_0.1.0_x64_en-US.msi`（MSI 安裝檔）

---

## 專案結構

```
├─ index.html              # 前端進入點
├─ src/                    # 前端（原生 JavaScript + Vite）
│  ├─ main.js              # 依視窗類型啟動主視窗、桌面便條或提醒視窗
│  ├─ manager.js           # 主視窗：便條列表、分類、待辦、行事曆、外觀、編輯器
│  ├─ sticky.js            # 桌面便條視窗：貼上桌面、收到邊緣、置頂
│  ├─ reminder.js          # 提醒彈出視窗
│  ├─ editor-kit.js        # 編輯工具列、圖片／附件拖放與貼上、錄音
│  ├─ richtext.js          # 文字格式、螢光筆、待辦勾選框、圖片排版
│  ├─ ink.js               # 手寫圖層
│  ├─ color-picker.js      # 顏色與款式選擇器
│  ├─ themes.js            # 介面主題與便條款式
│  ├─ guide.js             # 圖解使用說明
│  ├─ store.js             # 資料讀寫與跨視窗同步
│  └─ styles.css           # 所有樣式
├─ src-tauri/              # 桌面端（Rust + Tauri 2）
│  ├─ src/main.rs          # 視窗管理、系統匣、快捷鍵、檔案儲存、備份
│  └─ tauri.conf.json      # App 設定
├─ docs/                   # README 截圖
└─ release/                # 打包好的執行檔
```

## 技術

[Tauri 2](https://tauri.app/) · Rust · JavaScript · [Vite](https://vite.dev/) · [Lucide](https://lucide.dev/) 圖示
