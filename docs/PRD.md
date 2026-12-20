# EvidenceFlow — Product Requirements Document (PRD)

> **Connect Evidence. Discover Relationships. Build the Truth.**
> 版本：0.1（Phase 0 — Planning）
> 最後更新：2026-12-21

---

## 1. 產品定位

EvidenceFlow 是一套 **AI 調查與證據情報工作平台**。它不是 AI PDF 問答網站，也不是文件網路硬碟；它的核心價值在於把「零散文件」轉換成「可查證、可追溯、可關聯的結構化事實網路」。

**與一般 AI 文件工具的差異：**

| 面向 | 一般 AI PDF 工具 | EvidenceFlow |
|---|---|---|
| 資料單位 | 檔案 | 證據（Evidence）＋ 實體 ＋ 事件 ＋ 關係 |
| 分析範圍 | 單一文件 | 單文件／多文件／單案件／多案件／跨專案 |
| 輸出 | 聊天回答 | 可引用、可驗證、可匯出的分析成果與報告 |
| 可信度 | 無來源或弱來源 | 強制逐項引用（證據編號＋頁碼＋原文） |
| 隔離 | 單一使用者空間 | Workspace / Project / Case 多層隔離＋專案密碼 |
| 人工介入 | 無 | 所有 AI 推論均需人工審核狀態（Verification Status） |

### 1.1 目標使用者

| 分群 | 核心需求 | 關鍵功能 |
|---|---|---|
| 一般民眾（自訴／自身糾紛） | 整理自己的資料、看懂文件、準備與律師溝通 | Evidence Library、Timeline、AI Chat |
| 律師／法律事務所 | 多案件管理、證據清冊、待證事實對照、矛盾比對 | Case Management、Evidence Matrix、Contradiction Detection |
| 企業法務／稽核 | 內部調查、跨部門文件比對、稽核軌跡 | Investigation Board、Audit Logs、Reports |
| 調查記者／研究人員 | 人物企業關聯、跨案件線索、來源追溯 | Knowledge Graph、Cross-case Analysis |
| 金融盡職調查／保險理賠 | 文件完整性、金流與日期一致性、缺口分析 | Evidence Gap Analysis、Entity Management |
| 企業風險管理 | 多專案治理、權限控管、私有化部署 | Workspace/Role、Mode C Self-hosted |

### 1.2 不做什麼（Non-goals，第一版）

- 不提供法律意見、勝訴率預測、證明程度判定。
- 不自動判定任何人涉及偽造、詐欺或犯罪。
- 不取代正式證據保全、公證或鑑識（Forensics）程序。
- 不綁定任何單一國家法律體系或單一 AI Provider。
- 不在第一版做即時協作編輯（CRDT）、不做行動原生 App（以 PWA 取代）。

---

## 2. 核心產品原則（不可違反）

1. **Evidence-first**：每一個事實、實體、事件、關係，都必須能回溯到一份證據的具體位置。
2. **Provenance over fluency**：寧可回答「資料不足」，也不產生沒有來源的流暢敘述。
3. **AI proposes, human disposes**：AI 只能「建議」，狀態變更需人工確認並留下紀錄。
4. **Isolation by default**：資料隔離是預設值，不是設定選項。
5. **Server is the source of truth**：所有權限判斷在伺服器端；前端狀態僅為 UX。
6. **Untrusted content**：所有文件內容、檔名、OCR 結果一律視為不可信輸入。
7. **Explainable limits**：產品介面必須主動說明安全範圍與分析限制（例如密碼鎖 ≠ 端對端加密、SHA-256 ≠ 法律證據能力）。

---

## 3. 資訊架構

```text
User
 └── Workspace (team boundary, billing boundary)
      ├── Project (access boundary, optional password lock)
      │    ├── Case (investigation unit)
      │    │    ├── Evidence (linked, not duplicated)
      │    │    ├── Timeline Events
      │    │    ├── Entities & Relationships
      │    │    ├── Claims (Evidence Matrix)
      │    │    ├── AI Sessions & Analysis Results
      │    │    └── Reports
      │    └── Cross-case Analysis
      └── Project ...
```

**關鍵設計決策：**

- **Evidence 屬於 Project，而非 Case。** 同一份證據透過 `evidence_case_links` 關聯多個案件，實體檔案只儲存一份（以 SHA-256 去重）。
- **Project 是權限與鎖定的邊界。** 跨專案分析必須逐一驗證每個來源專案的成員權限與解鎖狀態。
- **Workspace 是計費與成員邊界。** 方案限制（Plan Limits）在 Workspace 層強制執行。

