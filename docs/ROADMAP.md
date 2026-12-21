# EvidenceFlow — Development Roadmap

版本：0.1（Phase 0）／最後更新：2026-12-21

每個 Milestone 都有可驗收的產出與「完成定義（DoD）」。**未通過該 Milestone 的測試，不進入下一個 Milestone。**

共同 DoD（適用於每個 Milestone）：
- 對應的 unit／integration 測試通過，`npm run typecheck` 與 `npm run lint` 無錯。
- 新增或變更的 API 均通過授權管線（含鎖定專案測試）。
- `CHANGELOG.md` 更新；README 的「已完成／未完成」清單同步。
- 不得以假資料或未連線的按鈕冒充完成功能；未完成項目標記為 `Not implemented`。

---

## Phase 0 — Planning & Architecture ✅（本次交付）

| 產出 | 檔案 |
|---|---|
| PRD | `docs/PRD.md` |
| 系統架構 | `docs/ARCHITECTURE.md` |
| 資料庫 Schema ＋ ER Diagram | `docs/DATABASE_SCHEMA.md` |
| API 規格 | `docs/API_SPEC.md` |
| 安全威脅模型 | `docs/SECURITY.md` |
| UI Wireframe | `docs/UI_WIREFRAME.md` |
| 部署方式 | `docs/DEPLOYMENT.md` |
| 驗收條件 | `docs/ACCEPTANCE_CRITERIA.md` |
| 開發路線圖 | 本檔 |

---

## Phase 1 — Application Foundation

### M1 — 專案骨架（約 1 週）
- Next.js 15 App Router + TypeScript strict + Tailwind + shadcn/ui + ESLint 模組邊界規則
- Vitest + Playwright 設定、CI（typecheck／lint／test／gitleaks）
- i18n（zh-Hant／en）、Light/Dark/System 主題、基礎 layout
- **DoD**：`npm run dev` 可啟動；CI 綠燈；語系與主題切換可運作並持久化

### M2 — 資料庫與認證（約 1 週）

拆成兩半，因為後半需要 Supabase 專案的金鑰。

**M2a — 資料庫與權限層 ✅ 已完成**
- Migrations `0001`–`0013`：40 張表、helper functions、全部 RLS policies、向量與全文檢索函式
- `profiles` trigger、註冊時自動建立 Personal Workspace
- `seed.sql`（虛構範例案件，可重複執行）
- PGlite 測試環境：套用真實 migration 後以 `authenticated` 角色直接查資料庫
- **DoD 達成**：`npm run test:security` 通過，涵蓋租戶隔離、專案鎖定、檢索外洩、seed 正確性
- M3 追加 `0014`：修正 `insert ... returning` 被 SELECT policy 拒絕（PostgREST 一律加 RETURNING，雲端同樣受影響）
- M4 追加 `0015`：`app.is_project_unlocked()` 改為同時檢查請求送出的解鎖 token 與閒置時間；新增 `app.presented_unlock_tokens()`、`app.revoke_unlock_sessions()` 與 `projects_lock_requires_password` trigger

**M2b — 認證流程 ⬜ 需要 Supabase 專案**
- Supabase Auth：註冊／登入／登出／Email 驗證／忘記密碼
- Server/Browser Supabase client 與 middleware session 更新
- 以 Supabase 驅動替換 `src/server/auth/identity.ts` 的本機替身（guards 本身已在 M3 完成，不需重寫）
- **DoD**：以真實專案跑過一次完整註冊→登入→建立專案流程；RLS 測試改以 anon client 對真實 Supabase 再跑一次

### M3 — Workspace / Project / Case ✅ 已完成（繞過認證）
- 本機資料驅動（PGlite）：套用真實 migration、真實 RLS，**不需要 Docker 或雲端帳號**
- `src/server/guards`：`requireUser` → `requireProjectMember` → `requireUnlocked` → `requireProjectWriter`
- Project 建立與清單、Case 建立與詳情、Evidence 清單、**真實統計**
- **DoD 達成**：15 項 integration + 13 項 e2e 通過；統計數字直接來自 SQL；鎖定專案不顯示統計
- **未完成**：Workspace 切換 UI、Project 封存／刪除、Global Dashboard（待 M5 的工作區外殼一併處理）；認證仍為本機替身（K9）

