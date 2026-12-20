# Changelog

本專案遵循 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/) 與 [Semantic Versioning](https://semver.org/lang/zh-TW/)。

## [Unreleased]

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
