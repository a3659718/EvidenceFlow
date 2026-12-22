# EvidenceFlow — Database Schema

PostgreSQL 15+（Supabase）／pgvector／Row Level Security
版本：0.2（M2a 已實作）／最後更新：2026-12-21

> **實作狀態**：本文件所述結構已實作於 `supabase/migrations/0001`–`0013`，並由 `tests/security/` 的 51 項測試驗證（含 RLS 政策本身）。
> **以 migration 檔為準**：本文件是設計說明，`supabase/migrations/` 才是可執行的真實定義。兩者如有出入，以 migration 為準並回頭更新本文件。
>
> 與 Phase 0 初稿的差異：
> - 擴充套件統一安裝於 `extensions` schema，所有引用皆加上 schema 前綴（`extensions.vector(1536)`、`operator(extensions.<=>)`、`extensions.gin_trgm_ops`）。否則以 `set search_path = ''` 強化過的函式會找不到運算子，且不同部署的安裝位置會造成行為不一致。
> - `document_pages` 的文字欄位名為 `content`（原稿為 `text`，避免與型別關鍵字同名）。
> - 新增 `project_numbering` 表與 `app.next_evidence_number()`，以資料列鎖定方式取號，避免併發上傳重號。
> - 專案層資料表的 RLS policy 以迴圈產生（見 `0012`），確保 29 張表的規則完全一致。
> - 檢索函式名為 `app.search_chunks_semantic()` 與 `app.search_chunks_fulltext()`。

---

## 1. 共同慣例

| 項目 | 規則 |
|---|---|
| Primary Key | `id uuid primary key default gen_random_uuid()` |
| 時間 | `created_at timestamptz not null default now()`、`updated_at timestamptz not null default now()`（trigger 自動更新） |
| 作者 | `created_by uuid references profiles(id)` |
| Soft delete | `deleted_at timestamptz`；所有查詢預設 `where deleted_at is null`；永久刪除另走 `hard_delete` 程序並二次確認 |
| 租戶欄位 | 每個業務表都帶 `workspace_id`，專案層以下再帶 `project_id`（**反正規化以供 RLS 直接判斷，避免遞迴 join**） |
| 命名 | snake_case、表名複數 |
| Enum | 使用 `text` + `check` 約束（便於擴充與自訂類型），不使用 PG enum type |

---

## 2. ER Diagram（核心）

```mermaid
erDiagram
    profiles ||--o{ workspace_members : "member of"
    workspaces ||--o{ workspace_members : has
    workspaces ||--o{ projects : contains
    projects ||--o{ project_members : has
    projects ||--|| project_passwords : "0..1 lock"
    projects ||--o{ project_unlock_sessions : grants
    projects ||--o{ cases : contains
    projects ||--o{ evidence : owns
    evidence ||--o{ evidence_case_links : links
    cases ||--o{ evidence_case_links : links
    evidence ||--o{ documents : "has file(s)"
    documents ||--o{ document_versions : versioned
    documents ||--o{ document_pages : paginated
    document_pages ||--o{ document_chunks : chunked
    document_chunks ||--|| document_embeddings : vectorized
    evidence ||--o{ annotations : annotated
    evidence ||--o{ citations : cited
    projects ||--o{ entities : contains
    entities ||--o{ entity_aliases : has
    entities ||--o{ entity_evidence_links : evidenced
    entities ||--o{ relationships : "source/target"
    relationships ||--o{ relationship_evidence_links : evidenced
    projects ||--o{ events : contains
    events ||--o{ event_evidence_links : evidenced
    projects ||--o{ claims : contains
    claims ||--o{ claim_evidence_links : supported
    projects ||--o{ analysis_jobs : queued
    analysis_jobs ||--o{ analysis_results : produces
    analysis_results ||--o{ analysis_findings : contains
    projects ||--o{ ai_chat_sessions : has
    ai_chat_sessions ||--o{ ai_chat_messages : contains
    projects ||--o{ investigation_tasks : tracks
    projects ||--o{ reports : produces
    reports ||--o{ report_versions : versioned
```

---

## 3. 表定義

### 3.1 身分與空間

