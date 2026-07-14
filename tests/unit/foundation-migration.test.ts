import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../supabase/migrations/20260714005529_create_workspace_identity_foundation.sql', import.meta.url),
  'utf8',
).toLowerCase();

describe('workspace identity migration', () => {
  it('enables RLS and uses explicit API grants', () => {
    for (const table of ['workspaces', 'workspace_memberships', 'platform_role_capabilities', 'user_lifecycle_audit']) {
      expect(migration).toContain(`alter table public.${table} enable row level security`);
    }
    expect(migration).toContain('grant select, update, delete on public.workspaces to authenticated');
    expect(migration).toContain('revoke all on public.workspaces');
  });

  it('keeps authorization helpers private and locked down', () => {
    expect(migration).toContain('create schema if not exists private');
    expect(migration).toContain("security definer\nset search_path = ''");
    expect(migration).toContain('revoke all on function private.is_platform_admin() from public, anon');
  });

  it('removes known demonstration identities from a clean rebuild', () => {
    expect(migration).toContain('delete from auth.users where email in');
    expect(migration).toContain("website_url like 'https://example.com/%'");
  });
});