---

## 4. 功能範圍與優先級

P0 = MVP 必要；P1 = 商業化必要；P2 = 擴充。

### 4.1 帳號與空間

| 功能 | 優先級 | 說明 |
|---|---|---|
| Email/Password 註冊登入、Email 驗證 | P0 | Supabase Auth |
| OAuth（Google） | P1 | |
| Workspace 建立／切換／統計 | P0 | 註冊時自動建立 Personal Workspace |
| Workspace 成員與角色（owner/admin/member/viewer） | P1 | |
| Project CRUD、封存、複製、匯出、刪除（二次確認） | P0 | |
| Project 密碼保護與解鎖工作階段 | P0 | 見 §5 |
| 最近使用、收藏 | P1 | |

### 4.2 案件與證據

| 功能 | 優先級 |
|---|---|
| Case CRUD、自訂案件類型、狀態與優先級 | P0 |
| 多檔案／拖曳批次上傳（PDF、TXT、MD、PNG/JPG/WEBP） | P0 |
| SHA-256 雜湊、重複偵測 | P0 |
| 自動 Evidence 編號（可自訂格式，如 E-001／聲證一／Exhibit A） | P0 |
| 完整 Evidence Metadata | P0 |
| 證據↔案件多對多關聯 | P0 |
| 文件版本管理 | P1 |
| DOCX／CSV／XLSX／EML 解析 | P1 |
| 音訊（MP3/WAV/M4A）轉錄與時間碼引用 | P2 |
| 證據清冊匯出（CSV／PDF） | P0 |

### 4.3 文件檢視與引用

| 功能 | 優先級 |
|---|---|
| PDF.js Viewer：翻頁、縮放、縮圖、文字選取、頁內搜尋 | P0 |
| 高亮與註解（不覆寫原檔） | P0 |
| 由選取文字建立：引用／實體／事件／AI 提問 | P0 |
| PDF 頁碼與文件印刷頁碼分別記錄 | P0 |
| 左右並排比較 | P1 |
| 區域截圖引用 | P1 |

### 4.4 AI 能力

| 功能 | 優先級 |
|---|---|
| AI Provider Interface（OpenAI／Anthropic／Gemini／OpenAI-compatible／Ollama） | P0 |
| 文字擷取＋page-aware chunking＋embedding＋RAG | P0 |
| AI Chat with Evidence（含強制引用與五層回答結構） | P0 |
| Document Summary | P0 |
| Multi-document Analysis | P0 |
| Cross-case Analysis | P1 |
| Contradiction Detection | P1 |
| Evidence Gap Analysis | P1 |
| Custom Analysis（自訂指令＋範圍） | P1 |
| OCR（掃描件） | P1 |
| 跨專案分析（需明確授權） | P2 |

**AI 回答強制結構**（所有分析輸出與 Chat 回答皆適用）：

1. `supported_facts` — 有文件支持的事實（必附引用）
2. `party_assertions` — 文件中當事人的主張（非事實）
3. `ai_inferences` — AI 推論（標記為推論）
4. `to_verify` — 待確認事項
5. `alternative_explanations` — 可能的其他解釋
6. `citations` — 原始證據來源清單

### 4.5 調查與呈現

| 功能 | 優先級 |
|---|---|
| Timeline（含日期精確度，不得補齊未知日期） | P0 |
| Entity Management（人物／公司／組織等，含別名與合併建議） | P0 |
| Knowledge Graph（Cytoscape.js，關係視覺樣式依驗證狀態區分） | P0 |
| Evidence Matrix（待證事實 × 證據） | P1 |
| Investigation Board（Kanban） | P1 |
| Report Generator ＋ Report Editor | P1 |
| Global Search（全文＋語意＋metadata） | P0 |
| Dashboard（全域／專案，皆為真實統計） | P0 |

### 4.6 平台

| 功能 | 優先級 |
|---|---|
| Multi-tab Workspace（含狀態持久化與還原） | P0 |
| i18n（zh-Hant／en） | P0 |
| Light/Dark/System 主題 | P0 |
| RWD | P0 |
| PWA | P1 |
| Public Demo Mode（完全隔離的虛構資料） | P1 |
| Usage Tracking／Plan Limits | P1 |
| Subscription（付款） | P2 |

---

## 5. Project Password Protection（產品規格）

**定位**：已登入使用者的「第二道鎖」，用於降低裝置被旁人翻看、共用電腦、誤開錯誤專案的風險。**不是** 端對端加密，**不能** 取代帳號驗證。介面必須明示此範圍。

