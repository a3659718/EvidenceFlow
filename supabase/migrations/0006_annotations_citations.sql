-- 0006_annotations_citations.sql
-- Annotations never modify the original file; they are stored separately so the
-- uploaded bytes keep their hash (docs/PRD.md §9).
--
-- A citation is the unit every other fact points at: events, entities,
-- relationships, claims and AI answers all reference one.

create table annotations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  document_id uuid references documents(id) on delete cascade,
  pdf_page int check (pdf_page is null or pdf_page >= 1),
  kind text not null check (kind in ('highlight', 'note', 'region', 'redaction_marker')),
  color text not null default 'amber',
  -- Multiple rectangles, because a highlight can span lines.
  rects jsonb,
  selected_text content_text,
  body text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index annotations_evidence_idx on annotations (evidence_id) where deleted_at is null;

create trigger annotations_touch
  before update on annotations
  for each row execute function app.touch_updated_at();

create table citations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  document_id uuid references documents(id) on delete set null,
  chunk_id uuid references document_chunks(id) on delete set null,
  annotation_id uuid references annotations(id) on delete set null,
  pdf_page int check (pdf_page is null or pdf_page >= 1),
  printed_page text,
  paragraph int,
  -- Audio citations carry a time range instead of a page.
  time_start_ms int check (time_start_ms is null or time_start_ms >= 0),
  time_end_ms int check (time_end_ms is null or time_end_ms >= 0),
  -- Verbatim excerpt, copied from the chunk rather than from model output.
  quote content_text,
  -- Rendered label, e.g. '[E-001, PDF Page 12, Paragraph 3]'.
  label text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  check (time_end_ms is null or time_start_ms is null or time_end_ms >= time_start_ms)
);

create index citations_project_evidence_idx on citations (project_id, evidence_id);
