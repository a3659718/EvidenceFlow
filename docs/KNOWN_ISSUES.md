# EvidenceFlow — Known Issues & Open Questions

最後更新：2026-12-23（M8）

---

## 1. 目前狀態造成的限制

| # | 項目 | 說明 |
|---|---|---|
| K27 | **沒有背景工作程序** | 佇列、認領(`for update skip locked`)與狀態機都是真的,但沒有常駐的 worker:處理在瀏覽器上傳後自動呼叫一次,或由「處理佇列」按鈕觸發,都在伺服器的請求中執行。關掉瀏覽器,佇列就停著。雲端部署改以排程函式指向同一個佇列,其餘不變。 |
| K28 | 擷取整份文件在記憶體中進行 | 檔案一次讀入,PDF.js 逐頁解析但頁面文字全部累積後才寫入。數百頁的文件尖峰記憶體明顯。 |
| K29 | 印刷頁碼辨識很保守 | 只接受頁首或頁尾、長度 12 以內、純數字或羅馬數字的行。遇到「第 12 頁」「- 12 -」以外的樣式會判為沒有印刷頁碼。刻意如此:引用標錯頁碼比不標更糟。 |
| K24 | 檢視器一次載入整個 PDF | 位元組以單一 `fetch` 取得後交給 PDF.js。大型檔案(接近 100 MB 上限)會在記憶體中完整存在,且沒有串流或分頁預載。 |
| K25 | 沒有縮圖與頁內搜尋 | Wireframe §4.3 有縮圖側欄與頁內搜尋,目前只有翻頁、縮放與頁碼跳轉。 |
| K26 | 高亮只支援 PDF | 圖片與文字檔沒有檢視器,因此也無法高亮或引用;介面明說並提供下載。 |
| K20 | 本機下載不是 signed URL | `/api/evidence/[id]/file` 每次都經應用程式授權（RLS）。雲端設計的 private bucket + 60 秒 signed URL 需要 Supabase Storage，**驗收條件 S5（過期與跨租戶 signed URL）在本機無法驗證**。 |
| K21 | 上傳整個檔案讀進記憶體 | 伺服器以 `formData()` 取得整個檔案後才計算雜湊與驗證。100 MB 上限下單一請求的尖峰記憶體約等於檔案大小；多人同時上傳會疊加。串流雜湊與分片上傳留待需要時再做。 |
| K22 | 沒有病毒掃描 | 型別與結構有驗證，但沒有內容掃描（規格的 Phase 5／Mode C 需求）。PDF 內嵌 JavaScript 的防護要等 M7 的 PDF.js 沙箱。 |
| K23 | 刪除證據不會刪除檔案 | 目前沒有刪除證據的介面；軟刪除專案也不會清除已上傳的檔案。保留期的清除排程尚未實作（與 K17 同一件事）。 |
| K1 | 尚無 AI | 已可建立專案與案件、上傳證據、檢視 PDF 並建立高亮與引用,資料全部來自真實查詢。但**OCR 與 AI 分析皆未實作**（M9 以後）；掃描件沒有文字層,處理後會標記為「需人工審查」並說明需要 OCR;尚未上傳檔案的證據資料列以「尚未有檔案」標示。 |
| K2 | 本機缺少工具 | 此機器未安裝 Docker Desktop、Supabase CLI、GitHub CLI。目前以 PGlite（行程內 PostgreSQL）執行本機資料庫，因此開發與測試**不需要** Docker 或 Supabase CLI；推上雲端（M2b）才需要。 |
| K3 | 倉庫尚未連到 GitHub | `EvidenceFlow/` 已在 M1 初始化為獨立 git repo（不再與 `Desktop\Project` 下的 `LendOnCounter.py` 等無關檔案共用版本歷史），但尚未建立 GitHub remote。CI workflow 要推上 GitHub 後才會實際執行。 |
| K4 | 授權條款未定 | `LICENSE` 尚未建立；公開 repo 前須決定（影響商業化模式）。 |
| K5 | `next dev` 的 HMR WebSocket 與 Playwright 自帶瀏覽器不相容 | 在此環境（Windows + Node 26 + Next 16 Turbopack）中，Playwright 自帶的 Chromium headless shell 無法完成 `ws://localhost:3000/_next/hmr` 的 handshake；HMR 連線失敗會導致該瀏覽器中的頁面**不進行 hydration**，所有互動測試都會逾時。正常瀏覽器開啟 `npm run dev` 完全正常（已實測主題與語系切換）。因此 `playwright.config.ts` 一律以 production build（`npm run build && npm run start`）執行 e2e；這同時也讓測試驗證的是實際出貨的產物。 |
| K6 | 安全測試尚未涵蓋 Auth 與 Storage | `npm run test:security` 已可執行（73 項，以 PGlite 驗證 RLS 政策本身與密碼雜湊）。但 Supabase Auth 流程、Storage policies 與 signed URL 需要真實 Supabase 專案才能測試，屬於 M2b 與 M6。 |
| K8 | M2 尚未完成認證部分 | M2a（資料庫 schema、RLS、seed、測試）已完成且已驗證；M2b（註冊／登入／Email 驗證／忘記密碼）需要 Supabase 專案的 URL 與金鑰才能實作與驗證。 |
| K9 | **認證是本機替身，不是登入** | 本機驅動以 `EF_LOCAL_USER_EMAIL` 指定的單一身分回應所有請求：沒有註冊、沒有密碼驗證、沒有工作階段 Cookie。**授權（RLS、專案成員、專案鎖）是真的，認證不是。** 每一頁頂端都以警示列說明此事。此設定**絕不可**用於任何需要辨識真實使用者的部署；`EF_DATA_DRIVER=supabase` 目前會直接丟出 `NOT_IMPLEMENTED` 而非退回替身，以避免誤設定導致所有人共用同一身分。 |
| ~~K10~~ | ~~鎖定專案的畫面尚未端對端驗證~~ | **已於 M4 解除。** 設定密碼、立即鎖定、輸入錯誤密碼、輸入正確密碼的完整流程已有 e2e 測試（`tests/e2e/project-lock.spec.ts`），並實際在瀏覽器中走過。 |
| K11 | 本機驅動為單一連線 | PGlite 只有一條連線，`src/server/db/index.ts` 以序列化佇列避免交易交錯。這對單人開發足夠，但不適合多人同時使用；雲端驅動會改用連線池。 |
| K12 | 本機驅動於建置產物中讀取倉庫檔案 | 本機驅動在執行期讀取 `supabase/migrations/` 與 `supabase/seed.sql`。這對 Mode C（由 checkout 執行）成立，但不適用於 `output: 'standalone'` 的精簡部署。 |
| K13 | 解鎖 Cookie 使用 `SameSite=Strict` | 從外部連結（信件、通訊軟體）點進專案頁時，瀏覽器不會送出解鎖 Cookie，因此會看到上鎖畫面並需要重新輸入密碼；在站內操作則不受影響。這是刻意的取捨：解鎖是一項權限而非便利設定。若日後判斷此行為造成混淆，改為 `Lax` 的前提是確認所有寫入路徑都受 Origin 檢查保護。 |
| K14 | 解鎖嘗試次數限制為「每人每專案」，沒有專案層級的總閘門 | 限制以 `audit_logs` 中該使用者在該專案的失敗次數計算（15 分鐘內 5 次）。刻意不做專案層級的總次數限制：那會讓任何一位成員只要故意輸錯，就能把其他成員一起鎖在門外。代價是擁有 N 位成員的專案，每 15 分鐘的嘗試上限是 5N 次——但這需要先取得 N 個工作區帳號，而取得帳號本身已是更高的權限。`project_passwords.locked_until` 保留給管理者手動凍結，程式會遵守但目前不會自行設定。 |
| K15 | 閒置自動鎖定沒有前端倒數 | 閒置逾時由資料庫在下一次請求時判定，前端不會主動倒數或提示。使用者可能在閒置後點擊時才發現已上鎖。安全設定頁會顯示「閒置到期」時間（UTC），但沒有即時倒數或自動導向。 |
| K16 | 沒有左右分割畫面 | Wireframe 的 `⌘\` 分割尚未實作。目前的內容型別只有總覽／案件／證據／設定，分割後兩邊多半是同類頁面，價值有限；等 M7（PDF 檢視）與 M10（AI 對話）之後再做。 |
| K17 | 刪除後的 30 天保留沒有介面 | 刪除是軟刪除，資料列保留且擁有者在資料庫層仍看得見（migration `0016`），但**沒有「已刪除」清單可以回復**，也沒有逾期清除的排程。目前要救回只能直接操作資料庫。 |
| K18 | 分頁同步最多可能遺失 10 秒的變動 | 分頁配置以 10 秒 debounce 同步到伺服器，並在頁面隱藏時補送一次。瀏覽器被強制結束（當機、強制關閉）時，最後一段變動只存在於本機 IndexedDB——同一台機器重開仍會還原，換一台裝置則會看到較舊的配置。 |
| K19 | 分頁的捲動位置與未儲存標記未實作 | Wireframe 的 tab 狀態包含 `scrollState` 與 `dirty`。目前沒有可捲動或可編輯的內容，兩者要等 M7。 |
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

M4 補充：

- **專案密碼不是加密。** 已鎖定專案的內容在資料庫中仍是明文，持有 service role 金鑰的人（包含伺服器本身）可以讀取。專案密碼擋的是「在你已登入的裝置前的人」，安全設定頁與 `docs/SECURITY.md §3.2` 都明說這一點。
- **審計日誌不記錄 IP。** 除非設定 `EF_AUDIT_IP_SALT`，`audit_logs.ip_hash` 一律為 null。IPv4 空間小到可以窮舉，未加鹽的 SHA-256 幾秒就能還原，那等於把個資以「看起來有保護」的形式存下來；寧可不記錄。
- **分頁標題是內容。** 分頁標題寫著案件名稱，因此鎖定專案時伺服器不回傳任何分頁，並要求瀏覽器清除本機副本。但在鎖定**之前**已寫入該瀏覽器 IndexedDB 的副本，只有在使用者再次開啟該專案頁面時才會被清掉——若使用者鎖定後就再也不打開這個專案，那份副本會留在機器上。
- **解鎖 Session 仍可被服務端讀取。** `project_unlock_sessions` 只存 token 的 SHA-256，且 `token_hash` 欄位不授權給 `authenticated`；但 service role 仍可讀取整張表。

---

## 4. 回報問題

開發期間發現的問題請記錄於此檔或 GitHub Issues，包含：重現步驟、預期與實際行為、影響範圍、是否涉及安全。
