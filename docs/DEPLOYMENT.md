# EvidenceFlow — Deployment Guide

版本：0.1（Phase 0）／最後更新：2026-12-21

> **目前狀態（M1）**：§1 的本機執行步驟已可運作，且**不需要** Supabase 或 AI 金鑰。§2 之後（Supabase、Vercel、Demo、Docker）要到 M2 以後才會實際生效；本文件先定義流程與所需資源，讓你可以提前準備帳號。

---

## 0. 本機開發環境檢查（此機器現況）

| 工具 | 需求 | 現況 |
|---|---|---|
| Node.js | ≥ 20 | ✅ v26.14.0 |
| npm | ≥ 10 | ✅ 11.21.3 |
| Python | ≥ 3.11（僅 Phase 4 worker 需要） | ✅ 3.13.15 |
| Git | ≥ 2.40 | ✅ 2.56.0 |
| Docker Desktop | Mode C 需要 | ❌ 未安裝 |
| Supabase CLI | 本地 DB 與 migration 需要 | ❌ 未安裝 |
| GitHub CLI (`gh`) | 選用（建立 repo 方便） | ❌ 未安裝 |

安裝建議（需要時再裝）：

```powershell
npm install -g supabase
```

```powershell
winget install --id GitHub.cli -e
```

```powershell
winget install --id Docker.DockerDesktop -e
```

---

## 1. 本機執行（本機資料驅動）

```powershell
git clone https://github.com/<your-account>/evidenceflow.git
```

```powershell
cd evidenceflow; npm install
```

```powershell
Copy-Item .env.example .env.local
```

`.env.local` 可以直接沿用 `.env.example` 的預設值（**不需要任何金鑰**）：

```powershell
npm run dev
```

開啟 http://localhost:3000/projects

首次啟動時，`EF_DATA_DRIVER=local` 會：

1. 在 `EF_LOCAL_DATA_DIR`（預設 `.evidenceflow/pgdata`）建立行程內的 PostgreSQL（PGlite）；
2. 套用 `supabase/local/auth-shim.sql`，補上 Supabase 才有的 `auth.users`、`auth.uid()` 與三個角色；
3. 依序套用 `supabase/migrations/` 的全部 migration，並記錄於 `public.ef_local_migrations`；
4. 建立 `EF_LOCAL_USER_EMAIL` 指定的身分（經由**正式的** `auth.users` trigger 建立 profile 與 Personal Workspace）；
5. 若資料庫為空且 `EF_LOCAL_SEED=true`，載入 `supabase/seed.sql` 的虛構範例案件。

> ### ⚠️ 本機驅動沒有認證
>
> `EF_LOCAL_USER_EMAIL` 是**開發用的身分替身**，不是帳號：沒有註冊、沒有密碼驗證、沒有工作階段 Cookie。
> **授權（RLS、專案成員、專案鎖）是真的，認證不是。**
> 此設定**絕不可**用於任何需要辨識真實使用者的部署。`EF_DATA_DRIVER=supabase` 目前會直接丟出 `NOT_IMPLEMENTED`，刻意不退回替身，以免誤設定讓所有人共用同一身分。見 `KNOWN_ISSUES.md` K9。

要重新開始（會刪除本機所有資料）：

```powershell
Remove-Item -Recurse -Force .evidenceflow
```

不需要 Docker，也不需要 `npx supabase start`。要改用雲端資料庫，需先完成 M2b 並設定 `EF_DATA_DRIVER=supabase` 與 Supabase 金鑰。

**測試指令**

```powershell
npm run check
```

（`typecheck` → `lint` → 單元測試 → 金鑰外洩檢查）

```powershell
npx playwright install chromium
```

```powershell
npm run test:e2e
```

E2E 會自行執行 `npm run build && npm run start` 後再測試 production 產物，原因見 `KNOWN_ISSUES.md` K5。

```powershell
npm run test:integration
```

