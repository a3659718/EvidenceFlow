-- 0013_functions_search.sql
-- Search entry points and the vector index.
--
-- Both functions are `security invoker`, so the caller's RLS policies apply to
-- every row they touch. The project_ids argument can only narrow the result,
-- never widen it: a caller passing someone else's project id gets nothing
-- (docs/SECURITY.md T7).

-- HNSW is the right index for cosine search, but it is not present in every
-- PostgreSQL build we run against (the in-process engine used by the RLS test
-- suite ships pgvector without it). Fall back to a plain scan there rather than
-- failing the migration.
do $$
begin
  if exists (select 1 from pg_am where amname = 'hnsw') then
    execute 'create index document_embeddings_hnsw_idx
               on document_embeddings using hnsw (embedding extensions.vector_cosine_ops)';
  elsif exists (select 1 from pg_am where amname = 'ivfflat') then
    execute 'create index document_embeddings_ivfflat_idx
               on document_embeddings using ivfflat (embedding extensions.vector_cosine_ops)
               with (lists = 100)';
  end if;
end
$$;

create or replace function app.search_chunks_semantic(
  p_project_ids uuid[],
  p_embedding extensions.vector(1536),
  p_limit int default 40
)
returns table (
  chunk_id uuid,
  evidence_id uuid,
  document_id uuid,
  pdf_page int,
  printed_page text,
  content text,
  score real
)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.id,
         c.evidence_id,
         c.document_id,
         c.pdf_page,
         c.printed_page,
         c.content::text,
         (1 - (e.embedding operator(extensions.<=>) p_embedding))::real as score
    from public.document_embeddings e
    join public.document_chunks c on c.id = e.chunk_id
   where e.project_id = any (p_project_ids)
     -- Belt and braces: RLS already filters these rows.
     and app.can_access_project(e.project_id)
   order by e.embedding operator(extensions.<=>) p_embedding
   limit least(greatest(p_limit, 1), 200);
$$;

create or replace function app.search_chunks_fulltext(
  p_project_ids uuid[],
  p_query text,
  p_limit int default 40
)
returns table (
  chunk_id uuid,
  evidence_id uuid,
  document_id uuid,
  pdf_page int,
  printed_page text,
  content text,
  score real
)
language sql
stable
security invoker
set search_path = ''
as $$
  -- websearch_to_tsquery parses the user's string safely; the query text is
  -- never concatenated into SQL (docs/SECURITY.md T12).
  select c.id,
         c.evidence_id,
         c.document_id,
         c.pdf_page,
         c.printed_page,
         c.content::text,
         ts_rank(c.content_tsv, websearch_to_tsquery('simple', p_query))::real as score
    from public.document_chunks c
   where c.project_id = any (p_project_ids)
     and app.can_access_project(c.project_id)
     and c.content_tsv @@ websearch_to_tsquery('simple', p_query)
   order by score desc
   limit least(greatest(p_limit, 1), 200);
$$;

grant execute on function app.search_chunks_semantic(uuid[], extensions.vector, int) to authenticated;
grant execute on function app.search_chunks_fulltext(uuid[], text, int) to authenticated;
