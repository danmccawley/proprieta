/*
  Explicit grants required by the Foundation V2 lifecycle flow. Current
  Supabase projects do not automatically grant Data API access to SQL-created
  tables. RLS remains enabled and authoritative for authenticated requests.
*/

grant select, insert, update, delete
  on table public.profiles,
    public.admin_users,
    public.admin_roles,
    public.agent_managed_accounts
  to service_role;

grant select
  on table public.profiles,
    public.properties,
    public.conversations,
    public.documents,
    public.brokerages,
    public.brokerage_agents,
    public.document_signatures,
    public.document_shares
  to authenticated;

grant update
  on table public.profiles
  to authenticated;

revoke all
  on table public.admin_users,
    public.admin_roles,
    public.agent_managed_accounts
  from anon;
