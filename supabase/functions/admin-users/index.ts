import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.110.2';

const ROLES = new Set([
  'admin', 'brokerage', 'agent', 'managed_user', 'buyer', 'seller', 'renter',
  'property_owner', 'service_provider', 'mortgage_lender',
]);

type AdminPermissions = {
  role_name: string;
  can_view_users: boolean;
  can_create_users: boolean;
  can_suspend_users: boolean;
  can_delete_users: boolean;
};

function corsHeaders(req: Request) {
  const origin = req.headers.get('origin');
  const configured = (Deno.env.get('ALLOWED_ORIGINS') || Deno.env.get('SITE_URL') || '')
    .split(',').map((value) => value.trim()).filter(Boolean);
  const local = ['http://localhost:5173', 'http://127.0.0.1:5173'];
  const allowed = [...configured, ...local];
  const allowOrigin = !origin ? configured[0] || '*' : allowed.includes(origin) ? origin : 'null';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

function validEmail(value: unknown): value is string {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const publishableKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  const secretKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY');
  const authorization = req.headers.get('Authorization');

  if (!url || !publishableKey || !secretKey) return json(req, { error: 'Server configuration is incomplete' }, 500);
  if (!authorization?.startsWith('Bearer ')) return json(req, { error: 'Authentication required' }, 401);

  const callerClient = createClient(url, publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adminClient = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: { user: caller }, error: authError } = await callerClient.auth.getUser();
  if (authError || !caller) return json(req, { error: 'Invalid or expired session' }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: 'Invalid JSON body' }, 400);
  }

  const { data: adminRecord, error: adminLookupError } = await adminClient
    .from('admin_users').select('role_id').eq('id', caller.id).maybeSingle();
  if (adminLookupError) {
    return json(req, { error: 'Unable to verify administrator permissions' }, 500);
  }

  let adminPermissions: AdminPermissions | null = null;
  if (adminRecord?.role_id) {
    const { data: roleRecord, error: roleLookupError } = await adminClient
      .from('admin_roles')
      .select('role_name,can_view_users,can_create_users,can_suspend_users,can_delete_users')
      .eq('id', adminRecord.role_id)
      .maybeSingle();
    if (roleLookupError) {
      return json(req, { error: 'Unable to load administrator permissions' }, 500);
    }
    adminPermissions = roleRecord as AdminPermissions | null;
  }

  const { data: callerProfile, error: profileLookupError } = await adminClient
    .from('profiles').select('user_type').eq('id', caller.id).maybeSingle();
  if (profileLookupError) {
    return json(req, { error: 'Unable to verify the caller profile' }, 500);
  }
  const isAgent = callerProfile?.user_type === 'agent';
  const action = body.action;

  if (action === 'lookup') {
    const allowedLookupRoles = new Set(['admin', 'brokerage', 'agent', 'service_provider', 'mortgage_lender', 'property_owner']);
    if (!adminPermissions && !allowedLookupRoles.has(callerProfile?.user_type || '')) {
      return json(req, { error: 'You are not allowed to look up invitation recipients' }, 403);
    }
    if (!validEmail(body.email)) return json(req, { error: 'A valid email is required' }, 400);

    const { data: matches, error: lookupError } = await adminClient
      .rpc('lookup_user_by_email_for_lifecycle', { lookup_email: body.email });
    if (lookupError) return json(req, { error: lookupError.message }, 400);
    const match = matches?.[0];
    return json(req, {
      success: true,
      action: 'lookup',
      exists: Boolean(match),
      userId: match?.user_id || null,
      role: match?.user_type || null,
    });
  }

  if (action === 'create') {
    const role = body.role;
    if (!validEmail(body.email) || typeof body.fullName !== 'string' || body.fullName.trim().length < 2) {
      return json(req, { error: 'A valid email and full name are required' }, 400);
    }
    if (typeof role !== 'string' || !ROLES.has(role)) return json(req, { error: 'Invalid role' }, 400);
    const canCreate = Boolean(adminPermissions?.can_create_users) || (isAgent && role === 'managed_user');
    if (!canCreate) return json(req, { error: 'You are not allowed to create this user type' }, 403);
    if (role === 'admin' && adminPermissions?.role_name !== 'superadmin') {
      return json(req, { error: 'Only a superadmin can create administrators' }, 403);
    }

    const password = typeof body.password === 'string' && body.password.length >= 12 ? body.password : undefined;
    const metadata = { full_name: body.fullName.trim(), user_type: role };
    const authResult = password
      ? await adminClient.auth.admin.createUser({ email: body.email, password, email_confirm: true, user_metadata: metadata, app_metadata: { platform_role: role } })
      : await adminClient.auth.admin.inviteUserByEmail(body.email, { data: metadata });

    if (authResult.error || !authResult.data.user) {
      return json(req, { error: authResult.error?.message || 'Unable to create user' }, 400);
    }

    const createdUser = authResult.data.user;
    let provisioningStage = 'profile';
    try {
      const profileRole = role;
      const { error: profileError } = await adminClient.from('profiles').upsert({
        id: createdUser.id,
        user_type: profileRole,
        full_name: body.fullName.trim(),
        phone_number: typeof body.phoneNumber === 'string' && body.phoneNumber.trim() ? body.phoneNumber.trim() : null,
        managed_by_agent_id: role === 'managed_user' && isAgent ? caller.id : null,
      });
      if (profileError) throw profileError;

      let workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : undefined;
      provisioningStage = 'workspace authorization';
      if (workspaceId && !adminPermissions) {
        const { data: membership } = await adminClient.from('workspace_memberships')
          .select('id').eq('workspace_id', workspaceId).eq('user_id', caller.id)
          .in('membership_role', ['owner', 'admin']).eq('status', 'active').maybeSingle();
        if (!membership) throw new Error('You cannot add users to that workspace');
      }
      if (!workspaceId) {
        provisioningStage = 'workspace lookup';
        const { data: membership } = await adminClient.from('workspace_memberships')
          .select('workspace_id').eq('user_id', caller.id).eq('status', 'active')
          .order('is_default', { ascending: false }).limit(1).maybeSingle();
        workspaceId = membership?.workspace_id;
      }
      if (!workspaceId) {
        provisioningStage = 'workspace creation';
        const { data: workspace, error: workspaceError } = await adminClient.from('workspaces')
          .insert({ name: `${body.fullName.trim()}'s workspace`, workspace_type: role === 'brokerage' ? 'brokerage' : 'personal', created_by: caller.id })
          .select('id').single();
        if (workspaceError) throw workspaceError;
        workspaceId = workspace.id;
      }

      provisioningStage = 'workspace membership';
      const { error: membershipError } = await adminClient.from('workspace_memberships').insert({
        workspace_id: workspaceId,
        user_id: createdUser.id,
        platform_role: role,
        membership_role: role === 'brokerage' ? 'owner' : 'member',
        status: 'active',
        invited_by: caller.id,
        is_default: true,
      });
      if (membershipError) throw membershipError;

      if (role === 'admin') {
        provisioningStage = 'administrator role';
        const { data: viewerRole, error: roleError } = await adminClient.from('admin_roles')
          .select('id').eq('role_name', 'viewer').single();
        if (roleError) throw roleError;
        const { error: adminError } = await adminClient.from('admin_users')
          .insert({ id: createdUser.id, role_id: viewerRole.id });
        if (adminError) throw adminError;
      }

      if (role === 'managed_user' && isAgent) {
        provisioningStage = 'managed-user relationship';
        const permissions = (body.managedAccountPermissions || {}) as Record<string, unknown>;
        const { error: relationshipError } = await adminClient.from('agent_managed_accounts').insert({
          agent_id: caller.id,
          managed_user_id: createdUser.id,
          account_name: typeof body.accountName === 'string' && body.accountName.trim() ? body.accountName.trim() : body.fullName.trim(),
          can_create_listings: permissions.canCreateListings !== false,
          can_edit_listings: permissions.canEditListings !== false,
          can_delete_listings: permissions.canDeleteListings === true,
        });
        if (relationshipError) throw relationshipError;
      }

      provisioningStage = 'lifecycle audit';
      await adminClient.from('user_lifecycle_audit').insert({
        workspace_id: workspaceId,
        actor_user_id: caller.id,
        target_user_id: createdUser.id,
        action: 'created',
        details: { role, invitation_sent: !password },
      });

      return json(req, { success: true, action: 'create', userId: createdUser.id, workspaceId, invitationSent: !password }, 201);
    } catch (error) {
      await adminClient.auth.admin.deleteUser(createdUser.id);
      const message = error instanceof Error
        ? error.message
        : typeof error === 'object' && error !== null && 'message' in error
          ? String(error.message)
          : `Unable to finish user setup during ${provisioningStage}`;
      return json(req, { error: message }, 400);
    }
  }

  if (typeof body.userId !== 'string') return json(req, { error: 'userId is required' }, 400);
  if (body.userId === caller.id && action === 'delete') return json(req, { error: 'You cannot delete your own account here' }, 400);

  if (action === 'suspend' || action === 'reactivate') {
    if (!adminPermissions?.can_suspend_users) return json(req, { error: 'Suspension permission required' }, 403);
    const isSuspending = action === 'suspend';
    if (isSuspending && (typeof body.reason !== 'string' || !body.reason.trim())) {
      return json(req, { error: 'A suspension reason is required' }, 400);
    }
    const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(body.userId, {
      ban_duration: isSuspending ? '876000h' : 'none',
    });
    if (authUpdateError) return json(req, { error: authUpdateError.message }, 400);

    const { error: profileUpdateError } = await adminClient.from('profiles').update({
      is_suspended: isSuspending,
      suspended_at: isSuspending ? new Date().toISOString() : null,
      suspension_reason: isSuspending ? body.reason : null,
      updated_at: new Date().toISOString(),
    }).eq('id', body.userId);
    if (profileUpdateError) return json(req, { error: profileUpdateError.message }, 400);

    await adminClient.from('user_lifecycle_audit').insert({
      actor_user_id: caller.id,
      target_user_id: body.userId,
      action,
      details: isSuspending ? { reason: body.reason } : {},
    });
    return json(req, { success: true, action, userId: body.userId });
  }

  if (action === 'delete') {
    if (!adminPermissions?.can_delete_users) return json(req, { error: 'Delete permission required' }, 403);
    const { data: targetAdmin } = await adminClient.from('admin_users').select('id').eq('id', body.userId).maybeSingle();
    if (targetAdmin && adminPermissions.role_name !== 'superadmin') {
      return json(req, { error: 'Only a superadmin can delete another administrator' }, 403);
    }
    await adminClient.auth.admin.updateUserById(body.userId, { ban_duration: '876000h' });
    await adminClient.from('user_lifecycle_audit').insert({
      actor_user_id: caller.id,
      target_user_id: body.userId,
      action: 'deleted',
      details: { soft_delete: body.softDelete === true },
    });
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(body.userId, body.softDelete === true);
    if (deleteError) return json(req, { error: deleteError.message }, 400);
    return json(req, { success: true, action: 'delete', userId: body.userId });
  }

  return json(req, { error: 'Unsupported action' }, 400);
});