```sql
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text,
  avatar_url text,
  locale text not null default 'zh-Hant' check (locale in ('zh-Hant','en')),
  theme text not null default 'system' check (theme in ('light','dark','system')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  owner_id uuid not null references profiles(id),
  plan text not null default 'free' check (plan in ('free','personal','professional','enterprise')),
  storage_used_bytes bigint not null default 0,
  ai_config jsonb not null default '{}'::jsonb,   -- provider/model preference (no secrets)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('owner','admin','member','viewer')),
  invited_by uuid references profiles(id),
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);
create index on workspace_members (user_id);
```

### 3.2 專案與鎖定

```sql
create table projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  description text,
  category text,
  icon text default 'folder',
  color text default 'indigo',
  owner_id uuid not null references profiles(id),
  status text not null default 'active' check (status in ('active','archived','closed')),
  tags text[] not null default '{}',
  is_locked boolean not null default false,      -- 是否啟用密碼保護
  idle_lock_minutes int not null default 15 check (idle_lock_minutes between 5 and 240),
  unlock_ttl_minutes int not null default 480 check (unlock_ttl_minutes between 5 and 1440),
  relock_on_exit boolean not null default false,
  ai_config jsonb not null default '{}'::jsonb,
  stats jsonb not null default '{}'::jsonb,      -- 快取統計，由 trigger/定時重算
  storage_used_bytes bigint not null default 0,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (workspace_id, name)
);
create index on projects (workspace_id) where deleted_at is null;

create table project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('owner','editor','contributor','viewer')),
  created_at timestamptz not null default now(),
  unique (project_id, user_id)
);
create index on project_members (user_id);

-- 密碼雜湊獨立成表：可撤銷 service-role 以外的一切讀取權
create table project_passwords (
  project_id uuid primary key references projects(id) on delete cascade,
  password_hash text not null,                  -- Argon2id
  hash_algo text not null default 'argon2id',
  kind text not null default 'password' check (kind in ('password','pin')),
  failed_attempts int not null default 0,
  locked_until timestamptz,
  rotated_at timestamptz,
  set_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
revoke all on project_passwords from anon, authenticated;  -- 僅 service role

create table project_unlock_sessions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  token_hash text not null,                     -- sha256(random 32 bytes)，cookie 存原始值
  ip_hash text,
  user_agent text,
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoke_reason text
);
create index on project_unlock_sessions (project_id, user_id) where revoked_at is null;
create index on project_unlock_sessions (expires_at);
```

### 3.3 案件

```sql
create table cases (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  name text not null,
  case_number text,
  case_type text not null default 'custom',     -- civil/criminal/.../custom（自由文字 + 建議清單）
  jurisdiction text,
  court_or_org text,
  description text,
  status text not null default 'open' check (status in ('open','in_progress','pending','closed','archived')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  start_date date,
  important_dates jsonb not null default '[]'::jsonb,  -- [{label, date, precision, evidence_id}]
  legal_issues text[],
  claims_summary text,
  notes text,
  tags text[] not null default '{}',
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on cases (project_id) where deleted_at is null;
```

### 3.4 證據與文件

