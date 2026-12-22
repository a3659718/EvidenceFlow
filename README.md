# EvidenceFlow

**Connect Evidence. Discover Relationships. Build the Truth.**

EvidenceFlow — AI Investigation & Evidence Intelligence Platform

一套把零散文件轉換成「可查證、可追溯、可關聯」事實網路的 AI 調查與證據情報工作平台。適用於律師、企業法務、稽核、調查記者、盡職調查與理賠人員，以及需要整理自身案件資料的一般使用者。

---

## ⚠️ 目前狀態：Phase 1 完成 · Phase 2 完成（M6、M7、M8）

**應用程式骨架 ＋ 完整資料庫與權限層 ＋ 專案／案件／證據管理 ＋ 專案密碼鎖 ＋ 多分頁工作區 ＋ 證據檔案上傳 ＋ 完整設計文件。**

- `npm run dev` 之後開啟 `/projects` 即可建立專案與案件、瀏覽範例證據。資料存放於行程內的真實 PostgreSQL（PGlite），**不需要 Docker、Supabase 帳號或任何 API Key**。
- 畫面上的每一個數字都來自實際查詢；尚未實作的功能以虛線面板標示里程碑，不以假按鈕冒充。
- 專案可設定密碼鎖（Argon2id）。鎖定後，內容在**資料庫層**就讀不到：解鎖需要同時持有解鎖工作階段與對應的 `httpOnly` Cookie，閒置逾時與「立即鎖定」都是真的。
- 專案有多分頁工作區：**分頁就是它要開啟的路由**，因此不存在「打開後是佔位內容」的分頁；配置寫入 IndexedDB 並同步到資料庫，換台裝置也還原。
- 可以上傳證據檔案（PDF／圖片／文字，單檔上限 100 MB）。**檔案類型以內容判斷,不以副檔名為準**；相同內容不重複儲存；檔案寫在 `.evidenceflow/files`,不進版本控制。
- 上傳的 PDF 可以直接在瀏覽器中開啟、選取文字、建立高亮與引用。**原始檔不會被修改** —— 高亮是文件旁邊的資料列,有測試直接比對註解前後的檔案雜湊。
- 上傳的 PDF 會自動擷取文字、分頁、分塊並建立全文索引。**一個讀不了的檔案只讓自己失敗**,同批其他文件照常完成。掃描件會標記為「需人工審查」並說明需要 OCR,而不是假裝它是空白文件。
- `npm run test:security` 會套用全部 migration，並以 `authenticated` 角色直接驗證 RLS 政策。

> **認證尚未實作。** 本機驅動以設定檔指定的單一身分回應所有請求：沒有註冊、沒有密碼驗證、沒有工作階段。
> **授權（RLS、專案成員、專案鎖）是真的，認證不是。** 每一頁頂端都有警示列說明。
> 此設定絕不可用於需要辨識真實使用者的部署；詳見 [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md) K9。

Phase 0 的設計文件：