以同一個本機驅動驗證 guards、service 與 repository：無權限的 id 回 `NOT_FOUND`、鎖定專案不洩漏統計與內容、`storage_path` 永不進入回傳資料、跨專案 case id 被拒。

```powershell
npm run test:security
```

RLS 測試會在 Node 行程內啟動 PostgreSQL（PGlite）、套用 `supabase/migrations/` 的全部 migration，再以 `authenticated` 角色直接查資料庫。**不需要 Docker、也不需要 Supabase 帳號**，所以可以在每次 commit 執行。它不涵蓋 Supabase Auth 與 Storage policies（需要真實專案）。

---

## 1.1 「推上 GitHub 之後就能用網址打開了嗎？」

**不能。** 這是最容易誤會的一點，值得寫清楚。

GitHub 存放的是**原始碼**。要有一個可以用瀏覽器打開的網址，需要有人**執行**這些程式碼。EvidenceFlow 是 Next.js 的伺服器應用程式：每一頁都在伺服器上查資料庫、檢查權限、套用 RLS 之後才產生 HTML。沒有在跑的 Node 行程，就沒有網站。

| 做法 | 結果 |
|---|---|
| 推到 GitHub | 只有程式碼。別人可以 clone 下來自己跑，但沒有可打開的網址 |
| GitHub Pages | **不適用。** Pages 只能放靜態檔案，不執行 Node，也沒有資料庫 |
| Vercel（Mode B） | 可以，但**需要先完成 M2b 並連上 Supabase**（原因見下） |
| 自己的機器 / VPS（Mode C） | 可以，`npm run build && npm run start` |

### 為什麼現在直接丟上 Vercel 不會成功

本機資料驅動（PGlite）有兩個前提在 Vercel 上不成立：

1. **它在執行期讀取倉庫裡的檔案** —— `supabase/migrations/` 與 `supabase/seed.sql`（KNOWN_ISSUES K12）。
2. **它把資料庫寫在本機磁碟**。Vercel 的函式檔案系統是唯讀且用完即丟的，每次請求可能換一台機器。寫進去的東西不會留下。

所以雲端部署必須走 Supabase 驅動，也就是 M2b。

### 而且在那之前，有一件事比「能不能打開」更要緊

> ⚠️ **現在沒有登入功能。** 本機驅動以設定檔指定的單一身分回應**每一個**請求。
>
> 如果就這樣部署到一個公開網址，**任何知道網址的人，都會直接以那個身分進入，看到全部的專案、案件與證據**。沒有密碼、沒有註冊、沒有任何阻擋 —— 連那個身分自己都不需要證明。
>
> 專案密碼鎖擋不住這件事：它是帳號登入之外的「第二道」關卡，而第一道現在不存在。
>
> 因此：**在 M2b 完成之前，這份程式碼只能在你自己的機器上跑。** 推程式碼到 GitHub 是安全的（倉庫裡只有虛構的範例資料，沒有金鑰，CI 也有金鑰外洩檢查）；把它**部署成公開網站**不是。

### 如果你只是想給別人看

規格裡的 **Mode A（Public Demo）** 就是為此設計的：完全靜態、虛構資料、不呼叫任何 AI、可以放 GitHub Pages。那是 **M16**，目前尚未實作（見 §5）。

---

## 2. Supabase 設定（Mode B）

1. 於 https://supabase.com 建立專案（區域建議選離使用者最近者；法律資料請確認資料落地需求）。
2. **Database → Extensions**：啟用 `vector`、`pg_trgm`、`pgcrypto`。
3. **Storage**：建立 bucket `evidence`、`derived`、`exports`，全部設為 **Private**；僅 `demo` 可為 public。
4. **Authentication**：啟用 Email provider、開啟 Confirm email；設定 Site URL 與 Redirect URLs。
5. **Settings → API**：取得 `Project URL`、`anon key`、`service_role key`。
6. 套用 migration：

```powershell
npx supabase link --project-ref <your-project-ref>
```

```powershell
npx supabase db push
```