### M4 — Project Password Lock ✅ 已完成
- Argon2id（`@node-rs/argon2`，m=19456／t=2／p=1）設定／變更／移除，全部需要目前密碼
- 解鎖 session + `httpOnly`／`SameSite=Strict` 的每專案 Cookie；**Cookie 才是憑證**：migration `0015` 讓 `app.is_project_unlocked()` 要求請求實際送出對應 token
- 閒置自動鎖（`idle_lock_minutes`，於資料庫判定）、絕對到期（`unlock_ttl_minutes`）、使用者自行「立即鎖定」
- 嘗試次數限制：per-(user, project)，15 分鐘內 5 次；每次設定／變更／移除／解鎖／失敗／封鎖都寫 `audit_logs`
- `projects_lock_requires_password` constraint trigger：不存在「鎖定但沒有密碼」的專案
- **DoD 達成**：128 項 vitest（含 12 項密碼雜湊、14 項鎖定 RLS、12 項鎖定流程整合）與 34 項 e2e 全數通過；移除 token 綁定或閒置檢查會讓 5 項測試失敗（已實際驗證）
- **未完成**：per-IP 限制、指數退避、失敗通知（K14）；前端閒置倒數（K15）；PIN 形式（schema 已預留 `kind`）；鎖定時清除前端快取（要等 M6 有檔案與快取才有意義）

### M5 — Multi-tab Workspace Shell（約 1 週）
- 分頁新增／關閉／固定／排序／恢復、快捷鍵、左右分割、IndexedDB + `workspace_tabs` 同步
- Sidebar 導覽、行動版抽屜
- **DoD**：重新登入後工作環境還原；e2e 分頁操作測試通過

---

## Phase 2 — Evidence Management

### M6 — 上傳與 Evidence Library（約 1.5 週）
- Signed upload URL 直傳、批次／拖曳上傳、進度與失敗重試
- 伺服器端 SHA-256 驗算、重複偵測、自動編號（交易取號）
- Evidence 清單（虛擬化）、篩選、排序、標籤、metadata 編輯、證據↔案件關聯
- **DoD**：`upload-validation.spec.ts` 通過；20 份 PDF 批次上傳成功；重複檔不重複儲存

### M7 — PDF Viewer 與引用（約 1.5 週）
- PDF.js viewer（翻頁、縮放、縮圖、文字選取、頁內搜尋、頁碼跳轉）
- 高亮／註解（不覆寫原檔）、由選取建立引用／實體／事件／AI 提問
- `pdf_page` 與 `printed_page` 分別記錄；引用可點擊跳轉
- **DoD**：引用跳轉定位正確；原始檔雜湊在註解後不變

### M8 — 文件處理管線（約 1 週）
- Job queue（`FOR UPDATE SKIP LOCKED`）、狀態機、進度、取消、重試、批次
- 文字擷取、page-aware chunking、頁面儲存
- 證據清冊匯出（CSV／PDF）
- **DoD**：單一文件失敗不影響專案其他功能；狀態機所有轉換有測試

---

## Phase 3 — AI Intelligence

### M9 — AI 基礎建設（約 1.5 週）
- `AIProvider` interface ＋ OpenAI／Anthropic adapter（可切換）
- Embedding 產生、pgvector HNSW index、hybrid search（vector ∪ FTS ＋ RRF）
- Citation Validator、usage metering
- **DoD**：`search-leakage.spec.ts`、`citation-integrity.spec.ts` 通過

### M10 — AI Chat with Evidence（約 1.5 週）
- SSE 串流、停止／重新生成、多 session、命名、搜尋、收藏、匯出
- 五層結構化回答、引用卡片、點擊跳轉原文
- 資料外送同意提示（顯示 Provider）
- **DoD**：`prompt-injection.spec.ts` 通過；無來源時明確回報資料不足

### M11 — 多文件與跨案件分析（約 1.5 週）
- Document Summary、Multi-document Analysis、Cross-case Analysis、Custom Analysis
- 分析歷史、結果快取、人工審核狀態
- **DoD**：跨案件分析需逐專案驗證權限；分析結果可匯出

### M12 — OCR（約 1 週）
- 無文字層自動 OCR（先以 Tesseract.js／服務端方案，Mode C 可換 PaddleOCR）
- OCR 信心度顯示與「此頁為 OCR 結果」標示
- **DoD**：掃描件可搜尋；OCR 頁的引用標示來源為 OCR

---

## Phase 4 — Investigation Features

### M13 — Timeline（約 1 週）
- 年／月／日檢視、多案件／多人物／多公司時間軸、篩選、顏色、手動新增、AI 建議事件、拖曳調整、CSV/PDF 匯出
- **DoD**：日期精確度不被自動補齊（僅知年份不顯示 1/1）

