# EvidenceFlow — API Specification

版本：0.1（Phase 0）／最後更新：2026-12-21
傳輸：HTTPS／JSON／Next.js Route Handlers（`/api/*`）

---

## 1. 通用約定

### 1.1 認證與授權

| 憑證 | 形式 | 用途 |
|---|---|---|
| Auth session | Supabase cookie（httpOnly, Secure, SameSite=Lax） | 使用者身分 |
| Project unlock | `ef_unlock_{projectId}` cookie（httpOnly, Secure, SameSite=Strict, Path=/） | 專案解鎖狀態 |
| CSRF | `x-ef-csrf` header + double-submit cookie | 所有狀態變更請求 |

所有 `/api/*` 請求都經過 `requireUser → requireProjectMember → requireUnlocked → requireQuota` 管線（見 ARCHITECTURE §4）。

### 1.2 統一回應格式

```jsonc
// 成功
{ "data": { /* ... */ }, "meta": { "requestId": "req_...", "cursor": "..." } }

// 失敗
{ "error": { "code": "PROJECT_LOCKED", "message": "Project is locked.", "details": {} },
  "meta": { "requestId": "req_..." } }
```

### 1.3 錯誤碼

| HTTP | code | 說明 |
|---|---|---|
| 400 | `VALIDATION_ERROR` | zod 驗證失敗，`details` 含欄位錯誤 |
| 401 | `UNAUTHENTICATED` | 未登入或 session 過期 |
| 402 | `QUOTA_EXCEEDED` | 方案額度用盡 |
| 403 | `FORBIDDEN` | 角色不足 |
| 404 | `NOT_FOUND` | 不存在**或**無權限（刻意混淆） |
| 409 | `CONFLICT` | 重複編號、版本衝突、重複雜湊 |
| 413 | `FILE_TOO_LARGE` | 超過單檔上限 |
| 415 | `UNSUPPORTED_FILE_TYPE` | 副檔名／magic bytes 不符白名單 |
| 423 | `PROJECT_LOCKED` | 需解鎖（前端開啟解鎖對話框） |
| 429 | `RATE_LIMITED` | `Retry-After` header |
| 500 | `INTERNAL_ERROR` | 不外洩內部細節 |

### 1.4 分頁

Cursor-based：`?limit=50&cursor=<opaque>`，回應 `meta.cursor` 為下一頁；`limit` 上限 200。

---

## 2. Auth & Profile

| Method | Path | 說明 |
|---|---|---|
| `POST` | `/api/auth/signup` | 建立帳號（Supabase），同時建立 Personal Workspace |
| `POST` | `/api/auth/login` | 登入 |
| `POST` | `/api/auth/logout` | 登出並撤銷所有 unlock sessions |
| `POST` | `/api/auth/resend-verification` | 重寄驗證信（rate limited） |
| `GET` | `/api/me` | 目前使用者 + workspaces + preferences |
| `PATCH` | `/api/me` | 更新 display name / locale / theme |

---

## 3. Workspace

| Method | Path | 說明 |
|---|---|---|
| `GET` | `/api/workspaces` | 使用者所屬 workspaces |
| `POST` | `/api/workspaces` | 建立（受 plan 限制） |
| `GET` | `/api/workspaces/:id` | 詳情 + 統計（真實計算） |
| `PATCH` | `/api/workspaces/:id` | 更新（admin+） |
| `GET` | `/api/workspaces/:id/members` | 成員清單（admin+） |
| `POST` | `/api/workspaces/:id/members` | 邀請（admin+） |
| `PATCH` | `/api/workspaces/:id/members/:userId` | 變更角色（owner/admin） |
| `DELETE` | `/api/workspaces/:id/members/:userId` | 移除成員 |
| `GET` | `/api/workspaces/:id/usage` | 用量與配額 |

---

## 4. Project

| Method | Path | 說明 |
|---|---|---|
| `GET` | `/api/projects?workspaceId=&status=&q=` | 清單（不含鎖定專案的內容統計） |
| `POST` | `/api/projects` | 建立 |
| `GET` | `/api/projects/:id` | 詳情（鎖定時僅回傳 name/icon/locked 標記） |
| `PATCH` | `/api/projects/:id` | 更新 |
| `POST` | `/api/projects/:id/duplicate` | 複製結構（可選是否複製證據連結） |
| `POST` | `/api/projects/:id/archive` | 封存 |
| `POST` | `/api/projects/:id/export` | 建立匯出工作（JSON + 檔案 zip） |
| `DELETE` | `/api/projects/:id` | 軟刪除 |
| `DELETE` | `/api/projects/:id?permanent=true` | 永久刪除，需 `{ confirmName, password }` 二次確認 |
| `GET` | `/api/projects/:id/stats` | 專案 Dashboard 統計 |

