import { describe, expect, it } from 'vitest';
import {
  badRequest,
  isValidDateRange,
  isValidEmail,
  missingStringFields,
} from '../../supabase/functions/_shared/http-validation';

describe('edge function request validation', () => {
  it('reports missing and blank required strings', () => {
    expect(missingStringFields({ name: 'Audit', email: ' ', token: undefined })).toEqual([
      'email',
      'token',
    ]);
  });

  it('validates email syntax', () => {
    expect(isValidEmail('delivered@resend.dev')).toBe(true);
    expect(isValidEmail('not-an-email')).toBe(false);
  });

  it('requires a valid increasing date range', () => {
    expect(isValidDateRange('2026-08-01T14:00:00Z', '2026-08-01T15:00:00Z')).toBe(true);
    expect(isValidDateRange('2026-08-01T15:00:00Z', '2026-08-01T14:00:00Z')).toBe(false);
    expect(isValidDateRange('invalid', '2026-08-01T15:00:00Z')).toBe(false);
  });

  it('returns a structured 400 response', async () => {
    const response = badRequest('email is required', { 'Access-Control-Allow-Origin': '*' });

    expect(response.status).toBe(400);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    await expect(response.json()).resolves.toEqual({ error: 'email is required' });
  });
});