```sql
create table evidence (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  evidence_number text not null,                -- 'E-001' / '聲證一' / 'Exhibit A'
  title text not null,
  original_filename text,
  file_type text,                               -- mime
  file_size bigint,
  sha256 text,                                  -- 伺服器端驗算
  storage_path text,                            -- private bucket key，永不回傳給前端
  source text,
  source_url text,
  received_date date,
  document_date date,
  document_date_precision text default 'day' check (document_date_precision in ('year','month','day','unknown')),
  category text,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','verified','disputed','superseded')),
  confidentiality text not null default 'internal'
    check (confidentiality in ('public','internal','confidential','restricted')),
  description text,
  notes text,
  tags text[] not null default '{}',
  is_favorite boolean not null default false,
  current_version int not null default 1,
  processing_status text not null default 'pending'
    check (processing_status in ('pending','uploading','uploaded','processing','ocr_processing',
                                 'ai_analysis','review_required','completed','failed')),
  processing_error text,
  page_count int,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (project_id, evidence_number)
);
create index on evidence (project_id, processing_status) where deleted_at is null;
create index on evidence (project_id, sha256);
create index on evidence using gin (tags);

create table evidence_case_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  case_id uuid not null references cases(id) on delete cascade,
  role_in_case text,                            -- 'supporting' / 'contradicting' / 'reference'
  case_evidence_number text,                    -- 同一證據在不同案件可有不同編號
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (evidence_id, case_id)
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  kind text not null default 'primary' check (kind in ('primary','attachment','derived')),
  mime_type text not null,
  page_count int,
  has_text_layer boolean,
  ocr_applied boolean not null default false,
  language text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table document_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  version int not null,
  storage_path text not null,
  sha256 text not null,
  file_size bigint not null,
  note text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (document_id, version)
);

create table document_pages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  pdf_page int not null,                        -- 實體頁次（1-based）
  printed_page text,                            -- 文件上印刷的頁碼，可為 null
  text content_text,                            -- 見下方 domain
  char_count int,
  ocr_confidence real,
  created_at timestamptz not null default now(),
  unique (document_id, pdf_page)
);

create table document_chunks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  page_id uuid references document_pages(id) on delete cascade,
  chunk_index int not null,
  pdf_page int,
  printed_page text,
  char_start int,
  char_end int,
  bbox jsonb,                                   -- {x,y,w,h} 供精準高亮
  content text not null,
  token_count int,
  content_tsv tsvector generated always as (to_tsvector('simple', content)) stored,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);
create index on document_chunks using gin (content_tsv);
create index on document_chunks (project_id, evidence_id);

create table document_embeddings (
  chunk_id uuid primary key references document_chunks(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  model text not null,
  dim int not null,
  embedding vector(1536) not null,
  created_at timestamptz not null default now()
);
create index on document_embeddings using hnsw (embedding vector_cosine_ops);
create index on document_embeddings (project_id);
```

> `content_text` 為 `create domain content_text as text;` — 僅用於標示「此欄位內容為不可信的文件文字」，供 code review 與 lint 規則辨識。

### 3.5 註解與引用

```sql
create table annotations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  document_id uuid references documents(id) on delete cascade,
  pdf_page int,
  kind text not null check (kind in ('highlight','note','region','redaction_marker')),
  color text default 'amber',
  rects jsonb,                                  -- 多矩形（跨行高亮）
  selected_text text,
  body text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- 引用是系統的通用貨幣：AI 回答、事件、實體、關係、主張都指向它
create table citations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  document_id uuid references documents(id),
  chunk_id uuid references document_chunks(id),
  annotation_id uuid references annotations(id),
  pdf_page int,
  printed_page text,
  paragraph int,
  time_start_ms int,                            -- 音訊引用
  time_end_ms int,
  quote text,                                   -- 原文摘錄（verbatim）
  label text,                                   -- '[E-001, PDF Page 12, Paragraph 3]'
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
create index on citations (project_id, evidence_id);
```

### 3.6 實體與關係

```sql
create table entities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  name text not null,
  entity_type text not null,                    -- person/company/organization/.../custom
  description text,
  identifiers jsonb not null default '{}'::jsonb, -- {tax_id, reg_no, national_id_masked, ...}
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','document_stated','verified','disputed','merged')),
  merged_into uuid references entities(id),
  notes text,
  tags text[] not null default '{}',
  created_by uuid references profiles(id),
  source text not null default 'manual' check (source in ('manual','ai_suggested','imported')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on entities (project_id, entity_type) where deleted_at is null;
create index on entities using gin (to_tsvector('simple', name));

create table entity_aliases (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  entity_id uuid not null references entities(id) on delete cascade,
  alias text not null,
  alias_type text default 'alias',              -- alias/abbrev/former_name/romanization
  created_at timestamptz not null default now(),
  unique (entity_id, alias)
);

create table entity_evidence_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  entity_id uuid not null references entities(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  citation_id uuid references citations(id),
  mention_context text,
  created_at timestamptz not null default now()
);

create table relationships (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  source_entity_id uuid not null references entities(id) on delete cascade,
  target_entity_id uuid not null references entities(id) on delete cascade,
  relationship_type text not null,              -- director_of/shareholder_of/.../custom
  direction text not null default 'directed' check (direction in ('directed','undirected')),
  start_date date,
  start_date_precision text default 'day' check (start_date_precision in ('year','month','day','unknown')),
  end_date date,
  end_date_precision text default 'day' check (end_date_precision in ('year','month','day','unknown')),
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','document_stated','verified','disputed')),
  confidence real check (confidence between 0 and 1),  -- 僅 AI 建議時填
  source text not null default 'manual' check (source in ('manual','ai_suggested','imported')),
  notes text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (source_entity_id <> target_entity_id)
);
create index on relationships (project_id, source_entity_id);
create index on relationships (project_id, target_entity_id);

create table relationship_evidence_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  relationship_id uuid not null references relationships(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  citation_id uuid references citations(id),
  created_at timestamptz not null default now()
);
```