### 4.1 Project Lock

| Method | Path | Body | 說明 |
|---|---|---|---|
| `POST` | `/api/projects/:id/password` | `{ password, kind }` | 設定密碼（Argon2id，伺服器端雜湊） |
| `PUT` | `/api/projects/:id/password` | `{ currentPassword, newPassword }` | 修改 |
| `DELETE` | `/api/projects/:id/password` | `{ currentPassword }` | 移除保護 |
| `POST` | `/api/projects/:id/unlock` | `{ password }` | 驗證成功 → 設定 unlock cookie；回傳 `{ expiresAt }` |
| `POST` | `/api/projects/:id/lock` | — | 立即鎖定（撤銷此使用者所有 unlock session） |
| `POST` | `/api/projects/:id/unlock/heartbeat` | — | 更新 `last_active_at`（閒置計時） |
| `GET` | `/api/projects/:id/unlock/status` | — | `{ locked, unlocked, expiresAt, idleTimeoutAt }` |
| `POST` | `/api/projects/:id/password/reset-request` | — | Owner 以 Email 驗證重設（通知全體成員） |

**Rate limit**：`unlock` 每 IP 每分鐘 10 次、每 (user, project) 每 5 分鐘 5 次；連續失敗 10 次鎖定 15 分鐘。所有結果（成功與失敗）寫入 `audit_logs`。

#### M4 的實作狀態

M4 以 **server actions** 實作，不是上表的 REST 端點。原因是這些操作全部由表單送出，Next.js 會對每個 server action 請求檢查 `Origin`（即 CSRF 防護），而密碼只以 `FormData` 傳遞、直接交給 service，不經過任何序列化的 JSON 回應。上表的 REST 形式保留給 M2b 之後的外部 API。

| Server action（`src/app/(app)/projects/[projectId]/lock-actions.ts`） | 對應 service | 權限 |
|---|---|---|
| `setProjectPasswordAction` | `setProjectPassword` | owner，且專案目前未鎖定 |
| `changeProjectPasswordAction` | `changeProjectPassword` | owner，且必須已解鎖 + 正確的目前密碼 |
| `removeProjectPasswordAction` | `removeProjectPassword` | owner，且必須已解鎖 + 正確的目前密碼 |
| `unlockProjectAction` | `unlockProject` | 任一成員 |
| `lockProjectAction` | `lockProjectNow` | 任一成員（只影響自己的解鎖） |

與上表的差異，以及理由：

- **沒有 heartbeat 端點。** `last_active_at` 由 `requireProjectMember()` 在每次開啟專案時更新。獨立的 heartbeat 會讓一個只是開著分頁、沒有在用的瀏覽器無限期維持解鎖，那正是閒置鎖要防的情況。
- **`lock` 只撤銷呼叫者自己的 session**，不是全專案。一位成員能把其他人一起鎖出去的話，那是干擾同事的手段，不是安全功能。變更密碼則確實撤銷全部。
- **實際的 rate limit 是每 (user, project) 每 15 分鐘 5 次**，達到後連正確密碼也拒絕。per-IP 限制與指數退避尚未實作（KNOWN_ISSUES K14）。
- **`password/reset-request` 尚未實作**：需要 Email 寄送，屬於 M2b 之後。目前忘記專案密碼等於無法開啟該專案的內容——安全設定頁尚未明說這一點，列為 M5 的文案工作。

錯誤碼對應：密碼錯誤回 `VALIDATION_FAILED`（422，訊息為 i18n key），達到次數限制回 `RATE_LIMITED`（429），鎖定專案的內容請求回 `PROJECT_LOCKED`（423）。

### M5 的 server actions

同樣以 server action 實作，理由同上。

| Server action | 對應 service | 權限 |
|---|---|---|
| `syncTabsAction` | `saveTabState` | 專案成員，且專案必須已解鎖 |
| `selectWorkspaceAction` | `selectWorkspace` | 該工作區的成員 |
| `archiveProjectAction` / `restoreProjectAction` | `archiveProject` / `restoreProject` | 專案擁有者，且專案必須已解鎖 |
| `deleteProjectAction` | `deleteProject` | 專案擁有者、已解鎖，且需輸入專案名稱（伺服器端檢查） |

