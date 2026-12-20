-- seed.sql — development data only.
--
-- Everything here is invented. No real person, company, case number or document
-- appears in this file, and none ever should: this file is committed to the
-- repository (docs/SECURITY.md T15).
--
-- The seed attaches to the first existing account rather than fabricating one,
-- so it works the same against a local stack and a fresh cloud project: sign up
-- once, then run it. It is idempotent — running it twice changes nothing.

do $$
declare
  v_user uuid;
  v_workspace uuid;
  v_project uuid;
  v_case_loan uuid;
  v_case_labour uuid;
  v_evidence_contract uuid;
  v_evidence_transfer uuid;
  v_evidence_registry uuid;
  v_person uuid;
  v_person_two uuid;
  v_company uuid;
begin
  select id into v_user from auth.users order by created_at limit 1;

  if v_user is null then
    raise notice 'seed.sql: no account found. Sign up first, then run this file again.';
    return;
  end if;

  select id into v_workspace
    from public.workspaces
   where owner_id = v_user and deleted_at is null
   order by created_at
   limit 1;

  if v_workspace is null then
    raise notice 'seed.sql: account % has no workspace; skipping.', v_user;
    return;
  end if;

  if exists (
    select 1 from public.projects
     where workspace_id = v_workspace and name = '東海貿易借款糾紛（範例）'
  ) then
    raise notice 'seed.sql: sample data already present; nothing to do.';
    return;
  end if;

  -- -------------------------------------------------------------------------
  -- Project
  -- -------------------------------------------------------------------------
  insert into public.projects (workspace_id, name, description, category, icon, color,
                               owner_id, created_by, tags)
  values (v_workspace,
          '東海貿易借款糾紛（範例）',
          '示範用的虛構案件：借款金額與匯款紀錄不一致，另有關係企業的任職爭議。',
          'civil', 'scale', 'indigo', v_user, v_user,
          array['範例', '借貸'])
  returning id into v_project;

  insert into public.project_members (project_id, workspace_id, user_id, role)
  values (v_project, v_workspace, v_user, 'owner');

  insert into public.project_numbering (project_id, template, pad_width, next_value)
  values (v_project, 'E-{n}', 3, 4);

  -- -------------------------------------------------------------------------
  -- Cases
  -- -------------------------------------------------------------------------
  insert into public.cases (workspace_id, project_id, name, case_number, case_type,
                            jurisdiction, court_or_org, description, status, priority,
                            start_date, legal_issues, created_by)
  values (v_workspace, v_project, '借款返還請求', '範例字第 001 號', 'civil',
          '範例轄區', '範例地方法院',
          '原告主張借款 500,000 元未獲清償；被告主張僅收到 450,000 元且已部分清償。',
          'in_progress', 'high', date '2023-05-12',
          array['消費借貸是否成立', '實際交付金額', '清償抗辯'], v_user)
  returning id into v_case_loan;

  insert into public.cases (workspace_id, project_id, name, case_number, case_type,
                            jurisdiction, description, status, priority, start_date,
                            legal_issues, created_by)
  values (v_workspace, v_project, '關係企業任職爭議', '範例字第 002 號', 'labor',
          '範例轄區',
          '同一人於兩家關係企業的任職期間與職務記載不一致。',
          'open', 'normal', date '2023-08-01',
          array['僱傭關係存否', '職務內容'], v_user)
  returning id into v_case_labour;

  -- -------------------------------------------------------------------------
  -- Evidence
  --
  -- No files are attached: storage_path stays null and the processing status is
  -- 'pending', because nothing has been uploaded. The seed must not pretend a
  -- document exists.
  -- -------------------------------------------------------------------------
  insert into public.evidence (workspace_id, project_id, evidence_number, title,
                               original_filename, file_type, category, source,
                               document_date, document_date_precision,
                               verification_status, confidentiality, description,
                               tags, created_by)
  values (v_workspace, v_project, 'E-001', '借款契約書（範例）',
          'loan-agreement.pdf', 'application/pdf', '契約', '當事人提供',
          date '2023-05-12', 'day', 'unverified', 'confidential',
          '記載借款金額 500,000 元，立約日 2023-05-12。',
          array['契約', '金額'], v_user)
  returning id into v_evidence_contract;

  insert into public.evidence (workspace_id, project_id, evidence_number, title,
                               original_filename, file_type, category, source,
                               document_date, document_date_precision,
                               verification_status, confidentiality, description,
                               tags, created_by)
  values (v_workspace, v_project, 'E-002', '匯款紀錄（範例）',
          'transfer-record.pdf', 'application/pdf', '金流', '銀行',
          date '2023-05-15', 'day', 'unverified', 'confidential',
          '記載匯出金額 450,000 元。與 E-001 的金額有 50,000 元差異，原因待查。',
          array['金流', '金額'], v_user)
  returning id into v_evidence_transfer;

  insert into public.evidence (workspace_id, project_id, evidence_number, title,
                               original_filename, file_type, category, source,
                               document_date, document_date_precision,
                               verification_status, confidentiality, description,
                               tags, created_by)
  values (v_workspace, v_project, 'E-003', '公司登記資料（範例）',
          'company-registry.pdf', 'application/pdf', '登記資料', '公開資料',
          date '2023-01-01', 'year', 'unverified', 'internal',
          '僅能確認設立年度為 2023 年，月份與日期不明。',
          array['公司'], v_user)
  returning id into v_evidence_registry;

  insert into public.evidence_case_links (workspace_id, project_id, evidence_id, case_id, role_in_case, created_by)
  values (v_workspace, v_project, v_evidence_contract, v_case_loan, 'supporting', v_user),
         (v_workspace, v_project, v_evidence_transfer, v_case_loan, 'contradicting', v_user),
         (v_workspace, v_project, v_evidence_registry, v_case_labour, 'reference', v_user),
         -- The same document, linked to a second case without being copied.
         (v_workspace, v_project, v_evidence_registry, v_case_loan, 'reference', v_user);

  -- -------------------------------------------------------------------------
  -- Entities and relationships
  -- -------------------------------------------------------------------------
  insert into public.entities (workspace_id, project_id, name, entity_type, description,
                               identifiers, verification_status, source, created_by)
  values (v_workspace, v_project, '王大明', 'person', '範例人物：借款契約的出借人。',
          '{}'::jsonb, 'document_stated', 'manual', v_user)
  returning id into v_person;

  insert into public.entities (workspace_id, project_id, name, entity_type, description,
                               verification_status, source, created_by)
  values (v_workspace, v_project, '李小華', 'person', '範例人物：借款契約的借款人。',
          'document_stated', 'manual', v_user)
  returning id into v_person_two;

  insert into public.entities (workspace_id, project_id, name, entity_type, description,
                               identifiers, verification_status, source, created_by)
  values (v_workspace, v_project, '甲貿易股份有限公司', 'company', '範例公司。',
          '{"registration_no": "00000000"}'::jsonb, 'document_stated', 'manual', v_user)
  returning id into v_company;

  insert into public.entity_aliases (workspace_id, project_id, entity_id, alias, alias_type)
  values (v_workspace, v_project, v_company, '甲貿易', 'abbrev');

  insert into public.entity_evidence_links (workspace_id, project_id, entity_id, evidence_id)
  values (v_workspace, v_project, v_person, v_evidence_contract),
         (v_workspace, v_project, v_person_two, v_evidence_contract),
         (v_workspace, v_project, v_company, v_evidence_registry);

  -- One confirmed relationship and one the UI must draw as unverified.
  insert into public.relationships (workspace_id, project_id, source_entity_id, target_entity_id,
                                    relationship_type, start_date, start_date_precision,
                                    verification_status, source, notes, created_by)
  values (v_workspace, v_project, v_person, v_company, 'director_of',
          date '2023-01-01', 'year', 'document_stated', 'manual',
          '登記資料記載，起始日期僅能確認至年度。', v_user);

  insert into public.relationships (workspace_id, project_id, source_entity_id, target_entity_id,
                                    relationship_type, verification_status, source, confidence,
                                    notes, created_by)
  values (v_workspace, v_project, v_person_two, v_company, 'employee_of',
          'unverified', 'ai_suggested', 0.42,
          '由文件文字推測，尚未取得任職證明。', v_user);

  -- -------------------------------------------------------------------------
  -- Timeline
  --
  -- The company registration is known only to the year. It is stored as
  -- 1 January with precision 'year' and must be rendered as a span across the
  -- year, never as a point on 1 January (docs/PRD.md §14).
  -- -------------------------------------------------------------------------
  insert into public.events (workspace_id, project_id, title, description, start_date,
                             start_precision, event_type, verification_status, source, created_by)
  values (v_workspace, v_project, '甲貿易設立', '登記資料僅記載年度。',
          date '2023-01-01', 'year', 'company_registration', 'document_stated', 'manual', v_user),
         (v_workspace, v_project, '簽訂借款契約', '契約記載金額 500,000 元。',
          date '2023-05-12', 'day', 'contract', 'document_stated', 'manual', v_user),
         (v_workspace, v_project, '匯款 450,000 元', '匯款紀錄所載金額與契約不符。',
          date '2023-05-15', 'day', 'financial_transaction', 'document_stated', 'manual', v_user),
         (v_workspace, v_project, '寄發存證信函', '尚未取得回執。',
          date '2023-08-01', 'day', 'communication', 'unverified', 'manual', v_user);

  -- -------------------------------------------------------------------------
  -- Claims (evidence matrix)
  -- -------------------------------------------------------------------------
  insert into public.claims (workspace_id, project_id, case_id, statement, claim_type,
                             status, created_by)
  values (v_workspace, v_project, v_case_loan, '雙方就 500,000 元有借貸合意', 'fact',
          'pending_review', v_user),
         (v_workspace, v_project, v_case_loan, '實際交付金額為 500,000 元', 'fact',
          'pending_review', v_user),
         (v_workspace, v_project, v_case_loan, '約定利息為年息 5%', 'fact',
          'pending_review', v_user);

  insert into public.claim_evidence_links (workspace_id, project_id, claim_id, evidence_id, stance, note, created_by)
  select v_workspace, v_project, c.id, v_evidence_contract, 'supporting',
         '契約記載金額。', v_user
    from public.claims c
   where c.project_id = v_project and c.statement = '實際交付金額為 500,000 元';

  insert into public.claim_evidence_links (workspace_id, project_id, claim_id, evidence_id, stance, note, created_by)
  select v_workspace, v_project, c.id, v_evidence_transfer, 'contradicting',
         '匯款紀錄金額較低，差額原因待查。', v_user
    from public.claims c
   where c.project_id = v_project and c.statement = '實際交付金額為 500,000 元';

  insert into public.claim_evidence_links (workspace_id, project_id, claim_id, stance, note, created_by)
  select v_workspace, v_project, c.id, 'missing',
         '尚無任何文件記載利息約定。', v_user
    from public.claims c
   where c.project_id = v_project and c.statement = '約定利息為年息 5%';

  -- -------------------------------------------------------------------------
  -- Investigation board
  -- -------------------------------------------------------------------------
  insert into public.investigation_tasks (workspace_id, project_id, case_id, title, description,
                                          column_key, position, priority, created_by)
  values (v_workspace, v_project, v_case_loan, '取得銀行手續費明細',
          '確認 50,000 元差額是否為預扣利息或手續費。', 'to_investigate', 1000, 'high', v_user),
         (v_workspace, v_project, v_case_loan, '確認存證信函回執',
          '寄件紀錄尚未取得。', 'waiting', 2000, 'normal', v_user),
         (v_workspace, v_project, v_case_labour, '查證任職期間',
          '需要勞保投保紀錄或薪資轉帳紀錄。', 'new_lead', 3000, 'normal', v_user);

  raise notice 'seed.sql: sample project created for account %.', v_user;
end
$$;