> ⚠️ `service_role key` 等同資料庫最高權限。只放在伺服器端環境變數，**絕不**放進 `NEXT_PUBLIC_*`、前端程式碼或 repo。

---

## 3. Vercel 部署（Mode B）

1. 在 Vercel 匯入 GitHub repo。
2. Framework 選 Next.js；Build Command `npm run build`。
3. 於 **Settings → Environment Variables** 分別設定 Production 與 Preview 的變數（見 §4）。
4. **Settings → Functions**：確認 Route Handler 的 `maxDuration`（AI 串流與 pipeline 需要較長時間；Hobby 方案上限較低，必要時升級或改用外部 worker）。
5. 於 Supabase Authentication 的 Redirect URLs 加入 Vercel 網域。

**注意事項**

- Vercel request body 上限約 4.5 MB → 檔案一律由瀏覽器直傳 Supabase Storage（signed upload URL），不經 Vercel。
- 背景處理使用 `waitUntil` / Background Function；超長工作需分片，狀態機可續跑。

---

## 4. 環境變數

| 變數 | 位置 | 說明 |
|---|---|---|
| `EF_DATA_DRIVER` | **僅伺服器** | `local`（PGlite）\| `supabase`（需 M2b） |
| `EF_LOCAL_DATA_DIR` | **僅伺服器** | 本機資料目錄，預設 `.evidenceflow/pgdata`；`memory://` 開頭則全在記憶體 |
| `EF_LOCAL_USER_EMAIL` | **僅伺服器** | 本機身分替身，**不是帳號**（K9） |
| `EF_LOCAL_USER_NAME` | **僅伺服器** | 本機身分的顯示名稱 |
| `EF_LOCAL_SEED` | **僅伺服器** | 空資料庫首次啟動時是否載入虛構範例案件 |
| `EF_AUDIT_IP_SALT` | **僅伺服器** | 選填（≥ 16 字元）。審計日誌 `ip_hash` 的鹽。**未設定時完全不記錄來源位址**：未加鹽的 IP 雜湊幾秒就能還原，等於把個資以「看起來有保護」的形式存下來 |
| `NEXT_PUBLIC_APP_MODE` | 前端 | `cloud` \| `demo` \| `selfhost` |
| `NEXT_PUBLIC_SITE_URL` | 前端 | 例 `https://app.evidenceflow.io` |
| `NEXT_PUBLIC_SUPABASE_URL` | 前端 | Supabase Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 前端 | anon key（僅用於 auth 流程） |
| `SUPABASE_SERVICE_ROLE_KEY` | **僅伺服器** | 資料庫最高權限 |
| `UNLOCK_TOKEN_PEPPER` | **僅伺服器** | unlock token 雜湊用 pepper（32+ bytes 隨機） |
| `IP_HASH_SALT` | **僅伺服器** | audit log 的 IP 雜湊鹽 |
| `AI_PROVIDER` | 僅伺服器 | `anthropic` \| `openai` \| `gemini` \| `openai_compatible` \| `ollama` |
| `AI_CHAT_MODEL` / `AI_EMBEDDING_MODEL` | 僅伺服器 | 模型名稱 |
| `ANTHROPIC_API_KEY` | 僅伺服器 | 選用 |
| `OPENAI_API_KEY` | 僅伺服器 | 選用 |
| `GOOGLE_API_KEY` | 僅伺服器 | 選用 |
| `OPENAI_COMPATIBLE_BASE_URL` | 僅伺服器 | 自架或代理端點 |
| `OLLAMA_BASE_URL` | 僅伺服器 | Mode C 本地模型 |
| `RATE_LIMIT_BACKEND` | 僅伺服器 | `memory`（dev）\| `postgres`（prod） |
| `MAX_UPLOAD_MB` | 僅伺服器 | 預設 100 |

**CI 檢查**：任何 `NEXT_PUBLIC_` 開頭且名稱含 `KEY`／`SECRET`／`TOKEN`（除 `ANON_KEY` 白名單外）的變數會讓建置失敗。

