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

## 1. 本機執行（Mode B 開發）

```powershell
git clone https://github.com/<your-account>/evidenceflow.git
```

```powershell
cd evidenceflow; npm install
```

```powershell
Copy-Item .env.example .env.local
```

M1 階段 `.env.local` 可以直接沿用 `.env.example` 的預設值（不需要任何金鑰）：

```powershell
npm run dev
```

開啟 http://localhost:3000

自 M2 起，還需要啟動本地資料庫：

```powershell
npx supabase start
```

```powershell
npx supabase db reset
```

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
npm run test:security
```

RLS 測試會在 Node 行程內啟動 PostgreSQL（PGlite）、套用 `supabase/migrations/` 的全部 migration，再以 `authenticated` 角色直接查資料庫。**不需要 Docker、也不需要 Supabase 帳號**，所以可以在每次 commit 執行。它不涵蓋 Supabase Auth 與 Storage policies（需要真實專案）。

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
