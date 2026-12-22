# Changelog

本專案遵循 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/) 與 [Semantic Versioning](https://semver.org/lang/zh-TW/)。

## [Unreleased]

### Added — Phase 2 · M8: Document Processing Pipeline (2026-12-23)

**佇列**

- `supabase/migrations/0018_job_queue.sql`:`app.claim_analysis_job()` 以 **`for update skip locked`** 在單一語句中認領工作。沒有它,兩個同時讀佇列的 worker 會看到同一列、都去更新它,文件被處理兩次,或其中一個覆蓋另一個的結果。認領是一個語句,所以讀取與標記之間沒有空隙。
- `app.requeue_stalled_jobs()`:worker 中途死掉會留下永遠 `running` 的資料列,文件再也不會被處理 —— 那正是讓人不信任佇列的失敗模式。逾時的 job 會回到佇列,最多三次。
- 狀態機寫成資料而不是散落的 `if`(`src/shared/types/job.ts`),轉換表可以一次讀完,也可以窮舉測試。`succeeded` 與 `cancelled` 是終態:系統能自己撤銷的取消不算取消。

**擷取與分塊**

- PDF.js 的 **legacy build** 才能在 Node 下執行(預設 build 需要 `DOMMatrix` 等瀏覽器全域)。只用 `getTextContent`,不做光柵化,所以不需要字型。
- **一個 chunk 絕不跨頁。** 每個 chunk 因此剛好屬於一頁,由它產生的引用能明確指出頁次;跨頁的 chunk 只能說「大約在第 11 頁」,那不是引用。
- chunk 之間重疊,否則落在邊界上的句子兩邊都找不到。切點優先段落、再句末、再空白,只有在一整段沒有任何可切點時才切在字中間 —— 中文與日文沒有詞間空白,這條路徑是為它們準備的。
- 印刷頁碼的辨識**刻意保守**:只接受頁首或頁尾、長度 12 以內、純數字或羅馬數字。猜得更用力就等於在引用上標一個文件其實沒有的頁碼,而標錯頁碼比不標更糟。
- **掃描件不會被當成空白文件。** 整份沒有文字層的 PDF 標記為「需人工審查」並說明需要 OCR(M12)——「找不到文字」與「沒有文字可找」是兩回事。

**一個讀不了的檔案只讓自己失敗**

- 這是 M8 的驗收條件,也是 worker 每個 job 都個別 catch 的原因。損毀的 PDF 與正常的 PDF 同批送進去,前者 `failed` 並留下 worker 自己的錯誤訊息,後者照常 `completed`。有測試。

**其他**

- 證據清冊 CSV 匯出。`=`、`+`、`-`、`@` 開頭的值加上前置單引號:試算表會把那些當公式執行,而清冊正是會被直接用 Excel 打開的檔案。UTF-8 BOM 讓 Excel 不把中文標題讀成亂碼。
- `next.config.ts`:`pdfjs-dist` 加入 `serverExternalPackages`。**打包它只會在執行期壞掉** —— 單元測試裡擷取得好好的 PDF,到了實際跑起來的伺服器卻回報 `failed`。這是 e2e 抓到的。

**修正:第二批上傳會被無聲吞掉**

- 上傳完成後新增的「跑一次佇列」請求延長了 uploader 的 busy 期間,於是緊接著放進來的第二批檔案撞上 busy 旗標,**直接被丟掉,什麼都不會發生**。改為新檔案加入正在執行的批次,由外層迴圈接手。

**測試**

- `unit/chunking.test.ts`:跨頁、重疊、連續編號、無空白文本、病態輸入不無限迴圈;狀態機 5×5 窮舉。
- `integration/ingest.test.ts`:擷取→分頁→分塊→全文檢索找得到;重新處理取代而非重複;損毀檔不影響同批;掃描件標為需審查;同一 job 不被認領兩次;死掉的 worker 的 job 會回到佇列。
- 合計:235 項 vitest + 70 項 Playwright。

### Notes — M8

- **沒有背景工作程序**(K27)。佇列、認領與狀態機都是真的,但觸發來自瀏覽器:上傳後自動一次,或按「處理佇列」。介面上明說了這件事。雲端部署改以排程函式指向同一個佇列。
- 擷取在記憶體中進行(K28);印刷頁碼辨識保守(K29)。
- 清冊的 PDF 匯出、OCR(M12)未實作。

### Added — Phase 2 · M7: PDF Viewer & Citations (2026-12-23)

**檢視器**

- `src/shared/pdf/`:PDF.js 檢視器,翻頁、縮放、頁碼跳轉,以及 PDF.js 自己的**文字層**覆蓋在畫布上。文字層是關鍵 —— 沒有它,高亮就只是在一張圖上拉方框;有了它,高亮來自瀏覽器原生的文字選取。
- 沙箱(docs/SECURITY.md §3.3):**不渲染 annotation layer**(連結動作與 JavaScript 動作都在那一層,不畫出來就沒有東西可按、沒有東西會跑)、`enableXfa: false`、不載入任何外部資源、worker 由本站提供而非 CDN。
- 規格要求的 `isEvalSupported: false` **在 PDF.js 6 已不存在** —— 上游整個移除了以 `eval` 編譯字型與圖樣的路徑(已確認字串不在出貨 bundle 中)。設一個不存在的選項會看起來像一道控制,實際上什麼都不是,所以記錄事實而不是擺樣子。

**高亮的座標存在哪個空間**

- 瀏覽器給的是 CSS 像素、相對於視窗、依當下縮放而定。存那個,等於讓筆電上畫的高亮在手機上落在別處,換個縮放又落在第三個地方。
- 所以每個矩形都轉成 **PDF user space**(原點左下、1/72 吋,文件自己的座標),用 `viewport.convertToPdfPoint`,因此也能承受旋轉與縮放。
- 一行文字會產生許多小矩形,逐行合併後再存,否則一段選取會存成幾十個矩形,畫回去還參差不齊。

**引用**

- 引用的 quote **從儲存的高亮讀取,不接受呼叫端傳入**。這是整個引用機制的立足點:引用必須引述文件,而唯一能確定這件事的方法,就是從文件產生的那一列去取。測試明確傳入一段文件沒說過的話,結果仍是原文。
- `pdf_page` 與 `printed_page` 分開記錄,兩者不同時標籤同時顯示 —— 「第 12 頁」對拿著紙本的人和捲動檔案的人是兩個不同的位置。印刷頁是自由文字,強制整數會默默丟掉 "ii" 或 "A-3"。
- 點引用跳到該頁並標示對應的高亮。

**安全修正:軟刪除在所有專案層資料表上都做不到**

- `supabase/migrations/0017_soft_delete_project_scoped.sql`:同一個錯誤的第三次。`0014` 在 INSERT + RETURNING 上發現它,`0016` 在 `projects` 上發現它,而這是**被產生出來**的形式 —— `0012` 的政策迴圈讓 29 張專案層資料表的 SELECT policy 都以 `deleted_at is null` 結尾,於是 `update annotations set deleted_at = now()` 產生的正是該 policy 會隱藏的資料列,全部被拒。刪除一個高亮、一個案件、一筆證據,全都做不到。
- 規則再寫一次:**policy 中對可變欄位的條件,限制的不只是能讀到什麼,也限制了 UPDATE 能產生什麼。** 在迴圈裡產生政策,等於把這個錯誤一次複製 29 份。

**修正:鎖定專案回報 404 而不是 423**

- 原本服務從 evidence id 反查專案,但鎖定專案的資料列對 RLS 不可見,所以得到的是「找不到」。使用者在鎖定專案裡打開文件分頁會看到 404,而不是解鎖畫面。
- 改為每個進入點都明確帶 `projectId`,先跑專案的 guard 再讀任何東西。授權順序因此只需說一次。

**測試**

- `integration/annotations.test.ts`:**M7 的 DoD —— 註解後原始檔的位元組與雜湊不變**,直接讀磁碟比對,並確認上傳時記錄的 sha256 仍相符。
- `e2e/pdf-viewer.spec.ts`:以手寫的最小合法 PDF(正確的 xref 位移)驗證渲染、文字層真的可選取、無檢視器的型別明說並提供下載。不附 .pdf fixture —— 把二進位文件提交進倉庫正是這個專案的 .gitignore 要擋的事。
- 合計:215 項 vitest + 66 項 Playwright。
- **有效性已驗證**:拿掉 `0017` 的修正後,3 項軟刪除測試確實失敗。

### Notes — M7

- 縮圖與頁內搜尋未實作(K25);由選取建立實體／事件／AI 提問要等 M9 以後。
- 只有 PDF 有檢視器;圖片與文字檔明說沒有並提供下載(K26)。
- 檢視器一次載入整個檔案進記憶體(K24)。

### Added — Phase 2 · M6: Upload & Evidence Files (2026-12-23)

**檔案是什麼,由它的內容決定**

- `src/shared/files/accepted-types.ts`:讀 magic bytes 決定型別,副檔名只需要「同意」。瀏覽器送來的 `file.type` 只是一個宣稱,來自客戶端、可以是任何值,因此全程只記錄、不採信。偽裝成 `.pdf` 的 zip 被拒,真 PDF 取名 `.png` 也被拒,`invoice.pdf.exe` 看的是最後一個副檔名。白名單:PDF、PNG、JPEG、WebP、TXT、Markdown。
- **Office 文件刻意不在白名單**:它們是可以挾帶巨集與外部參照的 zip 容器,接受它們等於承諾一個這個產品目前不做的檢查。
- 文字型別以「沒有 NUL 位元組」加上嚴格 UTF-8 解碼判斷 —— 這不保證無害,保證的是「檔案就是它副檔名說的那種」,而那正是這裡在問的問題。

**上傳**

- `src/server/services/evidence-upload.ts`:授權 → 讀位元組 → 判斷型別 → 雜湊 → 查重複 → 才寫入。每一步都比下一步便宜,而且在檔案「掙得」之前不會儲存任何東西。
- **重複偵測以專案為範圍**:同一份合約歸入兩個案件是兩件證據,各有編號與註解;跨專案自動合併還會洩漏另一個專案持有它。
- 取號在同一個交易裡完成,`project_numbering` 的行鎖持有到 commit,所以併發上傳不會拿到同一個號(有測試)。
- 證據、文件與該文件的 v1 版本在同一個交易寫入;原始檔即 `document_versions` v1,之後的版本在旁邊新增,不覆寫。
- 資料列沒寫成功就刪掉已寫入的物件 —— 一個沒有任何資料列指向的檔案,應用程式永遠看不到,也永遠不會被清掉。

**儲存鍵由伺服器產生,從不取自檔名**

- 鍵是 `workspace/project/uuid`。檔名是攻擊者可控的文字,讓它進入路徑就是 `../../etc/passwd` 與 `CON.pdf` 的由來;原始檔名只留作顯示。
- 讀取時再次以樣式驗證鍵,並確認解析後的路徑沒有離開檔案目錄 —— 鍵來自資料列,而資料列的可信度不會高於所有曾經寫過它的東西。
- 檔案寫在 `.evidenceflow/files`,在倉庫之外且被 git 忽略。規格裡唯一無法挽回的禁令是把真實證據提交到公開倉庫。

**下載**

- `/api/evidence/[id]/file`:授權就是 RLS 本身 —— 資料列回得來,就表示這位使用者可以擁有它。儲存鍵不離開伺服器。
- `attachment` + `nosniff` + `default-src 'none'; sandbox` + `no-store, private`。
- **這不是 signed URL,而且性質不同**:它在「可轉傳性」上更嚴格(沒有 bearer token、撤銷立即生效),在規模上較差(檔案經過應用程式)。驗收條件 S5 因此在本機無法驗證(K20)。

**介面**

- 拖曳與批次上傳,**每個檔案有真實進度** —— 用 `XMLHttpRequest` 而非 `fetch`,因為 fetch 無法回報上傳進度,而一個等回應才從 0 跳到 100 的進度條不是進度條。
- 一個檔案一個請求、依序送出:單一失敗不會拖垮整批,也不必在兩端各留一份整批大小的記憶體。失敗的檔案可以單獨重試。
- 重複不是錯誤:它告訴你是哪一筆編號,而不是用一個失敗把人擋下來。
- 上傳區旁明說雜湊的意義:**只能證明檔案自上傳後未被竄改,不證明內容真實或具法律證據能力**。

**其他**

- `src/server/http.ts`:路由處理器**沒有** Next.js 給 server action 的 Origin 檢查,所以上傳路由自己做。少了它就是一個披著 API 外衣的 CSRF 漏洞。
- 新增環境變數 `EF_LOCAL_FILES_DIR`、`EF_MAX_UPLOAD_MB`。
- 合計:200 項 vitest + 58 項 Playwright(含行動版)。

### Notes — M6

- Signed URL 直傳需要 Supabase Storage,留待 M2b 之後(K20)。
- 上傳整個檔案讀進記憶體;100 MB 上限下尖峰記憶體約等於檔案大小(K21)。
- 沒有病毒掃描(K22);PDF 內嵌 JavaScript 的防護要等 M7 的檢視器沙箱。
- 刪除證據的介面、以及刪除後清除檔案的排程尚未實作(K23)。
- Evidence Library 的篩選、排序、標籤、metadata 編輯與證據↔案件關聯介面延到 M7。

### Fixed — 潛在缺陷清查 (2026-12-23)

六個已經在程式碼裡、但還沒有人撞上的缺陷。每一個都先寫了會失敗的測試再修。

- **巢狀資料庫呼叫會讓整個行程停止服務。** `withUser` / `withService` 共用一條序列化佇列；從其中一個的 callback 裡再呼叫一次，內層會等一個只有外層能讓出的位置。實測結果是 `HUNG / QUEUE-DEAD`：不只該次請求永遠卡住，**之後每一個資料庫請求也跟著卡死**，而且不留下任何錯誤。現在以 `AsyncLocalStorage` 辨識真正的巢狀（而非「另一個請求剛好在跑」），直接丟出說明清楚的錯誤。新增 `src/server/db/connection.ts`。
- **ROLLBACK 失敗會蓋掉真正的錯誤。** 「relation does not exist」會變成某個連線層的訊息，真正的原因消失。改為吞掉 rollback 的錯誤、保留原始錯誤。
- **變更／移除專案密碼沒有次數限制。** 兩者都要求輸入當前密碼，因此都是猜測密碼的管道 —— 而且比解鎖更有價值，猜中等於永久接管專案。原本只有解鎖路徑受限。三個表單現在共用同一個計數器。
- **分頁上限在全部釘選時會被突破。** 伺服器以 `.max(24)` 驗證，所以超過上限的 store 會進入**之後每次同步都被拒絕**的狀態，唯一徵兆是 console 的一行警告 —— 使用者的分頁配置從此靜靜地不再儲存。上限改為每次變更後強制的不變量；hydrate 合併與「重新開啟」也一併受約束。
- **分頁列的「+」選單用的是 `<a>`，每次開新分頁都整頁重新載入**，丟掉 client router 狀態並重新下載整個應用程式。改為 `<Link>`。
- **分頁列用 `role="tablist"` / `role="tab"` 但沒有任何 `tabpanel`。** ARIA 的 tab 模式描述的是在同一頁內切換面板的控制項，每個 tab 必須擁有一個 panel；這裡的分頁是導航到不同路由、不擁有任何東西。對螢幕閱讀器宣告一個不存在的關係，比不宣告更糟。改為 navigation landmark + 連結 + `aria-current="page"`。

### Changed — 架構整理 (2026-12-23)

- **伺服器層的分層改由 ESLint 強制**：repository 不得呼叫 service 或 guard、不得認識 `next/headers`；`src/server/**` 不得 import app 層或前端 UI／store。加完規則後故意違反了一次確認它真的會叫 —— 第一版因為 flat config「同名規則後者整個取代前者」而靜靜失效。
- `src/server/db/connection.ts`：連線佇列與巢狀偵測從 `db/index.ts` 分出來。那是唯一能讓整個伺服器停擺的地方，值得單獨閱讀。
- `src/server/services/project-lock.ts`（410 行）依「管理密碼」與「使用密碼」拆為 `password.ts` / `unlock.ts` / `internals.ts`。共用的 rate limiter 現在只有一份 —— 這也是上面那個漏洞能被看出來的原因。
- `src/server/services/project-lifecycle.ts`：封存／回復／刪除從讀取用的 `projects.ts` 分出。產品裡唯一會銷毀東西的操作，它的保護規則應該放在一起讀。
- `tabs-provider.tsx`（307 行）拆為 `tabs-provider`（接上 React 樹）、`use-tab-persistence`（接上 IndexedDB 與伺服器，時序陷阱集中於此）、`register-tab`（頁面宣告自己的分頁）。
- `src/shared/utils/route.ts`：Next 沒有公開 typed routes 的型別，所以執行期驗證過的路徑仍需轉型。轉型集中在一處並說明理由，取代散落各處的 `as never`。
- `docs/DEPLOYMENT.md §1.1`：說明「推上 GitHub 之後能不能用網址打開」—— 不能，以及為什麼現階段**不應該**公開部署（沒有登入，任何知道網址的人都會直接以那個身分看到全部資料）。

### Added — Phase 1 · M5: Multi-tab Workspace Shell (2026-12-23)

**分頁是導覽狀態，不是第二套渲染系統**

- `src/shared/stores/workspace-tabs.ts`：每個分頁帶著它要開啟的 `href`。這個決定的價值在於它排除了一整類假完成——分頁只能指向實際存在的頁面，不可能出現「打開後是佔位內容」的分頁，而 URL、上一頁與分頁列也不會各說各話。`type` 只列今天真的有路由的六種；wireframe 的 `chat`／`timeline`／`graph`／`report` 跟著它們的功能一起來。
- 分頁由頁面自己註冊（`<RegisterTab>`）：只有頁面知道自己的標題該是「案件：借款返還請求」。
- 固定／排序（拖曳或 `Alt+Shift+←/→`）／關閉其他／關閉右側／重新開啟剛關閉的；上限 24 個，超過時讓出最舊的未固定分頁。
- **快捷鍵是 Alt 系列，不是 wireframe 寫的 `Ctrl/Cmd+W` 與 `Ctrl/Cmd+1..9`**：瀏覽器保留後者且 `preventDefault()` 擋不住，照寫會變成「按下去瀏覽器分頁被關掉」。
- `src/shared/stores/tab-storage.ts`：IndexedDB 即時寫入；`tabs-provider.tsx` 以 10 秒 debounce 同步到 `workspace_tabs`，載入時比較兩邊時間戳、較新者勝。

**鎖定專案的分頁標題也是內容**

- 分頁標題寫著案件名稱。`getTabState()` 在專案鎖定時回傳空集合並標記 `locked`，瀏覽器收到後清除自己的 IndexedDB 副本；`saveTabState()` 在鎖定時拒絕。資料列保留在伺服器，解鎖後原樣還原。整段機制有整合測試，並斷言序列化後的狀態不含案件名稱。
- 分頁的 `href` 在寫入與讀出時都以 zod 驗證必須落在本專案路徑內：這個 blob 會繞經瀏覽器儲存，而 `href` 會變成連結的目的地。

**安全修正：軟刪除原本做不到**

- `supabase/migrations/0016_soft_delete_visibility.sql`：`projects_select_member` 結尾是 `deleted_at is null`，而 PostgreSQL 會把 SELECT policy 套用在 UPDATE 的**新資料列**上——所以 `update projects set deleted_at = now()` 產生的正是這條 policy 會隱藏的資料列，**不帶 `RETURNING` 也一樣被拒絕**。產品唯一提供的刪除方式在資料庫層根本執行不了。
- 這是 `0014` 的同一個教訓換了一個指令。一般化的說法已寫進 DATABASE_SCHEMA §6.3：**policy 中對可變欄位的條件，限制的不只是能讀到什麼，也限制了 UPDATE 能產生什麼。**
- 修法同時是產品需要的：`can_read_project()` 加上 `deleted_at is null`（已刪除專案的內容對所有人消失，包含擁有者——要讀就先回復），`projects_select_member` 讓擁有者仍看得到專案資料列本身，因此 30 天保留期真的有人看得到、也讓那個 UPDATE 被允許。

**修正：三個在實作中踩到的真實 bug**

- **同步會自我觸發。** server action 之後 Next 會重新渲染頁面；同步成功若不記下新時間戳，那次重新渲染會被當成「別台裝置改了」，於是再 hydrate、再視為變更、再排一次同步——每 10 秒一輪永不停止。
- **一個 session 的第一個分頁從不被寫下來。** React 先跑子元件的 effect，所以 provider 訂閱 store 時，頁面已經註冊好自己的分頁了。訂閱建立後補一次比較才修掉。
- **解鎖後分頁列不會回來。** 同樣因為子先父後：hydrate 原本是取代，會把頁面剛註冊的分頁丟掉。改成合併，並且不以時間戳判斷鎖定狀態的變化（鎖定前沒存過分頁的專案，解鎖後 `updatedAt` 仍是 null，和鎖定時留下的值相同）。

**修正：行動版的點擊全面失效**

- 新的頁首（儀表板連結 + 工作區切換）在 412px 下溢出到 521px。行動瀏覽器會**撐寬 layout viewport** 去容納溢出的內容，於是頁面與使用者點擊的位置錯開——所有 `<main>` 內的點擊都打不中。這讓 e2e 從 45 秒變成 12.6 分鐘，而且不是測試的問題。頁首改為窄螢幕只顯示圖示（保留無障礙名稱）、工作區切換在 `sm` 以下隱藏。

**其他**

- `/dashboard`：工作區範圍的真實統計。**鎖定專案不計入，而且畫面明說有幾個專案未計入**——沉默地少算，比不給數字更糟。
- Workspace 切換（cookie 記住選擇，成員資格仍在伺服器檢查）；專案封存／回復／軟刪除，刪除需輸入專案名稱且**伺服器端也檢查**。
- 封存與刪除都要求專案**已解鎖**：「我讀不到但我可以刪掉」不是鎖。
- 案件與證據成為各自的路由（`/cases`、`/evidence`），側欄的每一項因此真的通往不同的地方。
- 專案側欄可收合（`usePersistentFlag` 以 `useSyncExternalStore` 讀取，避免先畫預設值再跳一下）；行動版抽屜以原生 `<dialog>` 實作，借用瀏覽器自帶的焦點陷阱與 Escape 處理。
- 側欄連結關閉 prefetch：六個連結同時在畫面上，預設會在渲染當下預抓整個專案——六次伺服器渲染排在使用者真正要看的那一頁前面。

**測試**

- `tests/unit/workspace-tabs-store.test.ts`（16 項）：開啟／重用／關閉落點／固定與「關閉其他」／跨固定邊界的拖曳／上限／hydrate 合併／鎖定清空／href 驗證。
- `tests/integration/workspace-shell.test.ts`（15 項）：分頁往返、一列一專案、越界 href 與未知型別被拒、鎖定三態、儀表板排除鎖定專案、封存／回復／刪除確認／軟刪除保留資料列／鎖定時拒絕封存與刪除／稽核紀錄。
- `tests/security/soft-delete.test.ts`、`tests/security/workspace-tabs.test.ts`。
- `tests/e2e/workspace-shell.spec.ts` 與共用的 `tests/e2e/helpers.ts`（側欄在桌機是欄、在手機是抽屜，helper 依 viewport 分流——否則 mobile 會等一個永遠不會出現的連結）。
- 合計：170 項 vitest（44 unit + 42 integration + 84 security）+ 48 項 Playwright（含完整的 Pixel 7 行動版）。
- **有效性已驗證**：拿掉 `can_read_project()` 的 `deleted_at is null` 後，軟刪除的內容隔離測試確實失敗。

### Notes — M5

- Phase 1 到此結束。認證仍未實作（M2b）。
- 左右分割畫面、分頁捲動位置與未儲存標記未做：目前沒有可捲動或可編輯的內容，要等 M7（K16、K19）。
- 刪除後的 30 天保留**沒有回復介面**，也沒有逾期清除排程（K17）。
- 分頁同步最多可能遺失 10 秒的變動（K18）。

### Added — Phase 1 · M4: Project Password Lock (2026-12-22)

**鎖本身**

- `src/server/security/password.ts`：Argon2id（`@node-rs/argon2`），參數明寫為 OWASP 建議的 `m=19456, t=2, p=1`，不依賴套件預設值——預設值日後改動不應悄悄弱化既有雜湊。`verifyPassword()` 對損毀的儲存值回傳 false 而非拋例外；`needsRehash()` 讓參數調高後能在下次成功解鎖時升級。
- `src/server/security/tokens.ts`：解鎖 token 為 32 bytes CSPRNG，資料庫只存 SHA-256。此處用 SHA-256 而非 Argon2 是刻意的：token 沒有可猜測的輸入，而這個雜湊每一次查詢都要跑。
- `src/server/security/unlock-cookie.ts`：每專案一個 `httpOnly` / `SameSite=Strict` Cookie，production 下 `Secure`。解鎖 A 對 B 不帶任何權限。
- `src/server/services/project-lock.ts`：設定／變更／移除密碼、解鎖、立即鎖定。變更與移除都需要目前密碼且專案必須已解鎖——否則一台沒鎖螢幕的電腦就足以接管專案。
- `src/server/audit.ts`：`audit_logs` 寫入層與速率限制的計數來源。
- `/projects/[projectId]/security`：專案安全設定頁；專案頁的鎖定畫面改為真正的解鎖表單（M3 時是 `NotImplemented` 面板）。

**安全修正：Cookie 以前不是憑證**

- `supabase/migrations/0015_project_lock_runtime.sql`：M2a 的 `app.is_project_unlocked()` 只問「資料庫裡有沒有這筆解鎖工作階段」，於是**清除 Cookie 後鎖定專案依然開著**，「立即鎖定」也只在它同時刪掉資料列時才有效。現在該函式要求請求實際送出對應的 token：伺服器把 Cookie 原始值放進交易層級的 `app.unlock_tokens`，SQL 端以內建 `sha256()` 雜湊後比對 `token_hash`。雜湊放在資料庫端，讓儲存值是驗證值而非憑證。
- 同一個 migration 補上第二個缺口：`projects.idle_lock_minutes` 先前從未被讀取，「閒置 15 分鐘自動鎖定」是一個欄位而不是一個行為。
- 新增 `projects_lock_requires_password` constraint trigger：不允許存在「已鎖定但沒有密碼」的專案。這個 trigger 一加上就立刻擋下既有 fixture 的寫法，也就是它存在的理由。
- Token 的收集放在 `withUser()` 內而非各呼叫端。失敗模式決定了位置：忘記傳入不會報錯，只會讓鎖定專案「看起來就是鎖著的」。

**修正：表單在 hydration 時清空自己**

- `create-project-form.tsx` / `create-case-form.tsx` 以「沒有錯誤」判斷成功，而初始狀態就沒有錯誤，於是 `reset()` 會在掛載時執行一次——**在 hydration 完成前輸入的內容會被清掉**。改為以 action 回傳的 `ok` 旗標判斷。這是 M4 增加 e2e 負載後暴露的既有 bug，不是新引入的。

**速率限制與稽核**

- 解鎖失敗以 `audit_logs` 中「該使用者 × 該專案」的筆數計算：15 分鐘內 5 次後，連正確密碼也一併拒絕。刻意不做專案層級的總閘門——那會讓任何成員故意輸錯就能把其他人鎖在門外（K14）。
- 新增 `RATE_LIMITED`（429）錯誤碼。
- `EF_AUDIT_IP_SALT` 未設定時**完全不記錄**來源位址。未加鹽的 IP 雜湊幾秒就能還原，那等於把個資以「看起來有保護」的形式存下來。

**測試**

- `tests/security/password-hashing.test.ts`（12 項）：斷言 `$argon2id$v=19$m=19456,t=2,p=1$` 字首而不只是形狀；salt、損毀值、token 熵與雜湊儲存。
- `tests/security/project-lock.test.ts`：14 項（原 9 項），新增未出示 token／出示錯誤 token／出示儲存的 hash 皆無效、閒置逾時後失效且活動後恢復、無法標記為鎖定但不設密碼。
- `tests/integration/server-stack.test.ts`：27 項（原 15 項），`next/headers` 以帶真實 Cookie jar 的替身實作，因此整段機制（service 發 Cookie → 下一次查詢出示 → 資料庫判定）都在測試範圍內。
- `tests/e2e/project-lock.spec.ts`：設定密碼 → 立即鎖定 → 錯誤密碼 → 正確密碼的完整流程；Cookie 屬性；清除 Cookie 後立即關閉。
- 合計：128 項 vitest（28 unit + 27 integration + 73 security）+ 34 項 Playwright。
- **有效性已驗證**：從 migration `0015` 拿掉 token 綁定與閒置檢查後，5 項測試確實失敗。

### Notes — M4

- 認證仍未實作（M2b）。專案密碼是帳號登入之外的第二道關卡，不是登入的替代品。
- **專案密碼不是加密。** 已鎖定專案的內容在資料庫中仍是明文；安全設定頁明說這一點。
- 忘記專案密碼目前無法復原（`password/reset-request` 需要 Email，屬於 M2b 之後）。
- `e2e` 的 worker 數調整為 2：本機驅動只有一條序列化的連線，更多 worker 只會排隊，讓斷言在等待上失敗而非在行為上失敗。

### Added — Phase 1 · M3: Projects, Cases & Evidence (2026-12-21)

**本機資料驅動層（取代等待 Supabase）**

- `src/server/db/local-database.ts`：以 PGlite（行程內 PostgreSQL）啟動本機資料庫，套用**真正的** migration 與 `supabase/local/auth-shim.sql`，並以 `public.ef_local_migrations` 記錄已套用項目。`memory://` 前綴可讓測試完全在記憶體中執行。
- `src/server/db/index.ts`：`withUser()` 在交易中設定 JWT claims 並 `set local role authenticated`，因此**應用程式查詢與安全測試走同一條 RLS 路徑**；`withService()` 才繞過 RLS，僅供密碼驗證與啟動程序使用。時間戳在 SQL 內轉為 ISO-8601，避免伺服器時區把文件日期挪動一天。
- `src/server/auth/identity.ts`：本機單一身分替身。**這不是登入**（見 K9）；`EF_DATA_DRIVER=supabase` 會直接丟出 `NOT_IMPLEMENTED`，不會退回替身。
- `src/server/guards/`：`requireUser` → `requireProjectMember` → `requireUnlocked` → `requireProjectWriter`。無權限的專案一律回報 `NOT_FOUND` 而非 `FORBIDDEN`，避免以 id 探測存在性；路由參數先驗證 UUID 格式，malformed id 不會進到資料庫。
- `src/server/services/`：guard 與 repository 的組合層，頁面與 server action 只呼叫這一層。

**功能**

- `/projects`：工作區專案清單、角色、鎖定狀態、**來自實際查詢的案件與證據統計**；建立專案表單（zod 驗證 + Next.js server action 的 Origin 檢查）。
- `/projects/[projectId]`：專案總覽、案件清單、證據表格、處理狀態統計；新增案件表單。案件類型與管轄皆為自由輸入，不綁定單一法律體系。
- `/projects/[projectId]/cases/[caseId]`：案件詳情與其關聯證據。
- 證據表格依**記錄時的精確度**顯示日期：只知道年份的文件顯示 `2023`，不會補成 `2023-01-01`。
- 鎖定的專案**不顯示統計數字**而非顯示 0（0 會被讀成「這個專案是空的」）。
- 尚未實作的功能以 `NotImplemented` 元件標示並附上里程碑編號，不以假按鈕冒充。

**安全修正**

- `supabase/migrations/0014_project_select_owner.sql`：修正 `insert into projects ... returning` 被 RLS 拒絕的問題。SELECT policy 經由 STABLE 的 `app.can_read_project()` 重新讀表，看不到同一語句正在插入的資料列。此問題在雲端同樣會發生（PostgREST 一律加上 RETURNING），M2a 的測試因 fixtures 使用 service role 而未涵蓋。
- `tests/security/project-create.test.ts`：5 項回歸測試，以 `authenticated` 角色插入，並驗證離開工作區後連專案資料列都讀不到。

**測試**

- vitest 改為兩個 project：`unit`（jsdom）與 `server`（node，PGlite 需要檔案系統與 WebAssembly）。
- `tests/integration/server-stack.test.ts`：15 項，涵蓋 bootstrap、guards、鎖定專案不洩漏統計與內容、`storage_path` 永不進入 DTO、日期精確度、建立專案會同時建立 owner 成員列、跨專案 case id 被拒。
- `tests/e2e/projects.spec.ts`：13 項（chromium + mobile 共 26），以 production build 驗證建立專案／案件、日期精確度、未上傳檔案標示、本機身分警示列、不存在與格式錯誤的 id 皆回 404。
- 合計：99 項 vitest（28 unit + 15 integration + 56 security）+ 30 項 Playwright。

### Notes — M3

- 認證仍未實作（M2b）。本階段刻意以可驗證的本機身分替身取代「寫了但無法執行的認證程式碼」，並在介面與文件中明確標示。
- 鎖定專案的畫面尚未在瀏覽器中走過一次，因為還沒有設定專案密碼的介面（M4）。

### Added — Phase 1 · M2a: Database & Authorization Layer (2026-12-21)

- `supabase/migrations/0001`–`0013`：40 張資料表、helper functions、全部 RLS policies、向量與全文檢索函式。
  - `0001` 將 `vector` 與 `pg_trgm` 安裝於 `extensions` schema，並在所有引用加上 schema 前綴，使 `set search_path = ''` 的強化函式仍能解析運算子。
  - `0002` 以 `auth.users` trigger 自動建立 profile 與 Personal Workspace（slug 衝突自動遞增）。
  - `0003` 密碼雜湊獨立成表（無任何 policy、無任何 grant，僅 service role 可存取）；解鎖工作階段為可撤銷的資料列而非自足 token。
  - `0004` `app.next_evidence_number()` 以資料列鎖定取號，避免併發上傳重號。
  - `0012` 以迴圈為 29 張專案層資料表產生一致的 select/insert/update/delete policies；**解鎖狀態寫入 RLS**，鎖定專案在資料庫層就讀不到內容。
  - `0013` 檢索函式為 `security invoker`，且在 SQL 的 WHERE 內過濾權限，使語意檢索無法繞過隔離。
- `supabase/seed.sql`：虛構範例案件（東海貿易借款糾紛），附著於既有帳號、可重複執行、不偽造 `auth.users`、不附加任何檔案。
- `tests/db/`：PGlite 測試環境（`harness.ts`、`auth-shim.sql`、`fixtures.ts`），在 Node 行程內啟動真實 PostgreSQL、套用真正的 migration，並以 `authenticated` 角色查詢。
- `tests/security/`：51 項測試，涵蓋
  - 每張表都 enable + force RLS、`anon` 零授權、密碼表零授權零 policy；
  - 租戶隔離（讀／寫／刪、id 竄改、自我提權、密碼雜湊、他人解鎖工作階段）；
  - 專案鎖定（內容表與檢索函式皆空、寫入被拒、過期與撤銷無效、A 的解鎖不影響 B）；
  - 檢索外洩（全文與語意檢索的 project_ids 只能縮小範圍）；
  - seed 正確性（跨案件不複製證據、年度精確度不被補齊）。
- `npm run test:security` 指令；vitest 設定納入 `tests/security/`。

### Notes — M2a

- 測試環境的敏感度已驗證：將 `evidence_select` policy 改為 `using (true)` 後，租戶隔離測試確實會失敗（看到 2 筆而非 1 筆），確認測試檢驗的是政策本身而非假通過。
- M2b（Supabase Auth 註冊／登入／Email 驗證、`src/server/guards`）尚未實作，需要 Supabase 專案的 URL 與金鑰。

### Added — Phase 1 · M1: Application Foundation (2026-12-21)

- 獨立 git repository（不再與 `Desktop\Project` 下的無關檔案共用版本歷史）。
- Next.js 16 App Router + React 19 + TypeScript strict（`noUncheckedIndexedAccess`、`verbatimModuleSyntax`）骨架。
- Tailwind CSS 4 設計 tokens（亮／暗兩套，對應 `docs/UI_WIREFRAME.md` §2）、無障礙 focus ring、`prefers-reduced-motion` 支援。
- i18n：next-intl（cookie 驅動、無 URL 前綴），繁體中文與英文訊息檔，語言切換 server action 會驗證 locale 後才寫入 cookie。
- 主題：next-themes（light／dark／system），以 `useSyncExternalStore` 處理 hydration，避免 setState-in-effect。
- UI 基礎元件：`Button`（cva variants、`asChild`）、`DropdownMenu`（Radix）、`ThemeToggle`、`LocaleSwitcher`、`cn()`。
- `src/shared/env.ts`：以 zod 驗證公開環境變數，並以 ESLint 規則禁止其他檔案直接讀 `process.env`。
- ESLint flat config 含模組邊界規則：模組只能經由公開入口互相引用、模組不得引用 app 層、僅 `src/server/**` 與 `src/app/api/**` 可碰資料庫、UI 不得引用 server-only 模組、`react/no-danger` 禁止注入 HTML。
- 安全標頭（`X-Content-Type-Options`、`Referrer-Policy`、`X-Frame-Options`、`Permissions-Policy`、HSTS）。
- 測試：Vitest + Testing Library（28 項單元測試，含兩語系訊息 key 對齊檢查）、Playwright（12 項 e2e，桌機與行動裝置各一組，涵蓋主題與語系切換及重新載入後的持久化）。
- `scripts/check-env-exposure.mjs`：掃描 `NEXT_PUBLIC_*` 憑證命名、硬寫的 service role key／API key／JWT／私鑰。
- `.githooks/pre-commit`：阻擋 `.env`、PDF／音訊等證據檔與外洩金鑰進入版本庫；`npm install` 時自動安裝。
- `.github/workflows/ci.yml`：quality（typecheck／lint／unit／secret-scan）＋ e2e（production build）＋ 選用 gitleaks job。

### Changed

- `playwright.config.ts` 一律對 production build 執行 e2e，而非 `next dev`（原因見 `docs/KNOWN_ISSUES.md` K5）。
- `README.md`、`docs/DEPLOYMENT.md`、`docs/KNOWN_ISSUES.md` 同步 M1 現況。

### Added — Phase 0: Planning & Architecture (2026-12-21)

- `docs/PRD.md` — 產品需求文件：定位、目標使用者、核心原則、功能優先級（P0/P1/P2）、部署模式、商業化方案、風險揭露、成功指標。
- `docs/ARCHITECTURE.md` — 系統架構：10 項架構決策、系統脈絡圖、模組邊界規則、請求授權管線、文件處理狀態機、AI Provider 介面、RAG 檢索流程、效能與可觀測性策略。
- `docs/DATABASE_SCHEMA.md` — 資料庫設計：ER Diagram、40 張資料表的完整 DDL、RLS helper functions 與 policy 樣板、向量檢索函式、Storage bucket 配置、migration 清單。
- `docs/API_SPEC.md` — API 規格：認證與 CSRF 約定、統一回應格式、15 組錯誤碼、全部端點、三步上傳流程、SSE 串流事件、AI 結構化輸出 schema、速率限制。
- `docs/SECURITY.md` — 安全設計與威脅模型：資產分級、20 項 STRIDE 威脅與緩解、專案密碼機制細節、CSP、Prompt Injection 緩解、自動化安全測試清單、事故回應、已知安全限制。
- `docs/UI_WIREFRAME.md` — UI/UX 設計：design tokens（亮／暗）、狀態色彩語意、桌面與行動版版面、7 個關鍵畫面 wireframe、自訂元件清單、i18n 結構、無障礙要求。
- `docs/ROADMAP.md` — 開發路線圖：Phase 0–5、M1–M20 里程碑與完成定義、Gantt 時程、需要外部資源的項目清單。
- `docs/ACCEPTANCE_CRITERIA.md` — 驗收條件：MVP 20 項流程對應測試、12 項安全硬性門檻、7 項 AI 品質門檻、反「假完成」檢查、非功能性指標。
- `docs/DEPLOYMENT.md` — 部署文件：本機環境現況、Supabase 設定、Vercel 部署、環境變數清單、Demo／Self-hosted 模式、CI/CD、上線前檢查清單。
- `docs/KNOWN_ISSUES.md` — 已知問題與未決事項。
- `README.md` — 專案說明與功能狀態表。
- `.env.example`、`.gitignore`、`.editorconfig` — 基礎設定檔。

### Notes

- 本階段**未產生任何可執行的應用程式碼**；README 的功能狀態表全部標記為 ⬜ 未開始。
- 尚未建立 Supabase 專案、AI Provider 金鑰、GitHub repository 與 Vercel 專案；這些需要使用者提供或授權，詳見 `docs/ROADMAP.md`「需要使用者決策／外部資源的項目」。
