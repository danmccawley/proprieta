const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing Supabase configuration. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
  );
}

const stripePublishableKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY?.trim();
const prototypeMode = import.meta.env.VITE_PROTOTYPE_MODE === 'true';

export const config = {
  supabase: {
    url: supabaseUrl,
    anonKey: supabaseAnonKey
  },
  prototypeMode,
  stripe: {
    publishableKey: stripePublishableKey ?? null,
    enabled: !prototypeMode && Boolean(stripePublishableKey)
  },
  siteUrl: import.meta.env.VITE_SITE_URL?.trim() || window.location.origin
};

// Helper function to get edge function URL
export const getEdgeFunctionUrl = (functionName: string) => {
  return `${supabaseUrl}/functions/v1/${functionName}`;
};
