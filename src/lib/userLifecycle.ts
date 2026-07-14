import { supabase } from './supabase';
import type { PlatformRole } from './roles';

export type CreateUserInput = {
  action: 'create';
  email: string;
  fullName: string;
  role: PlatformRole;
  phoneNumber?: string;
  password?: string;
  workspaceId?: string;
  accountName?: string;
  managedAccountPermissions?: {
    canCreateListings: boolean;
    canEditListings: boolean;
    canDeleteListings: boolean;
  };
};

export type UserLifecycleInput =
  | CreateUserInput
  | { action: 'suspend'; userId: string; reason: string }
  | { action: 'reactivate'; userId: string }
  | { action: 'delete'; userId: string; softDelete?: boolean };

export type UserLifecycleResult = {
  success: true;
  action: UserLifecycleInput['action'];
  userId: string;
  workspaceId?: string;
  invitationSent?: boolean;
};

export type UserLookupResult = {
  success: true;
  action: 'lookup';
  exists: boolean;
  userId: string | null;
  role: PlatformRole | null;
};

export async function runUserLifecycle(input: UserLifecycleInput): Promise<UserLifecycleResult> {
  const { data, error } = await supabase.functions.invoke<UserLifecycleResult>('admin-users', {
    body: input,
  });

  if (error) {
    let message = error.message || 'User lifecycle request failed';
    const context = 'context' in error ? error.context : undefined;

    if (context instanceof Response) {
      try {
        const body = await context.clone().json();
        if (typeof body?.error === 'string') message = body.error;
      } catch {
        // Preserve the SDK error when the response is not JSON.
      }
    }

    throw new Error(message);
  }

  if (!data?.success) throw new Error('The server did not confirm the user lifecycle action');
  return data;
}

export async function lookupUserByEmail(email: string): Promise<UserLookupResult> {
  const { data, error } = await supabase.functions.invoke<UserLookupResult>('admin-users', {
    body: { action: 'lookup', email },
  });

  if (error) throw new Error(error.message || 'Unable to look up invitation recipient');
  if (!data?.success) throw new Error('The server did not confirm the recipient lookup');
  return data;
}
