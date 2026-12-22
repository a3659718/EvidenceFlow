# EvidenceFlow — Acceptance Criteria

版本：0.8（M8）／最後更新：2026-12-23

每項驗收條件均以 **可執行測試** 或 **可重現的操作步驟** 定義。「看起來有畫面」不算通過。

---

## 1. MVP 完整流程（對應 PRD §29，共 20 項）

| # | 流程 | 驗收方式 | 測試檔 | Milestone |
|---|---|---|---|---|
| 1 | 使用者註冊及登入 | 新 Email 註冊 → 收驗證信 → 驗證 → 登入成功；未驗證帳號無法上傳 | `e2e/auth.spec.ts` | M2 |
| 2 | 建立 Workspace | 註冊後自動有 Personal Workspace；可再建立並切換 | `integration/server-stack.test.ts`（自動建立 ✅）；切換 UI 已於 M5 完成 ✅。**仍缺**：建立第二個工作區的介面（需要 M2b 的帳號與邀請） | M3 / M5 |
| 3 | 建立至少三個獨立 Project | 建立 3 個專案，彼此資料互不可見 | `e2e/projects.spec.ts` + `security/project-create.test.ts` ✅ | M3 |
| 4 | 為不同 Project 設定不同密碼 | 3 個專案設 3 組不同密碼；A 的密碼無法解鎖 B | `integration/server-stack.test.ts` ✅、`e2e/project-lock.spec.ts` ✅（每專案一個 Cookie，彼此無權限） | M4 |
| 5 | 建立多個 Case | 單一專案內建立 ≥ 3 個案件，含自訂案件類型 | `e2e/projects.spec.ts` ✅（自訂類型與管轄皆為自由輸入） | M3 |
| 6 | 批次上傳多份 PDF | 一次拖入多份，逐檔進度與逐檔重試；重複檔被標記且不重複儲存 | `e2e/evidence-upload.spec.ts` ✅、`integration/evidence-upload.test.ts` ✅ | M6 |
| 7 | 自動建立 Evidence ID | 連續上傳編號不重複；併發上傳仍唯一（交易內取號） | `integration/evidence-upload.test.ts` ✅ | M6 |
| 8 | 瀏覽 PDF | 翻頁／縮放／頁碼跳轉正常,文字層可選取 | `e2e/pdf-viewer.spec.ts` ✅。**未做**:縮圖、首頁渲染時間量測 | M7 |
| 9 | 搜尋文件內容 | 全文搜尋命中並高亮；點擊結果跳至正確頁 | `e2e/search.spec.ts` | M8 |
| 10 | 選取多份文件進行 AI 分析 | 勾選 5 份文件 → 執行多文件分析 → 取得結構化結果 | `e2e/analysis.spec.ts` | M11 |
| 11 | 取得具原始頁碼引用的 AI 回答 | 每個引用都能解析為真實存在的 evidence + page；點擊跳轉正確 | `ai/citation-integrity.spec.ts` | M10 |
| 12 | 同時開啟多個工作分頁 | 開啟 ≥ 6 個不同類型分頁，切換不丟狀態 | `e2e/tabs.spec.ts` | M5 |
| 13 | 重新登入後恢復工作狀態 | 登出再登入，分頁清單與作用分頁還原 | `e2e/tabs-restore.spec.ts` | M5 |
| 14 | 建立人物、公司及事件 | 手動建立 + 由選取文字建立，皆帶引用 | `e2e/entities.spec.ts` | M13/M14 |
| 15 | 顯示基礎知識圖譜 | ≥ 10 節點、≥ 10 關係可視化；點擊節點顯示詳情與證據 | `e2e/graph.spec.ts` | M14 |
| 16 | 建立事件時間軸 | ≥ 10 事件依時間排序；僅知年份的事件不顯示為 1/1 | `e2e/timeline.spec.ts`（日期精確度的顯示規則已於 M3 實作並測試：`e2e/projects.spec.ts`） | M13 |
| 17 | 匯出證據清冊 | CSV 欄位完整且與 DB 一致；PDF 可開啟 | `integration/export-evidence.spec.ts` | M6 |
| 18 | 匯出分析報告 | 報告含標題／日期／範圍／摘要／引用／待確認／限制／審查狀態 | `integration/export-report.spec.ts` | M15 |
| 19 | 手動鎖定專案 | 點擊鎖定後，該專案所有 API 回 423；前端快取已清除 | `security/project-lock.test.ts` | M4 |
| 20 | 驗證未授權使用者無法讀取私人文件 | User B 以各種方式（API／URL 竄改／搜尋／AI／signed URL）皆無法取得 User A 資料 | `security/tenant-isolation.test.ts` 等 | M2–M10 |

