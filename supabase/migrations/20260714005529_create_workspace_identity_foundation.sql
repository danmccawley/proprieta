-- Canonical role, workspace, and lifecycle foundation.
-- Business data remains empty on a fresh sandbox; demo data is not seeded here.

alter table public.profiles drop constraint if exists profiles_user_type_check;
alter table public.profiles add constraint profiles_user_type_check check (
  user_type in ('admin','brokerage','agent','managed_user','buyer','seller','renter','property_owner','service_provider','mortgage_lender')
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  workspace_type text not null default 'personal' check (workspace_type in ('personal','team','brokerage','property_management')),
  created_by uuid references public.profiles(id) on delete set null,
  legacy_owner_id uuid unique references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workspace_memberships (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform_role text not null check (platform_role in ('admin','brokerage','agent','managed_user','buyer','seller','renter','property_owner','service_provider','mortgage_lender')),
  membership_role text not null default 'member' check (membership_role in ('owner','admin','member')),
  status text not null default 'active' check (status in ('invited','active','suspended')),
  invited_by uuid references public.profiles(id) on delete set null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create unique index workspace_memberships_one_default_per_user
  on public.workspace_memberships(user_id) where is_default and status = 'active';
create index workspace_memberships_workspace_idx on public.workspace_memberships(workspace_id, status);
create index workspace_memberships_user_idx on public.workspace_memberships(user_id, status);

create table public.platform_role_capabilities (
  platform_role text not null,
  capability text not null,
  primary key (platform_role, capability),
  constraint platform_role_capabilities_role_check check (platform_role in ('admin','brokerage','agent','managed_user','buyer','seller','renter','property_owner','service_provider','mortgage_lender'))
);

insert into public.platform_role_capabilities(platform_role, capability) values
  ('admin','platform.manage'), ('admin','workspace.manage'), ('admin','users.manage'), ('admin','analytics.view'),
  ('brokerage','workspace.manage'), ('brokerage','users.manage'), ('brokerage','relationships.manage'), ('brokerage','listings.manage'), ('brokerage','transactions.manage'), ('brokerage','documents.manage'), ('brokerage','calendar.manage'), ('brokerage','analytics.view'),
  ('agent','relationships.manage'), ('agent','listings.manage'), ('agent','transactions.manage'), ('agent','documents.manage'), ('agent','calendar.manage'), ('agent','analytics.view'),
  ('managed_user','listings.manage'), ('managed_user','documents.manage'),
  ('buyer','transactions.manage'), ('buyer','applications.manage'), ('buyer','documents.manage'), ('buyer','calendar.manage'),
  ('seller','listings.manage'), ('seller','transactions.manage'), ('seller','documents.manage'), ('seller','calendar.manage'), ('seller','analytics.view'),
  ('renter','applications.manage'), ('renter','documents.manage'), ('renter','calendar.manage'),
  ('property_owner','portfolio.manage'), ('property_owner','applications.manage'), ('property_owner','jobs.manage'), ('property_owner','documents.manage'), ('property_owner','calendar.manage'), ('property_owner','analytics.view'),
  ('service_provider','relationships.manage'), ('service_provider','jobs.manage'), ('service_provider','documents.manage'), ('service_provider','calendar.manage'), ('service_provider','analytics.view'),
  ('mortgage_lender','relationships.manage'), ('mortgage_lender','loans.manage'), ('mortgage_lender','documents.manage'), ('mortgage_lender','calendar.manage'), ('mortgage_lender','analytics.view');

create table public.user_lifecycle_audit (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete set null,
  actor_user_id uuid references public.profiles(id) on delete set null,
  target_user_id uuid references public.profiles(id) on delete set null,
  action text not null check (action in ('created','invited','suspended','reactivate','reactivated','deleted')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index user_lifecycle_audit_workspace_idx on public.user_lifecycle_audit(workspace_id, created_at desc);
create index user_lifecycle_audit_target_idx on public.user_lifecycle_audit(target_user_id, created_at desc);

create schema if not exists private;

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admin_users where id = (select auth.uid()));
$$;

create or replace function private.is_workspace_member(target_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_memberships
    where workspace_id = target_workspace_id
      and user_id = (select auth.uid())
      and status = 'active'
  );
$$;

create or replace function private.can_manage_workspace(target_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_platform_admin() or exists (
    select 1 from public.workspace_memberships
    where workspace_id = target_workspace_id
      and user_id = (select auth.uid())
      and status = 'active'
      and membership_role in ('owner','admin')
  );
$$;

revoke all on function private.is_platform_admin() from public, anon;
revoke all on function private.is_workspace_member(uuid) from public, anon;
revoke all on function private.can_manage_workspace(uuid) from public, anon;
grant execute on function private.is_platform_admin() to authenticated, service_role;
grant execute on function private.is_workspace_member(uuid) to authenticated, service_role;
grant execute on function private.can_manage_workspace(uuid) to authenticated, service_role;

alter table public.workspaces enable row level security;
alter table public.workspace_memberships enable row level security;
alter table public.platform_role_capabilities enable row level security;
alter table public.user_lifecycle_audit enable row level security;

create policy workspaces_select_member on public.workspaces for select to authenticated
  using (private.is_platform_admin() or private.is_workspace_member(id));
create policy workspaces_update_manager on public.workspaces for update to authenticated
  using (private.can_manage_workspace(id)) with check (private.can_manage_workspace(id));
create policy workspaces_delete_owner on public.workspaces for delete to authenticated
  using (private.can_manage_workspace(id));

create policy memberships_select_scoped on public.workspace_memberships for select to authenticated
  using (user_id = (select auth.uid()) or private.can_manage_workspace(workspace_id));
create policy memberships_insert_manager on public.workspace_memberships for insert to authenticated
  with check (private.can_manage_workspace(workspace_id));
create policy memberships_update_manager on public.workspace_memberships for update to authenticated
  using (private.can_manage_workspace(workspace_id)) with check (private.can_manage_workspace(workspace_id));
create policy memberships_delete_manager on public.workspace_memberships for delete to authenticated
  using (private.can_manage_workspace(workspace_id));

create policy capabilities_read_authenticated on public.platform_role_capabilities for select to authenticated
  using (true);
create policy lifecycle_audit_read_manager on public.user_lifecycle_audit for select to authenticated
  using (private.is_platform_admin() or (workspace_id is not null and private.can_manage_workspace(workspace_id)));

revoke all on public.workspaces, public.workspace_memberships, public.platform_role_capabilities, public.user_lifecycle_audit from anon;
grant select, update, delete on public.workspaces to authenticated;
grant select, insert, update, delete on public.workspace_memberships to authenticated;
grant select on public.platform_role_capabilities, public.user_lifecycle_audit to authenticated;
grant all on public.workspaces, public.workspace_memberships, public.platform_role_capabilities, public.user_lifecycle_audit to service_role;

-- Give each existing profile an isolated default workspace. A later brokerage migration
-- can explicitly consolidate members after the ownership relationships are reviewed.
insert into public.workspaces(name, workspace_type, created_by, legacy_owner_id)
select
  coalesce(nullif(trim(full_name), ''), 'Personal') || ' workspace',
  case when user_type = 'brokerage' then 'brokerage' else 'personal' end,
  id,
  id
from public.profiles
on conflict (legacy_owner_id) do nothing;

insert into public.workspace_memberships(
  workspace_id, user_id, platform_role, membership_role, status, is_default
)
select w.id, p.id, p.user_type, 'owner', 'active', true
from public.profiles p
join public.workspaces w on w.legacy_owner_id = p.id
on conflict (workspace_id, user_id) do nothing;

-- A sandbox user must begin with no business records. Journey rows are created
-- only when the user explicitly starts the corresponding workflow.
drop trigger if exists initialize_buyer_journey_trigger on public.profiles;
drop trigger if exists create_initial_renter_journey_trigger on public.profiles;

-- Remove data that earlier migrations inserted only for demonstrations. This keeps a
-- newly rebuilt sandbox empty while leaving schema/reference capability rows intact.
delete from auth.users where email in (
  'sarah.johnson@firsthomemortgage.com',
  'michael.chen@primerate.com',
  'jennifer.williams@trustedlending.com'
);

delete from public.mortgage_lenders where name in (
  'First National Mortgage',
  'Premier Home Loans',
  'Veterans Lending Group',
  'Affordable Home Finance',
  'Express Mortgage Solutions'
) and website_url like 'https://example.com/%';

comment on table public.workspaces is 'Tenant boundary for all business data and user collaboration.';
comment on table public.workspace_memberships is 'Server-owned role and membership assignments; do not derive authorization from user_metadata.';
comment on table public.user_lifecycle_audit is 'Immutable audit trail for account creation, suspension, reactivation, and deletion.';

create or replace function public.lookup_user_by_email_for_lifecycle(lookup_email text)
returns table(user_id uuid, user_type text)
language sql
stable
security definer
set search_path = ''
as $$
  select users.id, profiles.user_type
  from auth.users
  join public.profiles on profiles.id = users.id
  where lower(users.email) = lower(trim(lookup_email))
  limit 1;
$$;

revoke all on function public.lookup_user_by_email_for_lifecycle(text) from public, anon, authenticated;
grant execute on function public.lookup_user_by_email_for_lifecycle(text) to service_role;
