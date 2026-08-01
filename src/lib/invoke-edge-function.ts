import { supabase } from './supabase';

type EdgeFunctionResult = {
  success?: boolean;
  error?: string;
};

export async function invokeEdgeFunction<T extends EdgeFunctionResult>(
  functionName: string,
  body: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(functionName, {
    body,
  });

  if (error) {
    throw new Error(error.message || `${functionName} could not be reached.`);
  }

  if (!data || data.success === false) {
    throw new Error(
      data?.error || `${functionName} did not confirm successful delivery.`,
    );
  }

  return data;
}