### 3.7 事件與主張

```sql
create table events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  title text not null,
  description text,
  start_date date,
  start_precision text not null default 'day'
    check (start_precision in ('year','month','day','hour','unknown')),
  end_date date,
  end_precision text default 'day',
  event_type text not null default 'custom',
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','document_stated','verified','disputed')),
  source text not null default 'manual' check (source in ('manual','ai_suggested','imported')),
  notes text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on events (project_id, start_date) where deleted_at is null;

create table event_entity_links (
  event_id uuid not null references events(id) on delete cascade,
  entity_id uuid not null references entities(id) on delete cascade,
  workspace_id uuid not null,
  project_id uuid not null,
  role text,
  primary key (event_id, entity_id)
);

create table event_case_links (
  event_id uuid not null references events(id) on delete cascade,
  case_id uuid not null references cases(id) on delete cascade,
  workspace_id uuid not null,
  project_id uuid not null,
  primary key (event_id, case_id)
);

create table event_evidence_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  event_id uuid not null references events(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  citation_id uuid references citations(id),
  created_at timestamptz not null default now()
);

create table claims (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  case_id uuid references cases(id) on delete set null,
  statement text not null,
  claim_type text not null default 'fact'
    check (claim_type in ('fact','legal_issue','investigation_question','hypothesis','claim')),
  status text not null default 'pending_review'
    check (status in ('supported','partially_supported','contradicted','insufficient_evidence','pending_review')),
  status_reason text,                           -- 人工變更狀態時必填
  status_set_by uuid references profiles(id),
  status_set_at timestamptz,
  notes text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table claim_evidence_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  claim_id uuid not null references claims(id) on delete cascade,
  evidence_id uuid references evidence(id) on delete cascade,
  citation_id uuid references citations(id),
  stance text not null check (stance in ('supporting','contradicting','neutral','missing','unverified')),
  note text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
```

### 3.8 AI 與分析

```sql
create table analysis_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  job_type text not null,                       -- ingest/summary/multi_doc/cross_case/contradiction/gap/custom
  scope jsonb not null,                         -- {evidence_ids?, case_ids?, project_ids?}
  params jsonb not null default '{}'::jsonb,
  status text not null default 'queued'
    check (status in ('queued','running','succeeded','failed','cancelled')),
  progress int not null default 0 check (progress between 0 and 100),
  attempts int not null default 0,
  locked_by text,
  locked_at timestamptz,
  error text,
  requested_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index on analysis_jobs (status, created_at);
create index on analysis_jobs (project_id, created_at desc);

create table analysis_results (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null references projects(id) on delete cascade,
  job_id uuid references analysis_jobs(id) on delete set null,
  analysis_type text not null,
  scope jsonb not null,
  scope_hash text,                              -- 快取鍵
  provider text not null,
  model text not null,
  output jsonb not null,                        -- 結構化（五層結構 + citations）
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on analysis_results (project_id, analysis_type, scope_hash);

create table analysis_findings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null references projects(id) on delete cascade,
  result_id uuid not null references analysis_results(id) on delete cascade,
  finding_code text not null,                   -- 'F-001'
  finding_type text not null,                   -- date_mismatch/amount_mismatch/role_mismatch/...
  description text not null,
  source_a jsonb not null,                      -- {evidence_id, citation_id, quote, page}
  source_b jsonb,
  explanation text,
  alternative_explanations text[],
  severity text default 'info' check (severity in ('info','attention','high')),
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','confirmed','dismissed','needs_info')),
  suggested_followup text,
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table ai_chat_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null references projects(id) on delete cascade,
  title text not null default 'New chat',
  scope jsonb not null default '{}'::jsonb,
  provider text,
  model text,
  is_favorite boolean not null default false,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table ai_chat_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  session_id uuid not null references ai_chat_sessions(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null,
  structured jsonb,                             -- 五層結構
  citations jsonb not null default '[]'::jsonb, -- 已通過 Citation Validator
  tokens_in int, tokens_out int,
  provider text, model text,
  stopped boolean not null default false,
  created_at timestamptz not null default now()
);
create index on ai_chat_messages (session_id, created_at);
```