| 文件 | 內容 | 狀態 |
|---|---|---|
| [docs/PRD.md](docs/PRD.md) | 產品需求、使用者、功能優先級、商業化架構 | ✅ |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 系統架構、模組邊界、授權管線、AI 層、RAG | ✅ |
| [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | 40+ 資料表、ER Diagram、RLS policies | ✅ |
| [docs/API_SPEC.md](docs/API_SPEC.md) | 全部 REST／SSE 端點、錯誤碼、結構化輸出 schema | ✅ |
| [docs/SECURITY.md](docs/SECURITY.md) | 威脅模型（20 項）、控制措施、安全測試清單 | ✅ |
| [docs/UI_WIREFRAME.md](docs/UI_WIREFRAME.md) | 版面、設計 tokens、關鍵畫面、元件清單、i18n | ✅ |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Phase 0–5／M1–M20 里程碑與完成定義 | ✅ |
| [docs/ACCEPTANCE_CRITERIA.md](docs/ACCEPTANCE_CRITERIA.md) | MVP 20 項流程、安全門檻、AI 品質門檻 | ✅ |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | 本地／Vercel／Supabase／Demo／Docker 部署 | ✅ |
| [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md) | 已知問題與限制 | ✅ |
| docs/USER_GUIDE.md | 使用手冊 | ⬜ 待 Phase 5 |

---

## 功能狀態

✅ 已完成　🚧 進行中　⬜ 未開始

### Phase 1 — Application Foundation
| 功能 | 狀態 | Milestone |
|---|---|---|
| Next.js 骨架、TypeScript strict、Tailwind 設計 tokens | ✅ | M1 |
| i18n（繁中／英文）、Light/Dark/System 主題 | ✅ | M1 |
| ESLint 模組邊界規則、Vitest、Playwright、CI、金鑰外洩檢查 | ✅ | M1 |
| 資料庫 Migration（40 張表）、RLS policies、Seed | ✅ | M2a |
| RLS 安全測試（PGlite） | ✅ | M2a |
| 本機資料驅動（PGlite，真實 migration 與 RLS） | ✅ | M3 |
| Server guards（成員、鎖定、寫入權限） | ✅ | M3 |
| Project／Case 建立與瀏覽、Evidence 清單、真實統計 | ✅ | M3 |
| 註冊／登入／Email 驗證 | ⬜ | M2b（需 Supabase 專案） |
| 專案密碼保護與解鎖工作階段 | ✅ | M4 |
| 閒置自動鎖定、立即鎖定、解鎖嘗試次數限制、稽核日誌 | ✅ | M4 |
| 多分頁工作區（固定／排序／還原／快捷鍵）、專案側欄、行動版抽屜 | ✅ | M5 |
| Workspace 切換、總覽儀表板、專案封存／回復／軟刪除 | ✅ | M5 |
| 左右分割畫面、分頁捲動位置與未儲存標記 | ⬜ | 待 M7 |

### Phase 2 — Evidence Management
| 功能 | 狀態 | Milestone |
|---|---|---|
| 批次／拖曳上傳、SHA-256、重複偵測、自動編號 | ✅ | M6 |
| 檔案型別以 magic bytes 驗證、大小上限、私有儲存 | ✅ | M6 |
| Signed URL 直傳 | ⬜ | 需 Supabase Storage（M2b 之後） |
| Evidence Library 篩選／排序／標籤／metadata 編輯、證據↔案件關聯 | ⬜ | M7 |
| PDF Viewer、高亮註解、引用建立與跳轉 | ✅ | M7 |
| 縮圖、頁內搜尋 | ⬜ | 未排程 |
| 文件處理管線（Job queue、文字擷取、page-aware chunking） | ✅ | M8 |
| 證據清冊 CSV 匯出 | ✅ | M8 |
| 背景工作程序（目前由瀏覽器觸發處理） | ⬜ | 需雲端排程 |

### Phase 3 — AI Intelligence
| 功能 | 狀態 | Milestone |
|---|---|---|
| AI Provider Interface（多家可切換） | ⬜ | M9 |
| Chunking／Embedding／Hybrid RAG／Citation Validator | ⬜ | M9 |
| AI Chat with Evidence（五層結構化回答） | ⬜ | M10 |
| 多文件與跨案件分析 | ⬜ | M11 |
| OCR | ⬜ | M12 |

### Phase 4 — Investigation Features
| 功能 | 狀態 | Milestone |
|---|---|---|
| Timeline（含日期精確度） | ⬜ | M13 |
| Entity Management、Knowledge Graph | ⬜ | M14 |
| Contradiction Detection、Evidence Gap、Evidence Matrix | ⬜ | M15 |
| Investigation Board、Report Generator | ⬜ | M15 |

### Phase 5 — Deployment & Commercialization
| 功能 | 狀態 | Milestone |
|---|---|---|
| Public Demo（完全隔離） | ⬜ | M16 |
| PWA、RWD、效能最佳化 | ⬜ | M17 |
| 用量計量與方案限制 | ⬜ | M18 |
| 安全測試套件 | ⬜ | M19 |
| Self-hosted（Docker Compose） | ⬜ | M20 |

> 本表由 `scripts/audit-features.mjs` 於每個 Milestone 結束時檢查，不允許標記為完成但未實作的功能。

---

## 技術選型

**Frontend**　Next.js (App Router) · React · TypeScript · Tailwind CSS · Radix UI + cva（shadcn/ui 風格元件，但對應本專案自有的 design tokens，不使用 shadcn CLI 產生的變數名） · Lucide · next-intl · next-themes · Zustand · TanStack Query/Table · React Hook Form · Zod · PDF.js · Cytoscape.js · Recharts · IndexedDB

> 其中 Zustand、TanStack、React Hook Form、PDF.js、Cytoscape、Recharts、IndexedDB 將於需要它們的 Milestone 才加入相依套件，避免安裝未使用的套件。

**Backend**　Next.js Route Handlers · Supabase (Auth / PostgreSQL / Private Storage / RLS / pgvector)　｜　Phase 4+：Python FastAPI · PyMuPDF · PaddleOCR · Whisper

**AI**　統一 `AIProvider` interface，支援 OpenAI / Anthropic / Gemini / OpenAI-compatible / Ollama。所有金鑰僅存於伺服器端。

**Deployment**　GitHub Actions · Vercel · Supabase · Docker Compose

詳見 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

---

## 三種部署模式

| | Mode A — Public Demo | Mode B — Private Cloud | Mode C — Self-hosted |
|---|---|---|---|
| 登入 | 不需要 | 必要 | 必要 |
| 資料 | 虛構、靜態 | 使用者真實資料 | 使用者真實資料 |
| AI | 預先產生的樣本 | 真實 Provider | 本地模型／自選 |
| 部署 | GitHub Pages | Vercel + Supabase | Docker Compose |

Demo 模式與私人資料**完全隔離**，且匿名使用者無法觸發任何 AI 計費。

---

## 本地執行

需求：Node.js ≥ 20（本專案以 26 開發，見 `.nvmrc`）。

```powershell
npm install
```

```powershell
Copy-Item .env.example .env.local
```

```powershell
npm run dev
```

開啟 http://localhost:3000 ，再點「開啟專案列表」或直接前往 http://localhost:3000/projects 。

首次啟動會在 `.evidenceflow/pgdata` 建立本機資料庫、套用 `supabase/migrations/` 的全部 migration，並載入 `supabase/seed.sql` 的虛構範例案件。**不需要 Supabase、Docker 或任何 API Key。**

要重新開始，刪除該目錄即可：

```powershell
Remove-Item -Recurse -Force .evidenceflow
```

### 檢查與測試

```powershell
npm run check
```

（依序執行 `typecheck`、`lint`、單元測試與金鑰外洩檢查。）

```powershell
npm run test:security
```

（在 Node 行程內啟動 PostgreSQL、套用 `supabase/migrations/`，驗證 RLS 政策。不需要 Docker 或 Supabase 帳號。）

```powershell
npm run test:integration
```

（以同樣的方式驗證 guards、service 與 repository：鎖定專案不洩漏統計與內容、`storage_path` 永不進入回傳資料、跨專案 id 被拒。）

```powershell
npx playwright install chromium; npm run test:e2e
```

E2E 測試會自行建置並以 production 模式啟動應用程式後再執行，原因見 [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md) K5。

`npm install` 會自動安裝 git pre-commit hook（阻擋 `.env`、PDF／音訊等證據檔與外洩金鑰進入版本庫）。

> 完整部署步驟（含 Supabase 設定）見 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

---

## 安全與隱私

安全性在本專案屬於 P0 需求。核心控制包括：伺服器端授權管線、PostgreSQL Row Level Security、租戶隔離、私有 Storage 與短效簽名 URL、Argon2id 密碼雜湊、速率限制、CSP、Prompt Injection 緩解、Citation Validator、稽核紀錄。

完整威脅模型與測試清單見 [docs/SECURITY.md](docs/SECURITY.md)。

### 重要限制（誠實揭露）

- 專案密碼**不是**端對端加密；Mode B 下平台管理員技術上可存取儲存資料。需要 E2EE 請使用 Mode C。
- 使用雲端 AI Provider 時，文件片段會傳送至第三方；可改用本地模型。
- SHA-256 僅證明「自上傳後未被竄改」，**不證明**文件內容真實或具法律證據能力。
- AI 分析可能有誤，**不構成法律意見**，所有結論需由專業人員覆核。
- 系統不會、也不應將資料差異判定為偽造、詐欺或犯罪。

---

## 貢獻與開發流程

1. 從 `main` 開分支：`feat/<scope>` 或 `fix/<scope>`。
2. 每次修改後執行 `npm run typecheck && npm run lint && npm run test`。
3. PR 描述需列出新增／修改檔案、未完成項目、已知問題。
4. 更新 `CHANGELOG.md` 與本 README 的功能狀態表。
5. CI（含安全測試）通過才可合併。

**禁止事項**：將真實證據或個資上傳至此 repo；將 API Key 寫入前端；使用公開 Storage bucket 存放私人文件。

---

## 授權

待定（建議：核心 AGPL-3.0 + 商業授權雙軌，或全專案 MIT；請於第一次公開前確認）。見 `LICENSE`。
