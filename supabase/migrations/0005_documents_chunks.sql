-- 0005_documents_chunks.sql
-- Extracted document structure: versions, pages, chunks and embeddings.
--
-- Citations are generated from chunk metadata, never from model output
-- (docs/ARCHITECTURE.md §5, docs/SECURITY.md T6).

create table documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  kind text not null default 'primary'
    check (kind in ('primary', 'attachment', 'derived')),
  mime_type text not null,
  page_count int check (page_count is null or page_count >= 0),
  has_text_layer boolean,
  ocr_applied boolean not null default false,
  language text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index documents_evidence_idx on documents (evidence_id) where deleted_at is null;

create trigger documents_touch
  before update on documents
  for each row execute function app.touch_updated_at();

create table document_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  version int not null check (version >= 1),
  storage_path text not null,
  sha256 text not null,
  file_size bigint not null check (file_size >= 0),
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
  -- Physical page in the file, 1-based.
  pdf_page int not null check (pdf_page >= 1),
  -- The page number printed on the document, when there is one. Kept separate
  -- so a citation can show both (docs/PRD.md §4.3).
  printed_page text,
  content content_text,
  char_count int check (char_count is null or char_count >= 0),
  ocr_confidence real check (ocr_confidence is null or ocr_confidence between 0 and 1),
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
  chunk_index int not null check (chunk_index >= 0),
  pdf_page int,
  printed_page text,
  char_start int,
  char_end int,
  -- Bounding box for precise highlighting when the viewer jumps to a citation.
  bbox jsonb,
  content content_text not null,
  token_count int check (token_count is null or token_count >= 0),
  content_tsv tsvector generated always as (to_tsvector('simple', content)) stored,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);

create index document_chunks_tsv_idx on document_chunks using gin (content_tsv);
create index document_chunks_project_evidence_idx on document_chunks (project_id, evidence_id);
create index document_chunks_trgm_idx on document_chunks using gin (content extensions.gin_trgm_ops);

-- Embeddings live in the same database as the rest of the data so that the same
-- RLS policies apply to semantic search. An external vector store would be a
-- second copy of the evidence outside the isolation boundary
-- (docs/SECURITY.md T7).
create table document_embeddings (
  chunk_id uuid primary key references document_chunks(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  model text not null,
  dim int not null check (dim > 0),
  embedding extensions.vector(1536) not null,
  created_at timestamptz not null default now()
);

create index document_embeddings_project_idx on document_embeddings (project_id);