### 3.9 調查、報告、平台

```sql
create table investigation_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null references projects(id) on delete cascade,
  case_id uuid references cases(id) on delete set null,
  title text not null,
  description text,
  column_key text not null default 'new_lead',  -- new_lead/to_investigate/in_progress/waiting/verification/completed/archived
  position double precision not null default 1000,
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  due_date date,
  source text,
  checklist jsonb not null default '[]'::jsonb,
  related_evidence_ids uuid[] not null default '{}',
  related_entity_ids uuid[] not null default '{}',
  assignee_id uuid references profiles(id),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table reports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null references projects(id) on delete cascade,
  title text not null,
  report_type text not null,
  scope jsonb not null,
  status text not null default 'draft' check (status in ('draft','in_review','final')),
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table report_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  report_id uuid not null references reports(id) on delete cascade,
  version int not null,
  content_md text not null,
  content_json jsonb,
  citations jsonb not null default '[]'::jsonb,
  generated_by text not null default 'ai' check (generated_by in ('ai','human','mixed')),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (report_id, version)
);

create table saved_searches (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null, project_id uuid,
  user_id uuid not null references profiles(id) on delete cascade,
  name text not null, query jsonb not null,
  created_at timestamptz not null default now()
);

create table user_preferences (
  user_id uuid primary key references profiles(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table workspace_tabs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid references projects(id) on delete cascade,
  tabs jsonb not null default '[]'::jsonb,
  active_tab_id text,
  updated_at timestamptz not null default now(),
  unique (user_id, project_id)
);

create table audit_logs (
  id bigserial primary key,
  workspace_id uuid, project_id uuid,
  actor_id uuid references profiles(id),
  action text not null,                         -- 'project.unlock.failed', 'evidence.download', ...
  target_type text, target_id uuid,
  ip_hash text, user_agent text,
  meta jsonb not null default '{}'::jsonb,       -- 禁止放入文件內容或密碼
  created_at timestamptz not null default now()
);
create index on audit_logs (workspace_id, created_at desc);
create index on audit_logs (project_id, action, created_at desc);

create table usage_records (
  id bigserial primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid, user_id uuid references profiles(id),
  kind text not null,                            -- ai_chat/ai_analysis/embedding/ocr/storage
  provider text, model text,
  tokens_in int, tokens_out int,
  units numeric,                                 -- pages / bytes / seconds
  cost_estimate_usd numeric(12,6),
  occurred_at timestamptz not null default now()
);
create index on usage_records (workspace_id, occurred_at desc);
```

---

## 4. Row Level Security

### 4.1 Helper functions（`security definer`，`search_path = ''`）

```sql
create or replace function app.is_ws_member(ws uuid, min_role text default 'viewer')
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = auth.uid()
      and case min_role
            when 'owner'  then m.role = 'owner'
            when 'admin'  then m.role in ('owner','admin')
            when 'member' then m.role in ('owner','admin','member')
            else true
          end
  );
$$;

create or replace function app.can_read_project(p uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.project_members pm
    where pm.project_id = p and pm.user_id = auth.uid()
  );
$$;

-- 解鎖狀態也進 RLS：鎖定專案即使 API 出錯也讀不到內容
create or replace function app.is_project_unlocked(p uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when (select not is_locked from public.projects where id = p) then true
    else exists (
      select 1 from public.project_unlock_sessions s
      where s.project_id = p and s.user_id = auth.uid()
        and s.revoked_at is null and s.expires_at > now()
    )
  end;
$$;

create or replace function app.can_access_project(p uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_read_project(p) and app.is_project_unlocked(p);
$$;
```

### 4.2 Policy 樣板