**流程**

1. 使用者登入帳號（Session 層）。
2. 進入 Workspace → 選擇專案。
3. 專案若啟用密碼 → 顯示解鎖對話框（支援完整密碼或 6–12 位 PIN）。
4. `POST /api/projects/{id}/unlock`：伺服器驗證成員權限 → 驗證 Argon2id 雜湊 → 建立 `project_unlock_sessions` 紀錄。
5. 回傳 httpOnly、SameSite=Strict、Secure 的解鎖 cookie（僅含 session id，不含密碼衍生值）。
6. 之後每一個該專案的 API 呼叫（含檔案下載簽名 URL、AI 分析）都驗證：帳號 → 專案成員 → 有效解鎖紀錄。

**控制項**

- 設定／修改／移除密碼（移除需輸入現有密碼）
- 手動鎖定、閒置自動鎖定（預設 15 分鐘，可設 5–240）
- 離開專案自動重鎖（可選）
- 解鎖有效期（預設 8 小時上限）
- 失敗次數限制（5 次 → 指數退避；10 次 → 鎖定 15 分鐘並寫入 audit log）
- 密碼復原：僅 Project Owner 可透過帳號 Email 二次驗證重設；重設行為一律記錄且通知所有成員

**禁止**

- 明文或可逆儲存密碼
- 將密碼或 PIN 寫入 localStorage／sessionStorage／URL
- 僅以前端狀態判斷是否解鎖
- 鎖定後仍保留文件內容於前端快取（鎖定時須清除 IndexedDB 中該專案的文件快取與 React Query cache）

---

## 6. 部署模式

| | Mode A — Public Demo | Mode B — Private Cloud | Mode C — Self-hosted |
|---|---|---|---|
| 登入 | 不需要 | 必要 | 必要 |
| 資料 | 虛構、靜態 fixture | 使用者真實資料 | 使用者真實資料 |
| 後端 | 無（或唯讀 demo API） | Vercel + Supabase | Docker Compose |
| AI | 預先產生的固定結果，明確標示「Sample analysis」 | 真實 Provider | 本地 LLM／自選 Provider |
| 儲存 | 無 | Supabase Private Storage | 本地磁碟／MinIO |
| 目的 | 展示與行銷 | 正式服務 | 高隱私需求客戶 |

**Mode A 硬性要求**：建置時以 `NEXT_PUBLIC_APP_MODE=demo` 產生靜態輸出，**不打包任何真實 API endpoint 與金鑰**；匿名使用者無法觸發任何 AI API 計費；所有畫面顯示 Demo 橫幅。

---

## 7. 商業化架構（預留）

| Plan | Projects | Storage | AI 分析／月 | 關鍵功能 |
|---|---|---|---|---|
| Free | 1 | 200 MB | 20 | Evidence Library、單文件分析 |
| Personal | 5 | 5 GB | 300 | 多文件分析、Timeline、Chat、報告匯出 |
| Professional | 30 | 50 GB | 2,000 | 跨案件分析、Knowledge Graph、Evidence Matrix、進階模型 |
| Enterprise | 自訂 | 自訂 | 自訂 | 多人協作、角色、Audit Log、私有化部署、API、保存政策 |

所有限制由伺服器端 `usage_records` ＋ `workspaces.plan` 強制執行；前端僅顯示。第一版不啟用金流，但資料表與檢查邏輯先就位。

---

## 8. 風險與法遵聲明（必須出現在 UI）

- AI 分析結果可能有誤，**不構成法律意見**，使用前須由專業人員審查。
- 文件差異不等於偽造；系統僅標示「待核實差異」。
- SHA-256 僅證明「檔案自上傳後未被竄改」，不證明文件內容真實或具證據能力。
- 使用雲端 AI Provider 時，文件片段會傳送至第三方；分析前須取得使用者確認並顯示 Provider 名稱。
- 專案密碼不等同加密；平台管理員在技術上仍可存取儲存資料（Mode B）。

---

## 9. 成功指標（第一版）

| 指標 | 目標 |
|---|---|
| 上傳 20 份 PDF 至可搜尋完成 | < 5 分鐘 |
| AI 回答引用可點擊跳轉正確率 | 100%（引用必須指向真實存在的頁碼） |
| 幻覺率（引用不存在的頁碼／金額） | 0 容忍，以自動化測試驗證 |
| 跨使用者資料洩漏 | 0（RLS 測試全數通過） |
| 重新登入後工作分頁還原成功率 | > 95% |
