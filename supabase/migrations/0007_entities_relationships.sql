-- 0007_entities_relationships.sql
-- People, companies and the relationships between them.
--
-- Two rules the schema enforces rather than leaves to the UI:
--   * entities are never merged automatically — a merge records who did it
--     (merged_into + an audit entry), and can be undone (docs/PRD.md §15);
--   * every relationship carries a verification_status so the graph can draw
--     "confirmed", "stated in a document" and "unverified" differently, and a
--     confidence score only when a model proposed it (docs/PRD.md §16).

create table entities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  name text not null,
  entity_type text not null default 'custom',
  description text,
  -- Tax id, registration number, and similar official identifiers. These, not
  -- the name, are what makes two mentions the same entity.
  identifiers jsonb not null default '{}'::jsonb,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'document_stated', 'verified', 'disputed', 'merged')),
  merged_into uuid references entities(id) on delete set null,
  notes text,
  tags text[] not null default '{}',
  source text not null default 'manual'
    check (source in ('manual', 'ai_suggested', 'imported')),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (merged_into is null or merged_into <> id)
);

create index entities_project_type_idx on entities (project_id, entity_type) where deleted_at is null;
create index entities_name_trgm_idx on entities using gin (name extensions.gin_trgm_ops);

create trigger entities_touch
  before update on entities
  for each row execute function app.touch_updated_at();

create table entity_aliases (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  entity_id uuid not null references entities(id) on delete cascade,
  alias text not null,
  alias_type text not null default 'alias'
    check (alias_type in ('alias', 'abbrev', 'former_name', 'romanization', 'misspelling')),
  created_at timestamptz not null default now(),
  unique (entity_id, alias)
);

create table entity_evidence_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  entity_id uuid not null references entities(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  citation_id uuid references citations(id) on delete set null,
  mention_context content_text,
  created_at timestamptz not null default now(),
  unique (entity_id, evidence_id, citation_id)
);

create table relationships (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  source_entity_id uuid not null references entities(id) on delete cascade,
  target_entity_id uuid not null references entities(id) on delete cascade,
  relationship_type text not null,
  direction text not null default 'directed' check (direction in ('directed', 'undirected')),
  start_date date,
  start_date_precision text not null default 'day'
    check (start_date_precision in ('year', 'month', 'day', 'unknown')),
  end_date date,
  end_date_precision text not null default 'day'
    check (end_date_precision in ('year', 'month', 'day', 'unknown')),
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'document_stated', 'verified', 'disputed')),
  confidence real check (confidence is null or confidence between 0 and 1),
  source text not null default 'manual'
    check (source in ('manual', 'ai_suggested', 'imported')),
  notes text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (source_entity_id <> target_entity_id),
  -- Only model-proposed relationships carry a confidence score; a confirmed one
  -- is confirmed, not 0.87 confirmed.
  check (source = 'ai_suggested' or confidence is null)
);

create index relationships_source_idx on relationships (project_id, source_entity_id) where deleted_at is null;
create index relationships_target_idx on relationships (project_id, target_entity_id) where deleted_at is null;

create trigger relationships_touch
  before update on relationships
  for each row execute function app.touch_updated_at();

create table relationship_evidence_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  relationship_id uuid not null references relationships(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  citation_id uuid references citations(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (relationship_id, evidence_id, citation_id)
);