```sql
-- 所有業務表一律：
alter table <t> enable row level security;
alter table <t> force row level security;

create policy "read own project data" on <t>
  for select to authenticated
  using (app.can_access_project(project_id) and deleted_at is null);

create policy "write own project data" on <t>
  for insert to authenticated
  with check (app.can_access_project(project_id));

create policy "update own project data" on <t>
  for update to authenticated
  using (app.can_access_project(project_id))
  with check (app.can_access_project(project_id));
```

`project_passwords`：**無任何 policy**（僅 service role 可存取）。
`audit_logs`：`select` 限 workspace admin 以上；`insert` 僅 service role。
`document_embeddings`：僅 service role 可寫；`select` 走 `can_access_project`。

### 4.3 向量檢索（權限內嵌於查詢）

```sql
create or replace function app.search_chunks(
  p_project_ids uuid[], p_query vector(1536), p_limit int default 40
) returns table (chunk_id uuid, evidence_id uuid, pdf_page int, content text, score real)
language sql stable security invoker as $$
  select c.id, c.evidence_id, c.pdf_page, c.content,
         1 - (e.embedding <=> p_query) as score
  from public.document_embeddings e
  join public.document_chunks c on c.id = e.chunk_id
  where e.project_id = any(p_project_ids)
    and app.can_access_project(e.project_id)      -- 雙重保險
  order by e.embedding <=> p_query
  limit p_limit;
$$;
```

> `security invoker` 讓 RLS 對呼叫者生效；`can_access_project` 再擋一次，確保即使傳入他人 project_id 也取不到資料。

---

## 5. Storage 配置

| Bucket | Public | 路徑 | 說明 |
|---|---|---|---|
| `evidence` | **private** | `{workspace_id}/{project_id}/{evidence_id}/v{n}/{filename}` | 原始證據，僅經伺服器簽發 60 秒 signed URL |
| `derived` | **private** | `{workspace_id}/{project_id}/{evidence_id}/thumbs/...` | 縮圖、預覽 |
| `exports` | **private** | `{workspace_id}/exports/{id}` | 報告與清冊匯出，24 小時後清除 |
| `demo` | public | `demo/...` | Mode A 的虛構樣本，僅此一個公開 bucket |

Storage policies 一律要求 `app.can_access_project()`；並以自動化測試驗證匿名存取回傳 403。

---

## 6. Migration 與 Seed

```text
supabase/migrations/
  0001_extensions.sql            ✅ vector + pg_trgm（安裝於 extensions schema）、app schema、content_text domain
  0002_profiles_workspaces.sql   ✅ 含新帳號自動建立 profile 與 Personal Workspace 的 trigger
  0003_projects_lock.sql         ✅ 專案、成員、密碼雜湊表、解鎖工作階段
  0004_cases_evidence.sql        ✅ 案件、證據、證據↔案件關聯、證據編號取號函式
  0005_documents_chunks.sql      ✅ 文件、版本、頁面、chunks、embeddings
  0006_annotations_citations.sql ✅ 註解與引用
  0007_entities_relationships.sql✅ 實體、別名、關係
  0008_events_claims.sql         ✅ 事件、主張（證據矩陣）
  0009_ai_analysis.sql           ✅ 分析工作、結果、發現、AI 對話
  0010_investigation_reports.sql ✅ 調查看板、報告與版本
  0011_platform_audit_usage.sql  ✅ 偏好、分頁狀態、稽核紀錄、用量
  0012_rls_policies.sql          ✅ helper functions 與全部 RLS policies
  0013_functions_search.sql      ✅ 向量索引與兩個檢索函式
  0014_storage_buckets.sql       ⬜ M6（需要 Supabase 專案才有意義）
supabase/seed.sql                ✅ 僅開發用虛構資料
```

Seed 資料一律虛構（人名採「王大明／甲公司」形式），**不得包含任何真實個資**，且 `seed.sql` 只在本地與 demo 環境執行。

Seed 不會自行建立帳號：它會附著在「第一個已存在的帳號」上，沒有帳號時只印出提示並結束。這讓同一份檔案在本地與雲端專案都能使用，也避免偽造 `auth.users` 資料列。重複執行不會產生第二份資料。

---

## 6.1 Migration 0014 — `insert ... returning` 修正

