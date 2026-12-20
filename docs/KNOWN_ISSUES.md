# EvidenceFlow — Known Issues & Open Questions

最後更新：2026-12-21（M1）

---

## 1. 目前狀態造成的限制

| # | 項目 | 說明 |
|---|---|---|
| K1 | 僅有骨架 | M1 交付的是應用程式骨架（i18n、主題、工具鏈）。沒有帳號、資料庫、證據或 AI 功能；首頁清楚標示哪些已實作、哪些未實作。 |
| K2 | 本機缺少工具 | 此機器未安裝 Docker Desktop、Supabase CLI、GitHub CLI。M2（本地 DB／migration）前需安裝 Supabase CLI；Mode C 需要 Docker。 |
| K3 | 倉庫尚未連到 GitHub | `EvidenceFlow/` 已在 M1 初始化為獨立 git repo（不再與 `Desktop\Project` 下的 `LendOnCounter.py` 等無關檔案共用版本歷史），但尚未建立 GitHub remote。CI workflow 要推上 GitHub 後才會實際執行。 |
| K4 | 授權條款未定 | `LICENSE` 尚未建立；公開 repo 前須決定（影響商業化模式）。 |
| K5 | `next dev` 的 HMR WebSocket 與 Playwright 自帶瀏覽器不相容 | 在此環境（Windows + Node 26 + Next 16 Turbopack）中，Playwright 自帶的 Chromium headless shell 無法完成 `ws://localhost:3000/_next/hmr` 的 handshake；HMR 連線失敗會導致該瀏覽器中的頁面**不進行 hydration**，所有互動測試都會逾時。正常瀏覽器開啟 `npm run dev` 完全正常（已實測主題與語系切換）。因此 `playwright.config.ts` 一律以 production build（`npm run build && npm run start`）執行 e2e；這同時也讓測試驗證的是實際出貨的產物。 |
| K6 | 安全測試尚未涵蓋 Auth 與 Storage | `npm run test:security` 已可執行（51 項，以 PGlite 驗證 RLS 政策本身）。但 Supabase Auth 流程、Storage policies 與 signed URL 需要真實 Supabase 專案才能測試，屬於 M2b 與 M6。 |
| K8 | M2 尚未完成認證部分 | M2a（資料庫 schema、RLS、seed、測試）已完成且已驗證；M2b（註冊／登入／Email 驗證／忘記密碼）需要 Supabase 專案的 URL 與金鑰才能實作與驗證。 |
| K7 | `AGENTS.md` 由 Next.js 自動產生 | `next dev` 會自動寫入／還原此檔案；它屬於工具產物，刻意一併納入版本控制以保持工作區乾淨。 |

---

## 2. 待決設計問題（Open Questions）

| # | 問題 | 影響 | 建議 |
|---|---|---|---|
| Q1 | Embedding 模型與維度 | `document_embeddings.embedding` 的 `vector(N)` 寫死維度；換模型需 migration | 先定 1536 維（OpenAI `text-embedding-3-small` 或相容模型）；若要支援多模型並存，改為每模型一張分表 |
| Q2 | 中文斷詞與全文檢索 | PostgreSQL 內建 FTS 對中文支援有限 | 第一版用 `pg_trgm` + `simple` configuration + bigram；若效果不足，Phase 3 評估 `zhparser`（Supabase 不一定支援）或改以語意檢索為主 |
| Q3 | 資料落地（Data Residency） | 法律資料可能有在地化要求 | 建立 Supabase 專案時選擇區域；Enterprise 客戶走 Mode C |
| Q4 | Vercel 執行時間限制 | 大型 PDF 的 embedding 可能超時 | 分片處理 + 狀態機續跑；必要時提前導入 Phase 4 worker |
| Q5 | OCR 方案 | 伺服器端 OCR 在 Vercel 上難以執行 | 第一版用瀏覽器端 Tesseract.js 或外部 OCR API；Mode C 用 PaddleOCR |
| Q6 | 音訊轉錄成本與隱私 | Whisper API 會外送錄音 | 延後至 Phase 4+；Mode C 用本地 Whisper |
| Q7 | 證據編號的中文序號 | 「聲證一之一」等格式的自動遞增規則複雜 | 提供樣板 + 手動覆寫；自動取號僅處理數字與英文序列 |
| Q8 | 實體消歧 | 同名不同人、同人不同名 | 一律不自動合併；僅提供建議 + 人工確認 + 可拆分；以統一編號等識別碼為主要依據 |
| Q9 | 跨專案分析的授權 UX | 如何讓使用者清楚知道哪些專案資料被送進同一次分析 | 要求逐專案勾選 + 顯示解鎖狀態 + 分析結果標註來源專案 |
| Q10 | 報告 DOCX 匯出 | 伺服器端產生 DOCX 需額外相依 | 先支援 Markdown／HTML／PDF；DOCX 於 M15 以 `docx` 套件實作 |
| Q11 | 協作同時編輯 | 兩人同時改同一筆資料 | 第一版用樂觀鎖（`updated_at` 版本檢查）+ 衝突提示，不做 CRDT |
| Q12 | 方案額度的計費口徑 | 「AI 分析次數」如何定義（每次呼叫？每份文件？） | 建議以 `usage_records` 的 token 為實際成本基準，對使用者顯示為「分析次數」並設雙重上限 |

---

## 3. 已知安全限制

見 [SECURITY.md §6](SECURITY.md)。摘要：非端對端加密、第三方 AI 資料外送、第一版無完整防毒掃描、雜湊不等於證據能力、AI 可能誤判、第一版無多區域備援。

---

## 4. 回報問題

開發期間發現的問題請記錄於此檔或 GitHub Issues，包含：重現步驟、預期與實際行為、影響範圍、是否涉及安全。