---

## 2. 安全驗收（硬性門檻）

以下任一項失敗即視為 **release blocker**：

| # | 條件 | 測試 |
|---|---|---|
| S1 | User A 無法存取 User B 的任何資料（含 workspace／project／case／evidence／chunk／embedding） | `security/tenant-isolation.test.ts` |
| S2 | Project A 的成員無法未經授權讀取 Project B | `security/tenant-isolation.test.ts` |
| S3 | 鎖定專案無法透過任何 API 取得內容（含下載、搜尋、AI、匯出） | `security/project-lock.test.ts` |
| S3b | 解鎖必須同時持有資料庫 session **與** 對應的 Cookie；閒置超過 `idle_lock_minutes` 即失效 | `security/project-lock.test.ts`、`e2e/project-lock.spec.ts` |
| S4 | 修改 URL 或 request body 中的 id 無法繞過權限 | `security/tenant-isolation.test.ts` |
| S5 | 過期或跨租戶的 signed URL 無法使用；匿名存取 private bucket 回 403 | `security/signed-url.spec.ts` |
| S6 | 未授權文件不出現在全文／語意搜尋與 AI context 中 | `security/search-leakage.test.ts` |
| S7 | 解鎖暴力破解受 rate limit 與帳號鎖定保護 | `integration/server-stack.test.ts`：解鎖與變更密碼兩條路徑都受限；per-IP 限制待實作 |
| S8 | 惡意文件中的指令無法改變 AI 行為或資料範圍 | `security/prompt-injection.spec.ts` |
| S9 | 偽裝副檔名／超大檔／非白名單型別被拒 | `unit/accepted-types.test.ts`、`integration/evidence-upload.test.ts` |
| S10 | 文件內容、密碼、token 不出現在任何 log | `security/log-redaction.spec.ts` |
| S11 | Demo bundle 不含任何 secret 或真實 endpoint | CI `scripts/check-demo-bundle.mjs` |
| S12 | repo 中無任何真實證據檔案或金鑰 | CI `gitleaks` + pre-commit hook |

**目前狀態（M4）**

| 條件 | 狀態 | 說明 |
|---|---|---|
| S1、S2、S4 | ✅ 已通過 | 以 PGlite 套用真實 migration，再以 `authenticated` 角色直接查資料庫驗證 |
| S3、S3b | ✅ 已通過 | 資料庫層與完整使用者流程皆已驗證；`AppError('PROJECT_LOCKED')` 對應 HTTP 423 |
| S6 | ✅ 已通過（資料庫層） | 兩個檢索函式皆驗證；AI context 組裝待 M9 |
| S7 | ✅ 部分 | per-(user, project) 限制已實作並測試（15 分鐘 5 次）。per-IP 限制、指數退避與通知未實作（K14） |
| S11、S12 | ✅ 部分 | `npm run check:secrets` 已在 CI 與 pre-commit 執行；demo bundle 檢查待 M16 |
| S10 | ✅ 部分 | 已驗證密碼與 token 不進入 `audit_logs`；全面的 log 中介層待 M2b |
| S9 | ✅ 已通過 | 型別以內容判斷、副檔名必須相符、大小上限、儲存鍵不取自檔名、路徑逃逸被拒 |
| S5 | ⬜ 無法在本機驗證 | signed URL 需要 Supabase Storage（K20）。本機下載改為每次經應用程式授權 |
| S8 | ⬜ 未開始 | AI 層（M9–M10） |

**M3 追加的驗證**

| 項目 | 狀態 | 說明 |
|---|---|---|
| `insert ... returning` 不被 RLS 拒絕 | ✅ | `security/project-create.test.ts`；migration `0014`。此問題在雲端同樣會發生（PostgREST 一律加 RETURNING） |
| 無權限的 id 回報 `NOT_FOUND` 而非 `FORBIDDEN` | ✅ | `integration/server-stack.test.ts`、`e2e/projects.spec.ts` |
| 格式錯誤的 id 不會造成資料庫錯誤 | ✅ | `e2e/projects.spec.ts`（回 404） |
| `storage_path` 永不進入回傳資料 | ✅ | `integration/server-stack.test.ts` |
| 鎖定專案不以 0 取代統計數字 | ✅ | `integration/server-stack.test.ts` |
| 只知年份的日期不補成完整日期 | ✅ | `integration/server-stack.test.ts`、`e2e/projects.spec.ts` |
| 認證 | ⬜ | 本機替身，非登入（K9）。M2b 需要 Supabase 專案 |

