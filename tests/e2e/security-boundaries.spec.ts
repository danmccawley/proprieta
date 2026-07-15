import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';

const url = process.env.TEST_SUPABASE_URL || '';
const key = process.env.TEST_SUPABASE_ANON_KEY || '';
const adminEmail = process.env.TEST_ADMIN_EMAIL || '';
const adminPassword = process.env.TEST_ADMIN_PASSWORD || '';
const configured = Boolean(url && key && adminEmail && adminPassword);

type TestUser = {
  id: string;
  email: string;
  password: string;
  client: SupabaseClient;
};

test.describe.serial('identity, messaging, and storage boundaries', () => {
  test.skip(!configured, 'Set the disposable TEST_* Supabase environment variables');

  let admin: SupabaseClient;
  const users: TestUser[] = [];
  let uploadedPath = '';

  async function createUser(role: 'admin' | 'buyer', label: string): Promise<TestUser> {
    const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const email = `security+${label}-${run}@example.test`;
    const password = `PropriOS-${run}-A9!`;
    const { data, error } = await admin.functions.invoke('admin-users', {
      body: { action: 'create', role, email, password, fullName: `Security ${label}` },
    });

    expect(error).toBeNull();
    expect(data?.success).toBe(true);

    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: loginError } = await client.auth.signInWithPassword({ email, password });
    expect(loginError).toBeNull();

    const user = { id: data.userId as string, email, password, client };
    users.push(user);
    return user;
  }

  test.beforeAll(async () => {
    admin = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await admin.auth.signInWithPassword({
      email: adminEmail,
      password: adminPassword,
    });
    expect(error, 'The security test administrator must be a superadmin').toBeNull();
  });

  test.afterAll(async () => {
    const alice = users.find((user) => user.email.includes('alice'));
    if (alice && uploadedPath) {
      await alice.client.storage.from('agent-documents').remove([uploadedPath]);
    }

    for (const user of [...users].reverse()) {
      await admin.functions.invoke('admin-users', {
        body: { action: 'delete', userId: user.id },
      });
      await user.client.auth.signOut();
    }
    await admin.auth.signOut();
  });

  test('viewer administrators cannot create users', async () => {
    const viewer = await createUser('admin', 'viewer');
    const { error } = await viewer.client.functions.invoke('admin-users', {
      body: {
        action: 'create',
        role: 'buyer',
        email: `security+denied-${Date.now()}@example.test`,
        password: 'PropriOS-Denied-2026!',
        fullName: 'Denied User',
      },
    });

    expect(error).not.toBeNull();
  });

  test('profile authority fields cannot be changed by the user', async () => {
    const alice = await createUser('buyer', 'alice');

    const { error: roleError } = await alice.client
      .from('profiles')
      .update({ user_type: 'admin' })
      .eq('id', alice.id);
    expect(roleError).not.toBeNull();

    const { data: profile } = await alice.client
      .from('profiles')
      .select('user_type')
      .eq('id', alice.id)
      .single();
    expect(profile?.user_type).toBe('buyer');

    const { error: nameError } = await alice.client
      .from('profiles')
      .update({ full_name: 'Alice Updated' })
      .eq('id', alice.id);
    expect(nameError).toBeNull();
  });

  test('conversation rows and messages are isolated to participants', async () => {
    const alice = users.find((user) => user.email.includes('alice'))!;
    const bob = await createUser('buyer', 'bob');
    const eve = await createUser('buyer', 'eve');

    const { data: conversation, error: conversationError } = await alice.client
      .from('conversations')
      .insert({ subject: 'Private transaction' })
      .select('id,created_by')
      .single();
    expect(conversationError).toBeNull();
    expect(conversation?.created_by).toBe(alice.id);

    const { error: participantsError } = await alice.client
      .from('conversation_participants')
      .insert([
        { conversation_id: conversation!.id, user_id: alice.id },
        { conversation_id: conversation!.id, user_id: bob.id },
      ]);
    expect(participantsError).toBeNull();

    const { data: message, error: messageError } = await alice.client
      .from('messages')
      .insert({
        conversation_id: conversation!.id,
        sender_id: alice.id,
        content: 'Participants only',
      })
      .select('id')
      .single();
    expect(messageError).toBeNull();

    const { data: bobRows, error: bobError } = await bob.client
      .from('messages')
      .select('id')
      .eq('id', message!.id);
    expect(bobError).toBeNull();
    expect(bobRows).toHaveLength(1);

    const { data: eveConversations, error: eveConversationError } = await eve.client
      .from('conversations')
      .select('id')
      .eq('id', conversation!.id);
    expect(eveConversationError).toBeNull();
    expect(eveConversations).toEqual([]);

    const { data: eveMessages, error: eveMessageError } = await eve.client
      .from('messages')
      .select('id')
      .eq('id', message!.id);
    expect(eveMessageError).toBeNull();
    expect(eveMessages).toEqual([]);

    const { error: joinError } = await eve.client
      .from('conversation_participants')
      .insert({ conversation_id: conversation!.id, user_id: eve.id });
    expect(joinError).not.toBeNull();

    const { error: creatorError } = await bob.client
      .from('conversations')
      .update({ created_by: bob.id })
      .eq('id', conversation!.id);
    expect(creatorError).not.toBeNull();
  });

  test('agent documents are private and available through signed URLs', async () => {
    const alice = users.find((user) => user.email.includes('alice'))!;
    uploadedPath = `${alice.id}/security-${Date.now()}.txt`;

    const { error: uploadError } = await alice.client.storage
      .from('agent-documents')
      .upload(uploadedPath, new Blob(['private test'], { type: 'text/plain' }));
    expect(uploadError).toBeNull();

    const publicUrl = alice.client.storage
      .from('agent-documents')
      .getPublicUrl(uploadedPath).data.publicUrl;
    const publicResponse = await fetch(publicUrl);
    expect(publicResponse.ok).toBe(false);

    const { data: signed, error: signedError } = await alice.client.storage
      .from('agent-documents')
      .createSignedUrl(uploadedPath, 60);
    expect(signedError).toBeNull();
    const signedResponse = await fetch(signed!.signedUrl);
    expect(signedResponse.ok).toBe(true);
  });
});
