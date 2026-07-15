begin;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

alter table public.conversations
  add column if not exists created_by uuid references public.profiles(id) on delete set null;

alter table public.conversations
  alter column created_by set default auth.uid();

update public.conversations as conversation
set created_by = (
  select participant.user_id
  from public.conversation_participants as participant
  where participant.conversation_id = conversation.id
  order by participant.joined_at asc nulls last, participant.id
  limit 1
)
where conversation.created_by is null;

create index if not exists conversations_created_by_idx
  on public.conversations(created_by);

create or replace function private.is_conversation_participant(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.conversation_participants as participant
      where participant.conversation_id = target_conversation_id
        and participant.user_id = (select auth.uid())
    );
$$;

create or replace function private.is_conversation_creator(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.conversations as conversation
      where conversation.id = target_conversation_id
        and conversation.created_by = (select auth.uid())
    );
$$;

create or replace function private.can_access_conversation(target_conversation_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.is_conversation_creator(target_conversation_id)
    or private.is_conversation_participant(target_conversation_id);
$$;

revoke all on function private.is_conversation_participant(uuid) from public, anon;
revoke all on function private.is_conversation_creator(uuid) from public, anon;
revoke all on function private.can_access_conversation(uuid) from public, anon;
grant execute on function private.is_conversation_participant(uuid) to authenticated, service_role;
grant execute on function private.is_conversation_creator(uuid) to authenticated, service_role;
grant execute on function private.can_access_conversation(uuid) to authenticated, service_role;

create or replace function private.can_manage_lead_response_attachment(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.service_provider_leads as lead
      where lead.id::text = (storage.foldername(object_name))[1]
        and lead.service_provider_id = (select auth.uid())
    );
$$;

revoke all on function private.can_manage_lead_response_attachment(text) from public, anon;
grant execute on function private.can_manage_lead_response_attachment(text)
  to authenticated, service_role;

alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.messages enable row level security;
alter table public.message_attachments enable row level security;

-- Storage policies can only evaluate cross-table ownership checks when the API
-- role has SELECT permission. RLS on every table below remains authoritative.
grant select
  on table public.agent_managed_accounts,
    public.brokerage_documents,
    public.brokerage_document_shares,
    public.loan_applications,
    public.rental_applications,
    public.service_provider_job_attachments,
    public.service_provider_jobs,
    public.service_provider_leads
  to authenticated;

do $$
declare
  policy_record record;
begin
  for policy_record in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'conversations',
        'conversation_participants',
        'messages',
        'message_attachments'
      )
  loop
    execute format(
      'drop policy if exists %I on public.%I',
      policy_record.policyname,
      policy_record.tablename
    );
  end loop;
end;
$$;

create policy conversations_select_member
  on public.conversations for select to authenticated
  using (
    created_by = (select auth.uid())
    or (select private.is_conversation_participant(id))
  );

create policy conversations_insert_creator
  on public.conversations for insert to authenticated
  with check (created_by = (select auth.uid()));

create policy conversations_update_member
  on public.conversations for update to authenticated
  using (
    created_by = (select auth.uid())
    or (select private.is_conversation_participant(id))
  )
  with check (
    created_by = (select auth.uid())
    or (select private.is_conversation_participant(id))
  );

create policy conversations_delete_member
  on public.conversations for delete to authenticated
  using (
    created_by = (select auth.uid())
    or (select private.is_conversation_participant(id))
  );

create or replace function private.protect_conversation_creator()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user = 'authenticated'
    and new.created_by is distinct from old.created_by
  then
    raise exception 'Conversation creator can only be changed by a privileged server operation'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.protect_conversation_creator() from public, anon, authenticated;

drop trigger if exists protect_conversation_creator on public.conversations;
create trigger protect_conversation_creator
  before update of created_by on public.conversations
  for each row execute function private.protect_conversation_creator();

create policy participants_select_member
  on public.conversation_participants for select to authenticated
  using ((select private.can_access_conversation(conversation_id)));

create policy participants_insert_creator
  on public.conversation_participants for insert to authenticated
  with check ((select private.is_conversation_creator(conversation_id)));

create policy participants_update_self
  on public.conversation_participants for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (select private.is_conversation_participant(conversation_id))
  );