`projects_select_member` 原本只經由 `app.can_read_project(id)` 判斷。該函式是 `STABLE`，讀取的是語句開始時的快照，**看不到同一語句正在插入的資料列**；而 PostgreSQL 在 INSERT 帶 `RETURNING` 時會對新資料列套用 SELECT policy，於是建立專案一律失敗（`new row violates row-level security policy`）。

`0014` 增加一個不需要重新讀表的條件：**你可以讀取自己擁有、且你仍是其工作區成員的專案**。這正是 INSERT policy 已經要求的條件，因此沒有放寬任何權限；專案**內容**仍然經由未更動的 `app.can_access_project()`，被移出工作區的人依舊讀不到案件與證據。

此問題不限於本機驅動：PostgREST（Supabase）對每個 insert 都會加上 `RETURNING`，雲端同樣會踩到。回歸測試見 `tests/security/project-create.test.ts`。

> M2a 的隔離測試沒有抓到這個問題，因為 fixtures 一律以 service role 建立資料（service role 繞過 RLS）。教訓：**fixtures 不該走和受測程式不同的路徑**。

---

## 6.2 Migration 0015 — 讓專案鎖真的是一把鎖

`0003` 建好了鎖的資料表，`0012` 的 `app.is_project_unlocked()` 則是第一版判斷。它少了兩件事，而且兩件都屬於「看起來有在鎖、其實沒有」的那一類：

1. **沒有任何東西需要被出示。** 資料庫裡有一筆解鎖 session 本身就夠了，瀏覽器的 Cookie 是裝飾品——清掉它，專案照樣開著。
2. **`projects.idle_lock_minutes` 從未被讀取。** 「閒置 15 分鐘自動鎖定」是一個欄位，不是一個行為。

`0015` 把兩者補上：

```sql
and s.last_active_at > now() - make_interval(mins => p.idle_lock_minutes)
and s.token_hash = any (app.presented_unlock_tokens())
```

`app.presented_unlock_tokens()` 讀取交易層級的 `app.unlock_tokens`（由 `withUser()` 以 Cookie 原始值設定），以內建 `sha256()` 雜湊後回傳。雜湊放在資料庫端是刻意的：儲存的 `token_hash` 因此是驗證值而非憑證，資料庫外洩也無法拿來解鎖。代價是原始 token 出現在查詢參數中，所以不得開啟記錄參數的資料庫日誌。

同時新增：

| 物件 | 用途 |
|---|---|
| `app.revoke_unlock_sessions(project_id, reason, user_id?)` | 「立即鎖定」與「變更密碼」共用的撤銷動作；未授權給 `authenticated` |
| `projects_lock_requires_password`（constraint trigger） | 不允許「`is_locked = true` 但沒有 `project_passwords` 資料列」的專案存在——那會是一個任何人都打不開的專案 |

> 這個 trigger 一加上就立刻擋下了既有測試 fixture 中「直接把專案標記為鎖定」的寫法，也就是它存在的理由。

---

## 6.3 Migration 0016 — 軟刪除為什麼原本做不到

`projects_select_member` 的結尾是 `deleted_at is null`。PostgreSQL 會把 SELECT policy 套用在 UPDATE 的**新資料列**上，因此 `update projects set deleted_at = now()` 產生的正是這條 policy 會隱藏的資料列，**不帶 `RETURNING` 也一樣被拒絕**。產品唯一提供的刪除方式，在資料庫層根本執行不了。

這和 `0014` 是同一個教訓換了一個指令，而一般化的說法值得寫下來：

> **policy 中對可變欄位的條件，限制的不只是「可以讀到什麼」，也限制了「UPDATE 可以產生什麼」。**
> 任何被 policy 檢查的欄位，都可能是應用程式改不動的欄位。

`0016` 的修法同時是產品本來就需要的：刪除保留資料 30 天以便救回（SECURITY.md T20），而一個沒有人看得到的保留期不是救援路徑。

| 變更 | 效果 |
|---|---|
| `app.can_read_project()` 加上 `deleted_at is null` | 已刪除專案的案件、證據、文件對**所有人**（含擁有者）消失。要讀就先回復，讓「已刪除」只有一種意思 |
| `projects_select_member` 加上 `or app.project_role(id) = 'owner'` | 擁有者仍看得到專案資料列本身，因此可以回復它——也因此那個執行刪除的 UPDATE 被允許產生它所產生的資料列 |