---

## 5. Mode A — Public Demo（GitHub Pages）

```powershell
npm run build:demo
```

- 以 `NEXT_PUBLIC_APP_MODE=demo` 執行 `next build` 並輸出靜態檔（`output: 'export'`）。
- 資料來源：`src/modules/demo/fixtures/*.json`（虛構案件「東海貿易借款糾紛」等）。
- 所有 AI 區塊顯示 `Sample analysis — not generated live`，無任何對外 API 呼叫。
- GitHub Actions `.github/workflows/demo.yml` 在 `main` 推送時建置並部署至 `gh-pages`。
- **建置後檢查**：`scripts/check-demo-bundle.mjs` 掃描輸出目錄，若出現 `service_role`、`sk-`、`SUPABASE_URL` 等字串即失敗。

---

## 6. Mode C — Self-hosted（Docker Compose）

```yaml
# docker-compose.yml（Phase 5 M20 交付，此處為設計）
services:
  app:
    build: .
    environment:
      NEXT_PUBLIC_APP_MODE: selfhost
      DATABASE_URL: postgres://ef:${DB_PASSWORD}@db:5432/evidenceflow
      STORAGE_DRIVER: minio
      AI_PROVIDER: ollama
      OLLAMA_BASE_URL: http://ollama:11434
    ports: ["3000:3000"]
    depends_on: [db, minio]
  db:
    image: pgvector/pgvector:pg16
    volumes: ["./data/db:/var/lib/postgresql/data"]
    environment:
      POSTGRES_USER: ef
      POSTGRES_PASSWORD: ${DB_PASSWORD}
      POSTGRES_DB: evidenceflow
  minio:
    image: minio/minio
    command: server /data --console-address ":9001"
    volumes: ["./data/storage:/data"]
  ollama:
    image: ollama/ollama
    volumes: ["./data/ollama:/root/.ollama"]
  worker:                      # Phase 4+
    build: ./services/document-worker
    depends_on: [db, minio]
```

**備份**

```powershell
./scripts/backup.ps1 -Output .\backups\
```

產生加密壓縮檔（`pg_dump` + storage 目錄 + age/gpg 加密）。還原腳本 `scripts/restore.ps1`。

---

## 7. CI/CD

```text
.github/workflows/
├── ci.yml        # ✅ 已建立（M1）：quality（typecheck/lint/unit/secret-scan）＋ e2e ＋ 選用 gitleaks
├── demo.yml      # ⬜ M16：build demo → GitHub Pages ＋ demo bundle 檢查
└── release.yml   # ⬜ M18：tag → changelog 檢查 → Vercel production promote
```

`ci.yml` 中的 gitleaks job 預設關閉，需在 repository variables 設定 `ENABLE_GITLEAKS=true` 才會執行（私有組織 repo 另需 `GITLEAKS_LICENSE` secret）。不論是否啟用，`npm run check:secrets` 都會在 quality job 與 pre-commit hook 中執行。

**分支策略**：`main`（可部署）← PR ← `feat/*` / `fix/*`。PR 必須通過 CI 與安全測試套件才能合併。

---

## 8. 上線前檢查清單

- [ ] 所有 Storage bucket 為 Private（`demo` 除外）
- [ ] RLS 已在所有業務表啟用且 `force`
- [ ] `tests/security/` 全數通過
- [ ] 無任何 `NEXT_PUBLIC_*` 含 secret
- [ ] CSP 與安全標頭已設定並以 securityheaders.com 驗證
- [ ] Supabase PITR／備份已啟用
- [ ] 速率限制在 production 使用 `postgres` 後端（非記憶體）
- [ ] 錯誤回報不外洩堆疊與內部細節
- [ ] 法律免責聲明與資料處理說明已在 UI 顯示
- [ ] 隱私權政策與服務條款頁面已就緒（上線必要）
- [ ] `CHANGELOG.md` 與 README 功能狀態表已更新