create policy participants_delete_self_or_creator
  on public.conversation_participants for delete to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_conversation_creator(conversation_id))
  );

create policy messages_select_member
  on public.messages for select to authenticated
  using ((select private.is_conversation_participant(conversation_id)));

create policy messages_insert_member
  on public.messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and (select private.is_conversation_participant(conversation_id))
  );

create policy messages_update_sender
  on public.messages for update to authenticated
  using (
    sender_id = (select auth.uid())
    and (select private.is_conversation_participant(conversation_id))
  )
  with check (
    sender_id = (select auth.uid())
    and (select private.is_conversation_participant(conversation_id))
  );

create policy messages_delete_sender
  on public.messages for delete to authenticated
  using (
    sender_id = (select auth.uid())
    and (select private.is_conversation_participant(conversation_id))
  );

create policy message_attachments_select_member
  on public.message_attachments for select to authenticated
  using (
    exists (
      select 1
      from public.messages as message
      where message.id = message_attachments.message_id
        and (select private.is_conversation_participant(message.conversation_id))
    )
  );

create policy message_attachments_insert_sender
  on public.message_attachments for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and exists (
      select 1
      from public.messages as message
      where message.id = message_attachments.message_id
        and message.sender_id = (select auth.uid())
        and (select private.is_conversation_participant(message.conversation_id))
    )
  );

create policy message_attachments_delete_owner
  on public.message_attachments for delete to authenticated
  using (
    uploaded_by = (select auth.uid())
    and exists (
      select 1
      from public.messages as message
      where message.id = message_attachments.message_id
        and (select private.is_conversation_participant(message.conversation_id))
    )
  );

drop policy if exists "Users can insert own profile or agents can create managed profiles"
  on public.profiles;
drop policy if exists "Users can update own profile"
  on public.profiles;
drop policy if exists "Users can update own tutorial status"
  on public.profiles;

create policy profiles_insert_self_service
  on public.profiles for insert to authenticated
  with check (
    (
      id = (select auth.uid())
      and user_type in (
        'brokerage',
        'agent',
        'buyer',
        'seller',
        'renter',
        'property_owner',
        'service_provider',
        'mortgage_lender'
      )
    )
    or (
      user_type = 'managed_user'
      and managed_by_agent_id = (select auth.uid())
      and exists (
        select 1
        from public.profiles as creator
        where creator.id = (select auth.uid())
          and creator.user_type = 'agent'
      )
    )
  );

create policy profiles_update_self
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create or replace function private.protect_profile_authority_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user = 'authenticated'
    and (
      new.user_type is distinct from old.user_type
      or new.assigned_agent_id is distinct from old.assigned_agent_id
      or new.managed_by_agent_id is distinct from old.managed_by_agent_id
      or new.is_suspended is distinct from old.is_suspended
      or new.suspended_at is distinct from old.suspended_at
      or new.suspension_reason is distinct from old.suspension_reason
    )
  then
    raise exception 'Profile authority fields can only be changed by a privileged server operation'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.protect_profile_authority_columns() from public, anon, authenticated;

drop trigger if exists protect_profile_authority_columns on public.profiles;
create trigger protect_profile_authority_columns
  before update on public.profiles
  for each row execute function private.protect_profile_authority_columns();

alter table public.admin_roles
  add column if not exists can_create_users boolean not null default false;

update public.admin_roles
set can_create_users = (role_name = 'superadmin');

update storage.buckets
set public = false
where id = 'agent-documents';

drop policy if exists "Public read access for agent documents"
  on storage.objects;

drop policy if exists "Service providers can upload lead response attachments"
  on storage.objects;
drop policy if exists "Service providers can delete their lead response attachments"
  on storage.objects;

create policy "Service providers can upload lead response attachments"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'lead-response-attachments'
    and (select private.can_manage_lead_response_attachment(name))
  );

create policy "Service providers can delete their lead response attachments"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'lead-response-attachments'
    and (select private.can_manage_lead_response_attachment(name))
  );

comment on column public.conversations.created_by is
  'Server-verified creator used to authorize participant provisioning before the first membership exists.';
comment on column public.admin_roles.can_create_users is
  'Dedicated permission for creating platform users; viewing users is not sufficient.';

commit;
