import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';

const url = process.env.TEST_SUPABASE_URL || '';
const key = process.env.TEST_SUPABASE_ANON_KEY || '';
const adminEmail = process.env.TEST_ADMIN_EMAIL || '';
const adminPassword = process.env.TEST_ADMIN_PASSWORD || '';
const configured = Boolean(url && key && adminEmail && adminPassword);

const roles = [
  'admin', 'brokerage', 'agent', 'managed_user', 'buyer', 'seller', 'renter',
  'property_owner', 'service_provider', 'mortgage_lender',
] as const;

type CreatedUser = { id: string; email: string; password: string; role: typeof roles[number] };

test.describe.serial('stakeholder user lifecycle', () => {
  test.skip(!configured, 'Set TEST_SUPABASE_URL, TEST_SUPABASE_ANON_KEY, TEST_ADMIN_EMAIL, and TEST_ADMIN_PASSWORD');

  let admin: SupabaseClient;
  const created: CreatedUser[] = [];

  test.beforeAll(async () => {
    admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await admin.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
    expect(error, 'The test administrator must be able to sign in').toBeNull();
  });

  test.afterAll(async () => {
    for (const user of created) {
      await admin.functions.invoke('admin-users', { body: { action: 'delete', userId: user.id } });
    }
    await admin.auth.signOut();
  });

  for (const role of roles) {
    test(`create, log in, verify empty state, and log out: ${role}`, async () => {
      const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const email = `acceptance+${role}-${run}@example.test`;
      const password = `PropriOS-${run}-A9!`;
      const { data, error } = await admin.functions.invoke('admin-users', {
        body: { action: 'create', role, email, password, fullName: `Acceptance ${role}` },
      });

      expect(error).toBeNull();
      expect(data?.success).toBe(true);
      created.push({ id: data.userId, email, password, role });

      const stakeholder = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
      const { error: loginError } = await stakeholder.auth.signInWithPassword({ email, password });
      expect(loginError).toBeNull();

      const { data: profile, error: profileError } = await stakeholder
        .from('profiles').select('id,user_type').eq('id', data.userId).single();
      expect(profileError).toBeNull();
      expect(profile?.user_type).toBe(role);

      const { data: memberships, error: membershipError } = await stakeholder
        .from('workspace_memberships').select('platform_role,status,is_default').eq('user_id', data.userId);
      expect(membershipError).toBeNull();
      expect(memberships).toEqual([{ platform_role: role, status: 'active', is_default: true }]);

      for (const table of ['properties', 'conversations', 'documents']) {
        const { count, error: emptyError } = await stakeholder.from(table).select('id', { count: 'exact', head: true });
        expect(emptyError, `${table} should be readable under RLS`).toBeNull();
        expect(count, `${table} should be empty for a new stakeholder`).toBe(0);
      }

      const { error: logoutError } = await stakeholder.auth.signOut();
      expect(logoutError).toBeNull();
    });
  }

  test('suspend, reactivate, delete, and reject subsequent login for every created user', async () => {
    for (const user of [...created]) {
      const { data: suspended, error: suspendError } = await admin.functions.invoke('admin-users', {
        body: { action: 'suspend', userId: user.id, reason: 'Automated lifecycle acceptance test' },
      });
      expect(suspendError).toBeNull();
      expect(suspended?.success).toBe(true);

      const blocked = createClient(url, key, { auth: { persistSession: false } });
      const { error: suspendedLoginError } = await blocked.auth.signInWithPassword({
        email: user.email,
        password: user.password,
      });
      expect(suspendedLoginError).not.toBeNull();

      const { data: reactivated, error: reactivateError } = await admin.functions.invoke('admin-users', {
        body: { action: 'reactivate', userId: user.id },
      });
      expect(reactivateError).toBeNull();
      expect(reactivated?.success).toBe(true);

      const restored = createClient(url, key, { auth: { persistSession: false } });
      const { error: restoredLoginError } = await restored.auth.signInWithPassword({
        email: user.email,
        password: user.password,
      });
      expect(restoredLoginError).toBeNull();
      await restored.auth.signOut();

      const { data, error } = await admin.functions.invoke('admin-users', {
        body: { action: 'delete', userId: user.id },
      });
      expect(error).toBeNull();
      expect(data?.success).toBe(true);

      const deleted = createClient(url, key, { auth: { persistSession: false } });
      const { error: loginError } = await deleted.auth.signInWithPassword({ email: user.email, password: user.password });
      expect(loginError).not.toBeNull();
      created.splice(created.findIndex((candidate) => candidate.id === user.id), 1);
    }
  });
});