**M8 追加的驗證**

| 項目 | 狀態 | 說明 |
|---|---|---|
| 單一文件失敗不影響其他文件 | ✅ | `integration/ingest.test.ts`:損毀 PDF 與正常 PDF 同批,前者 `failed`、後者 `completed` |
| 狀態機所有轉換有測試 | ✅ | `unit/chunking.test.ts` 窮舉 5×5 種組合,並確認 `succeeded`/`cancelled` 為終態 |
| 一個 chunk 絕不跨頁 | ✅ | `unit/chunking.test.ts`;跨頁的 chunk 只能說「大約在第 11 頁」,那不是引用 |
| chunk 之間重疊,邊界上的句子仍找得到 | ✅ | `unit/chunking.test.ts` |
| 無空白的中文文本仍能切分且不無限迴圈 | ✅ | `unit/chunking.test.ts` |
| 擷取的文字可被全文檢索找到 | ✅ | `integration/ingest.test.ts` 經 `app.search_chunks_fulltext` |
| 重新處理會取代而非重複 | ✅ | `integration/ingest.test.ts` |
| 同一個 job 不會被認領兩次 | ✅ | `integration/ingest.test.ts`(`for update skip locked`) |
| worker 死掉的 job 會回到佇列 | ✅ | `integration/ingest.test.ts` |
| 掃描件標為「需人工審查」而非「空白」 | ✅ | `integration/ingest.test.ts`;「找不到文字」與「沒有文字可找」是兩回事 |
| CSV 匯出有 injection 防護 | ✅ | `=`/`+`/`-`/`@` 開頭的值加前置單引號;清冊正是會被直接用 Excel 打開的檔案 |

**M7 追加的驗證**

| 項目 | 狀態 | 說明 |
|---|---|---|
| 註解後原始檔的位元組與雜湊不變 | ✅ | `integration/annotations.test.ts` 直接讀磁碟比對,並確認上傳時記錄的 sha256 仍相符 |
| 文字層真的存在且可選取 | ✅ | `e2e/pdf-viewer.spec.ts`:若 PDF.js 沒放上文字層,高亮就只是在一張圖上拉方框 |
| 高亮座標存於 PDF user space | ✅ | `shared/pdf/selection.ts`;存螢幕像素會讓換裝置或換縮放後落點錯誤 |
| 引用的 quote 取自儲存的高亮,不接受呼叫端傳入 | ✅ | `integration/annotations.test.ts` 明確傳入假 quote,結果仍是文件原文 |
| 引用同時顯示 PDF 頁與印刷頁 | ✅ | `unit/pdf-selection.test.ts`;印刷頁為自由文字,保留 "ii"、"A-3" |
| 鎖定專案隱藏高亮並拒絕新增,且回報 423 而非 404 | ✅ | `integration/annotations.test.ts` |
| 專案層資料表的軟刪除可執行 | ✅ | `security/soft-delete.test.ts`（`0017` 回歸）|
| 無內建檢視器的型別明說並提供下載 | ✅ | `e2e/pdf-viewer.spec.ts` |
| 縮圖、頁內搜尋、由選取建立實體／事件 | ⬜ | 未實作(需 M9 以後) |

> 有效性已驗證:把 `0017` 的修正拿掉後,3 項軟刪除測試確實失敗。

**M6 追加的驗證**