- `syncTabsAction` **不丟例外**：它跑在計時器上，使用者沒有要求它，所以一次背景同步失敗不應該變成錯誤畫面。鎖定專案回 `skipped`，那是「同步送出時專案剛好被鎖上」的正常結果。
- 封存與刪除都要求專案**已解鎖**，不只是看得到。否則「我讀不到但我可以刪掉」會讓專案鎖失去意義。
- 分頁同步**不寫稽核日誌**：它每幾秒一次，寫進去只會把真正重要的紀錄淹掉。它不是安全事件。

---

## 5. Case

| Method | Path |
|---|---|
| `GET` | `/api/projects/:projectId/cases` |
| `POST` | `/api/projects/:projectId/cases` |
| `GET` | `/api/cases/:id` |
| `PATCH` | `/api/cases/:id` |
| `DELETE` | `/api/cases/:id` |
| `GET` | `/api/cases/:id/evidence` |
| `POST` | `/api/cases/:id/evidence` — `{ evidenceIds[], roleInCase? }` 建立關聯（不複製檔案） |
| `DELETE` | `/api/cases/:id/evidence/:evidenceId` — 解除關聯 |

---

## 6. Evidence & Upload

### 6.1 上傳流程（三步）

```text
1) POST /api/evidence/upload-url     → { evidenceId, uploadUrl, storagePath, expiresIn }
2) PUT  <uploadUrl>                   (瀏覽器直傳 Supabase Storage)
3) POST /api/evidence/:id/ingest      → { jobId }  啟動處理管線
```

```jsonc
// 1) request
{ "projectId": "uuid", "caseIds": ["uuid"], "filename": "contract.pdf",
  "mimeType": "application/pdf", "fileSize": 2481920, "sha256": "…client-computed…" }
```

伺服器檢查：plan 配額 → mime 白名單 → 大小上限 → 產生 `evidence` 列（`processing_status='uploading'`）與 signed upload URL（5 分鐘有效）。
**客戶端 sha256 僅作為去重提示，伺服器在 ingest 時重新驗算並以伺服器值為準。**

| Method | Path | 說明 |
|---|---|---|
| `GET` | `/api/evidence?projectId=&caseId=&q=&status=&tags=&sort=` | 清單（虛擬化分頁） |
| `GET` | `/api/evidence/:id` | 詳情（含 metadata、關聯案件、處理狀態） |
| `PATCH` | `/api/evidence/:id` | 更新 metadata（不影響原檔） |
| `DELETE` | `/api/evidence/:id` | 軟刪除 |
| `GET` | `/api/evidence/:id/download` | 302 → 60 秒 signed URL（寫入 audit log） |
| `GET` | `/api/evidence/:id/pages/:page/text` | 單頁文字（供 viewer 搜尋） |
| `POST` | `/api/evidence/:id/versions` | 上傳新版本 |
| `GET` | `/api/evidence/:id/versions` | 版本歷史 |
| `POST` | `/api/evidence/:id/reprocess` | 重新分析 |
| `POST` | `/api/evidence/bulk` | 批次更新 tags／案件關聯／驗證狀態 |
| `GET` | `/api/evidence/check-duplicate?projectId=&sha256=` | 重複偵測 |
| `POST` | `/api/projects/:id/evidence/export` | 證據清冊 CSV／PDF |

**編號產生**：`POST /api/projects/:id/numbering` 設定格式樣板（`E-{n:000}`／`聲證{n:cjk}`／`Exhibit {n:A}`），`ingest` 時由伺服器以交易方式取號，避免併發重號。

---

## 7. Annotations & Citations

| Method | Path |
|---|---|
| `GET` / `POST` | `/api/evidence/:id/annotations` |
| `PATCH` / `DELETE` | `/api/annotations/:id` |
| `POST` | `/api/citations` — `{ evidenceId, chunkId?, pdfPage, printedPage?, quote, paragraph? }` |
| `GET` | `/api/citations/:id/resolve` — 回傳跳轉所需 `{ evidenceId, pdfPage, rects, quote }` |

---

## 8. Entities, Relationships, Events, Claims

