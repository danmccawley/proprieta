import {
  createClient,
  type SupabaseClient,
  type User,
} from "npm:@supabase/supabase-js@2.110.2";

export class RequestAuthError extends Error {
  readonly status = 401;
}
function requiredEnvironmentValue(...names: string[]): string {
  for (const name of names) {
    const value = Deno.env.get(name);
    if (value) return value;
  }

  throw new Error(`Missing required environment value: ${names.join(" or ")}`);
}

export async function requireAuthenticatedUser(
  request: Request,
): Promise<{ client: SupabaseClient; user: User }> {
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    throw new RequestAuthError("Authentication is required.");
  }

  const token = authorization.slice("Bearer ".length);
  const supabaseUrl = requiredEnvironmentValue("SUPABASE_URL");
  const publishableKey = requiredEnvironmentValue(
    "SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_ANON_KEY",
  );
  const client = createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser(token);

  if (error || !data.user) {
    throw new RequestAuthError("The session is invalid or expired.");
  }

  return { client, user: data.user };
}

export function createServiceClient(): SupabaseClient {
  return createClient(
    requiredEnvironmentValue("SUPABASE_URL"),
    requiredEnvironmentValue(
      "SUPABASE_SECRET_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ),
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}