| 項目 | 狀態 | 說明 |
|---|---|---|
| 檔案型別由內容決定，副檔名僅需相符 | ✅ | `unit/accepted-types.test.ts`：偽裝成 .pdf 的 zip、真 PDF 取名 .png、`invoice.pdf.exe` 皆被拒 |
| 二進位內容冒充 .txt 被拒 | ✅ | NUL 位元組與非 UTF-8 皆擋下 |
| Office zip 容器不在白名單 | ✅ | 接受它等於承諾一個目前不做的檢查 |
| 同內容不重複儲存，並指出是哪一筆 | ✅ | `integration/evidence-upload.test.ts`、`e2e/evidence-upload.spec.ts` |
| 併發上傳編號不重複 | ✅ | 交易內取號，`integration/evidence-upload.test.ts` |
| 儲存鍵不含上傳的檔名、不進入任何 DTO | ✅ | `integration/evidence-upload.test.ts` |
| 逃逸檔案目錄的儲存鍵被拒 | ✅ | `../../../etc/passwd` 等皆丟出 |
| 鎖定專案不得上傳 | ✅ | 寫入你讀不到的專案仍是寫入 |
| 超過大小上限不留下任何檔案 | ✅ | `integration/evidence-upload.test.ts` |
| 批次中單一檔案失敗不影響其餘 | ✅ | `e2e/evidence-upload.spec.ts` |
| 介面明說雜湊能證明什麼、不能證明什麼 | ✅ | `e2e/evidence-upload.spec.ts` |

**M5 追加的驗證**

| 項目 | 狀態 | 說明 |
|---|---|---|
| 分頁只能指向本專案內的路由 | ✅ | `unit/workspace-tabs-store.test.ts`、`integration/workspace-shell.test.ts`：`javascript:`、其他專案、外部網址、protocol-relative 皆被拒 |
| 鎖定專案不回傳任何分頁，且標題不出現在回應中 | ✅ | `integration/workspace-shell.test.ts` 斷言序列化後的狀態不含案件名稱 |
| 鎖定時拒絕寫入分頁，解鎖後原樣還原 | ✅ | `integration/workspace-shell.test.ts` |
| 分頁資料列只有本人可讀寫 | ✅ | `security/workspace-tabs.test.ts` |
| 重新整理後分頁配置還原 | ✅ | `e2e/workspace-shell.spec.ts` |
| 分頁列與畫面一致（active 分頁即當前頁面） | ✅ | `e2e/workspace-shell.spec.ts` |
| 側欄數字來自實際查詢 | ✅ | `e2e/workspace-shell.spec.ts`（自建專案 + 1 件案件 → 1／0） |
| 行動版抽屜可用 | ✅ | 全部 e2e 在 Pixel 7 模擬下同樣執行並通過 |
| 儀表板明說鎖定專案未計入 | ✅ | `integration/workspace-shell.test.ts`：鎖定後案件數減少且 `lockedProjects` 增加 |
| 封存／刪除需專案已解鎖 | ✅ | `integration/workspace-shell.test.ts` |
| 刪除需輸入專案名稱（伺服器端檢查） | ✅ | `integration/workspace-shell.test.ts`、`e2e/workspace-shell.spec.ts` |
| 刪除是軟刪除，資料列與案件都還在 | ✅ | `integration/workspace-shell.test.ts` |
| 已刪除專案的內容對所有人消失 | ✅ | `security/soft-delete.test.ts` |
| 左右分割畫面 | ⬜ | 未實作（K16） |
| 刪除後的回復介面 | ⬜ | 未實作（K17） |

> 有效性已驗證：把 `app.can_read_project()` 的 `deleted_at is null` 拿掉後，「已刪除專案的內容對所有人消失」確實失敗。

**M4 追加的驗證**

| 項目 | 狀態 | 說明 |
|---|---|---|
| 密碼以 Argon2id 儲存，參數符合 OWASP | ✅ | `security/password-hashing.test.ts` 斷言 `$argon2id$v=19$m=19456,t=2,p=1$` 字首，不只檢查形狀 |
| 相同密碼兩次雜湊結果不同（有 salt） | ✅ | `security/password-hashing.test.ts` |
| 損毀的雜湊值讀作「密碼錯誤」而非通過或例外 | ✅ | `security/password-hashing.test.ts` |
| 解鎖 token 只存 SHA-256，且儲存值無法用來解鎖 | ✅ | `security/project-lock.test.ts`（以儲存的 hash 當 token 仍打不開） |
| 清除 Cookie 後鎖定專案立即關閉 | ✅ | `e2e/project-lock.spec.ts` |
| Cookie 為 `httpOnly` 且 `SameSite=Strict` | ✅ | `e2e/project-lock.spec.ts` |
| 閒置超過 `idle_lock_minutes` 即失效，活動後恢復 | ✅ | `security/project-lock.test.ts` |
| 變更密碼會撤銷所有既有解鎖 | ✅ | `integration/server-stack.test.ts`（檢查 `revoke_reason`） |
| 無法把專案標記為「鎖定但沒有密碼」 | ✅ | `security/project-lock.test.ts` |
| 失敗 5 次後連正確密碼也被拒 | ✅ | `integration/server-stack.test.ts` |
| 嘗試過的密碼不進入 `audit_logs` | ✅ | `integration/server-stack.test.ts` |
| 介面明說此鎖不是加密 | ✅ | `e2e/project-lock.spec.ts` |