| Method | Path | 說明 |
|---|---|---|
| `GET`/`POST` | `/api/projects/:id/entities` | 支援 `?type=&q=&verification=` |
| `GET`/`PATCH`/`DELETE` | `/api/entities/:id` | |
| `POST` | `/api/entities/:id/aliases` | |
| `POST` | `/api/entities/merge` | `{ sourceIds[], targetId, reason }` — **需人工確認**，記錄 audit |
| `POST` | `/api/entities/:id/split` | 還原合併 |
| `GET` | `/api/entities/duplicates?projectId=` | 重複建議（僅建議，不自動合併） |
| `GET`/`POST` | `/api/projects/:id/relationships` | |
| `PATCH`/`DELETE` | `/api/relationships/:id` | 含 `verification_status` 變更（需 reason） |
| `GET`/`POST` | `/api/projects/:id/events` | 支援 `?from=&to=&type=&caseId=&entityId=` |
| `PATCH`/`DELETE` | `/api/events/:id` | |
| `GET` | `/api/projects/:id/timeline?view=year|month|day` | 聚合後的時間軸資料 |
| `POST` | `/api/projects/:id/timeline/export` | CSV／PDF |
| `GET`/`POST` | `/api/projects/:id/claims` | Evidence Matrix |
| `PATCH` | `/api/claims/:id` | 變更狀態時 `statusReason` 必填 |
| `POST`/`DELETE` | `/api/claims/:id/evidence` | 關聯／解除（含 stance） |
| `GET` | `/api/projects/:id/matrix` | 主張 × 證據矩陣 |

**日期精確度**：所有日期欄位必須與 `*_precision` 一併提交；若 precision 為 `year`，API 拒絕帶有月日的輸入值被當作確定日期使用（儲存為該年 1 月 1 日但 precision 標記為 `year`，UI 僅顯示年份）。

---

## 9. Knowledge Graph

| Method | Path | 說明 |
|---|---|---|
| `GET` | `/api/projects/:id/graph?rootId=&depth=1&types=&caseId=&from=&to=` | 節點與邊（依 depth 展開） |
| `GET` | `/api/projects/:id/graph/path?from=&to=&maxDepth=5` | 最短關聯路徑 |
| `GET` | `/api/projects/:id/graph/common?ids=a,b` | 共同關聯節點 |
| `POST` | `/api/projects/:id/graph/export` | PNG／SVG／JSON |

回應中每條邊都帶 `verificationStatus` 與 `evidenceCount`，供前端以不同視覺樣式呈現（已確認／文件記載／待核實）。

---

## 10. AI

### 10.1 Chat（SSE 串流）

```http
POST /api/ai/chat
Content-Type: application/json
Accept: text/event-stream
```

```jsonc
{
  "sessionId": "uuid|null",
  "projectId": "uuid",
  "scope": { "type": "selected_documents", "evidenceIds": ["uuid"], "caseIds": [], "projectIds": [] },
  "message": "比較這兩份文件中的金額與日期",
  "provider": "anthropic", "model": "claude-opus-5"
}
```

串流事件：

```text
event: status   data: {"phase":"retrieving","chunks":12}
event: delta    data: {"text":"根據 "}
event: citation data: {"id":"c1","evidenceNumber":"E-001","pdfPage":12,"quote":"…","chunkId":"uuid"}
event: done     data: {"messageId":"uuid","structured":{…},"usage":{"in":8421,"out":932}}
event: error    data: {"code":"PROVIDER_ERROR","message":"…"}
```

`POST /api/ai/chat/stop` — 中止生成（保留已產生內容並標記 `stopped`）。

| Method | Path |
|---|---|
| `GET`/`POST` | `/api/projects/:id/chat-sessions` |
| `PATCH`/`DELETE` | `/api/chat-sessions/:id`（改名、收藏、刪除） |
| `GET` | `/api/chat-sessions/:id/messages` |
| `POST` | `/api/chat-sessions/:id/export`（Markdown／JSON／PDF） |
| `POST` | `/api/chat-sessions/:id/messages/:msgId/regenerate` |

### 10.2 Analysis Jobs

```http
POST /api/ai/analyze
```

```jsonc
{
  "projectId": "uuid",
  "analysisType": "contradiction",   // summary | multi_doc | cross_case | contradiction | gap | custom
  "scope": { "type": "selected_cases", "caseIds": ["uuid","uuid"] },
  "params": { "focus": ["dates","amounts"], "customPrompt": null },
  "consent": { "providerDisclosed": true, "provider": "anthropic" }
}
```

→ `202 Accepted` `{ "jobId": "uuid" }`

| Method | Path | 說明 |
|---|---|---|
| `GET` | `/api/jobs/:id` | 狀態與進度 |
| `POST` | `/api/jobs/:id/cancel` | 取消 |
| `POST` | `/api/jobs/:id/retry` | 重試（上限 3） |
| `GET` | `/api/projects/:id/analysis-results?type=` | 歷史結果 |
| `GET` | `/api/analysis-results/:id` | 單筆（含 findings） |
| `PATCH` | `/api/findings/:id` | 人工審核：`{ verificationStatus, note }` |

