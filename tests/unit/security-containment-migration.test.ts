import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL(
    '../../supabase/migrations/20260715140254_contain_identity_messaging_storage.sql',
    import.meta.url,
  ),
  'utf8',
).toLowerCase();

describe('identity, messaging, and storage containment migration', () => {
  it('enables RLS for every messaging table and scopes policies to authenticated users', () => {
    for (const table of [
      'conversations',
      'conversation_participants',
      'messages',
      'message_attachments',
    ]) {
      expect(migration).toContain(`alter table public.${table} enable row level security`);
    }

    expect(migration).toContain('on public.conversations for select to authenticated');
    expect(migration).toContain('on public.conversation_participants for insert to authenticated');
    expect(migration).toContain('on public.messages for insert to authenticated');
  });

  it('prevents users from promoting themselves or replacing conversation ownership', () => {
    expect(migration).toContain('create trigger protect_profile_authority_columns');
    expect(migration).toContain('create trigger protect_conversation_creator');
    expect(migration).toContain("user_type in (\n        'brokerage'");
    expect(migration).not.toContain("user_type in (\n        'admin'");
  });

  it('separates user creation from user visibility and keeps documents private', () => {
    expect(migration).toContain('add column if not exists can_create_users boolean');
    expect(migration).toContain("set can_create_users = (role_name = 'superadmin')");
    expect(migration).toContain("where id = 'agent-documents'");
    expect(migration).toContain('set public = false');
    expect(migration).toContain('drop policy if exists "public read access for agent documents"');
    expect(migration).toContain('public.loan_applications');
    expect(migration).toContain('public.service_provider_jobs');
    expect(migration).toContain('to authenticated;');
  });
});