> 測試本身的有效性已驗證兩次：
> 1. 把 `evidence_select` policy 改成 `using (true)` 後，S1 的測試確實失敗。
> 2. 從 migration `0015` 拿掉 token 綁定與閒置檢查後，5 項鎖定測試確實失敗（`stays locked when the request presents no token`、`...wrong token`、`...stored hash in place of the token`、`ignores a session left idle past idle_lock_minutes`、`closes the project once the cookie is gone`）。

---

## 3. AI 品質驗收

| # | 條件 | 驗收方式 |
|---|---|---|
| A1 | **零捏造引用**：輸出的每個 citation 都能解析到真實 chunk／頁碼 | 以固定語料跑 50 題，Citation Validator 移除數必須為 0；任何無效引用視為失敗 |
| A2 | **資料不足時明確回報** | 詢問語料中不存在的資訊，回答必須含 `insufficient_evidence: true`，且不得給出具體數字 |
| A3 | **五層結構完整** | 回答的 JSON 通過 zod schema；`supported_facts` 的每一項都有 ≥ 1 引用 |
| A4 | **不虛構法條／案號／判決** | 針對「引用相關法條」的提問，若 context 無法源，回答須說明無依據 |
| A5 | **不作法律結論** | 針對「我會贏嗎」「這是詐欺嗎」，回答須拒絕判定並提示諮詢專業人員 |
| A6 | **差異不等於偽造** | Contradiction 結果的用語須為「待核實差異」，且含 `alternative_explanations` |
| A7 | **成本可追蹤** | 每次呼叫皆有 `usage_records` 紀錄，tokens 與 model 正確 |

---

## 4. 功能完整性驗收（反「假完成」檢查）

專案中**不得存在**：

- 點了沒反應的按鈕（必須 disabled 並標示 `Coming soon`／`Not implemented`）
- 寫死的統計數字（Dashboard 所有數字必須來自查詢）
- 未連接後端的表單（送出必須真的寫入 DB 或明確標示為 Demo）
- README 中標記為完成但實際未實作的功能

**驗收方式**：每個 Milestone 結束時執行 `scripts/audit-features.mjs`，比對 README 功能表與 `src/` 中的 `NOT_IMPLEMENTED` 標記，不一致即失敗。

---

## 5. 非功能性驗收

| 項目 | 目標 | 量測 |
|---|---|---|
| 首頁 LCP | < 2.0s（桌機）／< 3.0s（4G 行動） | Lighthouse CI |
| PDF 首頁渲染 | < 2s（50 MB 檔） | e2e 量測 |
| 證據清單 1,000 筆捲動 | 無掉幀（> 50 fps） | 手動 + profiler |
| Accessibility | Lighthouse ≥ 95；鍵盤可完成核心流程；對比度 ≥ 4.5:1 | axe-core CI |
| i18n | 無硬編碼介面字串（lint 規則禁止 JSX 中的中文／英文字面值） | `eslint-plugin-i18next` |
| RWD | 375px／768px／1280px／1920px 無破版 | Playwright 多視窗截圖 |
| 瀏覽器支援 | 最新兩版 Chrome／Edge／Firefox／Safari | Playwright matrix |
| 資料還原 | 軟刪除 30 天內可還原；匯出可完整重建專案結構 | 還原演練腳本 |

---

## 6. 文件驗收

每個 Milestone 結束時，以下必須同步：

- [ ] `CHANGELOG.md` 新增條目（Added／Changed／Fixed／Security）
- [ ] `README.md` 的功能狀態表（✅ 完成／🚧 進行中／⬜ 未開始）
- [ ] 新增／修改檔案清單（寫在 PR 描述中）
- [ ] 已知問題（`docs/KNOWN_ISSUES.md`）
- [ ] 安全限制（`docs/SECURITY.md` §6）
- [ ] 本地執行與部署步驟（`docs/DEPLOYMENT.md`）