### M14 — Entities & Knowledge Graph（約 1.5 週）
- 實體 CRUD、別名、AI 擷取、重複偵測與合併建議（需人工確認）、拆分、版本歷史
- Cytoscape 圖譜：展開層級、篩選、最短路徑、共同關聯、節點詳情、PNG/SVG/JSON 匯出
- 驗證狀態以不同視覺樣式呈現
- **DoD**：同名實體不自動合併；每條關係可追溯證據

### M15 — Contradiction / Gap / Matrix / Board / Reports（約 2.5 週）
- Contradiction Detection（含 Finding 結構與替代解釋）
- Evidence Gap Analysis、Evidence Matrix、Investigation Board
- Report Generator ＋ Report Editor ＋ 匯出（PDF／DOCX／MD／HTML／CSV／JSON）
- **DoD**：報告含分析限制與人工審查狀態；AI 不輸出證明程度或勝訴率

---

## Phase 5 — Deployment & Commercialization

### M16 — Public Demo（約 1 週）
- `NEXT_PUBLIC_APP_MODE=demo` 靜態輸出、虛構案件 fixture、Demo 橫幅
- CI 檢查 demo bundle 不含任何 secret 與真實 endpoint
- **DoD**：Demo 與私人資料完全隔離；匿名使用者無法觸發 AI 計費

### M17 — PWA、RWD、效能（約 1 週）
- Service worker、安裝提示、離線瀏覽已快取文件（僅未鎖定專案）
- Lighthouse：Performance ≥ 90、Accessibility ≥ 95

### M18 — Usage、Plans、Docs（約 1 週）
- `usage_records` 計量、plan 限制伺服器端強制、用量頁
- `USER_GUIDE.md`、部署文件、CHANGELOG、Release v0.1.0

### M19 — Security Hardening（約 1 週）
- 完整 `tests/security/` 套件、滲透測試清單、相依套件稽核、速率限制壓測
- **DoD**：§SECURITY.md §4 全部測試通過

### M20 — Mode C Self-hosted（約 1.5 週）
- `docker-compose.yml`（app + postgres/pgvector + minio + ollama 可選）
- 本地 AI、離線瀏覽、加密備份腳本

---

## 時程概覽

```mermaid
gantt
    dateFormat YYYY-MM-DD
    title EvidenceFlow Milestones（以單人全職估算，實際依投入調整）
    section Phase 1
    M1 骨架            :m1, 2026-12-22, 7d
    M2 DB/Auth         :m2, after m1, 7d
    M3 WS/Project/Case :m3, after m2, 10d
    M4 Project Lock    :m4, after m3, 7d
    M5 Multi-tab       :m5, after m4, 7d
    section Phase 2
    M6 Upload/Library  :m6, after m5, 10d
    M7 PDF Viewer      :m7, after m6, 10d
    M8 Pipeline        :m8, after m7, 7d
    section Phase 3
    M9 AI 基礎         :m9, after m8, 10d
    M10 AI Chat        :m10, after m9, 10d
    M11 多文件分析      :m11, after m10, 10d
    M12 OCR            :m12, after m11, 7d
    section Phase 4
    M13 Timeline       :m13, after m12, 7d
    M14 Entities/Graph :m14, after m13, 10d
    M15 Matrix/Reports :m15, after m14, 17d
    section Phase 5
    M16 Demo           :m16, after m15, 7d
    M17 PWA/RWD        :m17, after m16, 7d
    M18 Usage/Docs     :m18, after m17, 7d
    M19 Security       :m19, after m18, 7d
    M20 Self-hosted    :m20, after m19, 10d
```

**MVP 界線**：M1–M11 完成即達成 `docs/ACCEPTANCE_CRITERIA.md` 的 20 項 MVP 流程（第 15 項基礎知識圖譜與第 16 項時間軸需提前納入 M11 的最小版本，或將 M13／M14 的最小可用版提前）。建議實務作法：**M1–M11 ＋ M13/M14 的最小版本 = MVP**。

---

## 需要使用者決策／外部資源的項目

| 項目 | 何時需要 | 說明 |
|---|---|---|
| Supabase 專案 | M2 開始前 | 需要 project URL、anon key、service role key（免費方案可開始） |
| AI Provider API Key | M9 開始前 | 建議先用一家；embedding 與 chat 可分開選用。會產生費用 |
| GitHub Repository | M1 | 需決定建立 `evidenceflow` 私有 repo（本專案目前位於另一個 repo 之下） |
| Vercel 專案 | M16 前 | 免費方案可開始；注意 serverless 執行時間限制 |
| 網域 | Phase 5 | 選用 |
| 付費金流（Stripe） | Phase 5 之後 | 第一版不啟用 |

以上皆不會由開發流程自行建立或啟用；需要時會先向你說明並等待你提供。