> 另一個順帶記下的行為：**UPDATE 的資料列若不符合 policy 的 USING 條件，不會報錯，而是靜靜地不更新。** 這就是 `softDeleteProject()` 在結果為空時回報 `NOT_FOUND` 而不是假設成功的原因。

---

## 6.4 Migration 0017 — 同一個錯誤的第三次

`0014` 在 INSERT + RETURNING 上發現它,`0016` 在 `projects` 的 UPDATE 上發現它,而這是它**被產生出來**的形式:`0012` 的政策迴圈為 29 張專案層資料表產生 SELECT policy,每一條都以 `deleted_at is null` 結尾。於是

```sql
update annotations set deleted_at = now() where id = $1
```

產生的正是該 policy 會隱藏的資料列,被拒絕 —— **所有 29 張表同時如此**。刪除一個高亮、一個案件、一筆證據,全都做不到。

> **policy 中對可變欄位的條件,限制的不只是能讀到什麼,也限制了 UPDATE 能產生什麼。**
>
> 這條規則現在在這份文件裡出現第三次,因為它被違反了三次。任何被 policy 檢查的欄位,都可能是應用程式改不動的欄位;而在一個迴圈裡產生政策,等於把這個錯誤一次複製 29 份。

修法與 `0016` 一致:軟刪除的資料列對**可寫入該專案的人**仍然可見,對其他人消失。可寫入的人正是可能刪掉它、也最可能需要救回它的人;而所有應用程式查詢本來就自己過濾 `deleted_at is null`,所以不會有任何已刪除內容因此跑出來。

---

## 7. RLS 的驗證方式

政策本身由 `tests/security/` 以 **PGlite**（在 Node 行程內執行的真實 PostgreSQL）驗證：套用真正的 migration，再以 `authenticated` 角色直接查資料庫，完全繞過應用程式。這代表測試檢驗的是政策，而不是 API 的檢查邏輯。

```powershell
npm run test:security
```

涵蓋範圍：

| 檔案 | 驗證內容 |
|---|---|
| `migrations.test.ts` | 所有資料表存在；**每一張表都已 enable + force RLS**；`anon` 無任何授權；密碼表對 `authenticated` 零授權且無任何 policy |
| `tenant-isolation.test.ts` | User A 無法讀、改、刪 User B 的 workspace／project／case／evidence／chunk／embedding；無法自行加入他人專案或工作空間；無法讀取密碼雜湊與他人解鎖工作階段 |
| `project-lock.test.ts` | 鎖定專案僅列出專案本身，所有內容表與檢索函式回傳空集合；寫入被拒；過期／已撤銷／閒置逾時的解鎖工作階段無效；**未出示 token、出示錯誤 token、出示儲存的 hash 一律無效**；A 的解鎖不會讓 B 也看得到；無法把專案標記為鎖定但不設密碼 |
| `password-hashing.test.ts` | 專案密碼為 Argon2id 且參數符合 OWASP；每次雜湊有不同 salt；損毀的雜湊讀作密碼錯誤；解鎖 token 的熵與雜湊儲存 |
| `soft-delete.test.ts` | 擁有者可以軟刪除自己的專案（`0016` 的回歸測試）；非擁有者的 UPDATE 靜靜地不生效；刪除後專案資料列僅擁有者可見、內容對所有人消失、回復後內容回來；**專案層資料表的軟刪除可執行,且刪除的資料列只有可寫入者看得到**（`0017` 的回歸測試） |
| `annotations.test.ts`（整合） | 註解後原始檔的位元組與雜湊不變；引用的 quote 取自儲存的高亮而非呼叫端；鎖定專案隱藏高亮並拒絕新增 |
| `workspace-tabs.test.ts` | 分頁資料列只有本人可讀；不能代寫他人的資料列；不能指向非成員的工作區；`anon` 無任何權限 |
| `search-leakage.test.ts` | 全文與語意檢索都只回傳可存取專案的 chunk；傳入他人 project_id 只會縮小範圍，不會擴大 |
| `seed.test.ts` | 範例資料為虛構、可重複執行、同一證據跨案件不複製、年度精確度不被補齊 |

**未涵蓋**：Supabase Auth 本身、Storage policies 與 signed URL。這些需要真實專案，屬於 M2b 與 M6。