**跨專案分析**：`scope.projectIds.length > 1` 時，伺服器逐一驗證每個 project 的成員權限與解鎖狀態；任一不符即回 `423`／`404` 並列出缺少授權的專案 id。請求必須帶 `params.crossProjectConsent: true`，且 UI 需顯示明確勾選。

### 10.3 結構化輸出 Schema

```jsonc
{
  "supported_facts":   [{ "statement": "…", "citations": ["c1","c2"] }],
  "party_assertions":  [{ "party": "E-003 中的甲方", "assertion": "…", "citations": ["c3"] }],
  "ai_inferences":     [{ "inference": "…", "basis": ["c1","c4"], "confidence": "low|medium|high" }],
  "to_verify":         [{ "item": "…", "why": "…", "suggested_source": "…" }],
  "alternative_explanations": ["…"],
  "citations": [{ "id":"c1","evidenceId":"uuid","evidenceNumber":"E-001",
                  "pdfPage":12,"printedPage":"8","paragraph":3,"quote":"…","chunkId":"uuid" }],
  "insufficient_evidence": false,
  "disclaimer": "本分析由 AI 產生，不構成法律意見。"
}
```

伺服器端 **Citation Validator** 會刪除任何 `chunkId` 不在本次 context 的引用，並將引用它的陳述移入 `to_verify`。

---

## 11. Search

```http
GET /api/search?scope=workspace|project|case&projectIds=&q=&mode=hybrid|fulltext|semantic
    &types=evidence,entity,event,case,chunk&from=&to=&fileTypes=&limit=50&cursor=
```

```jsonc
{ "data": { "results": [
  { "type":"chunk","evidenceId":"uuid","evidenceNumber":"E-001","pdfPage":12,
    "snippet":"…<mark>匯款</mark>…","score":0.83 },
  { "type":"entity","id":"uuid","name":"甲公司","entityType":"company","score":0.71 }
]}}
```

檢索範圍由伺服器依 `project_members` ∩ 有效 unlock sessions 計算；**使用者傳入的 projectIds 僅作為篩選，不能擴大範圍**。

---

## 12. Investigation Board & Reports

| Method | Path |
|---|---|
| `GET`/`POST` | `/api/projects/:id/tasks` |
| `PATCH`/`DELETE` | `/api/tasks/:id`（含 `columnKey` + `position` 拖曳排序） |
| `GET`/`POST` | `/api/projects/:id/reports` |
| `GET`/`PATCH` | `/api/reports/:id` |
| `POST` | `/api/reports/:id/generate` — `{ reportType, scope }` → job |
| `GET`/`POST` | `/api/reports/:id/versions` |
| `POST` | `/api/reports/:id/export` — `{ format: "pdf|docx|md|html|csv|json" }` |

每份報告必含：標題、生成日期、分析範圍、摘要、內容、引用、來源清單、待確認事項、分析限制、人工審查狀態。

---

## 13. Tabs & Preferences

| Method | Path |
|---|---|
| `GET`/`PUT` | `/api/projects/:id/tabs` — 分頁狀態同步（debounced） |
| `GET`/`PUT` | `/api/preferences` |
| `GET`/`POST`/`DELETE` | `/api/saved-searches` |

---

## 14. Demo Mode

Mode A 不呼叫任何上述 API。`/demo/*` 由建置期產生的靜態 fixture（`src/modules/demo/fixtures/*.json`）驅動，所有 AI 區塊顯示 `Sample analysis — not generated live`。建置時以環境變數 `NEXT_PUBLIC_APP_MODE=demo` 切換，並在 CI 檢查 demo bundle 不含 `SUPABASE_SERVICE_ROLE_KEY`、`*_API_KEY` 等字串。

---

## 15. Rate Limits（預設）

| 端點群 | 限制 |
|---|---|
| `/api/auth/*` | 10 / 分 / IP |
| `/api/projects/:id/unlock` | 10 / 分 / IP；5 / 5 分 / (user, project) |
| `/api/evidence/upload-url` | 60 / 分 / user |
| `/api/ai/chat` | 20 / 分 / user（另受 plan 月配額限制） |
| `/api/ai/analyze` | 10 / 分 / user |
| `/api/search` | 120 / 分 / user |
| 其他 | 300 / 分 / user |
