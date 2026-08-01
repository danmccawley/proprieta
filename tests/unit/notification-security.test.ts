import { describe, expect, it } from 'vitest';
import {
  signCalendarResponse,
  verifyCalendarResponse,
} from '../../supabase/functions/_shared/calendar-response-token';
import {
  buildHashUrl,
  normalizeSiteUrl,
} from '../../supabase/functions/_shared/notification-links';
import { escapeHtml } from '../../supabase/functions/_shared/html';

describe('notification links', () => {
  it('builds hash-router deep links with encoded query values', () => {
    expect(
      buildHashUrl('https://proprieta.example/?ignored=true', '/dashboard', {
        section: 'teams',
      }),
    ).toBe('https://proprieta.example/#/dashboard?section=teams');
  });

  it('rejects non-http site URLs', () => {
    expect(() => normalizeSiteUrl('javascript:alert(1)')).toThrow(
      'SITE_URL must use http or https.',
    );
  });

  it('escapes user-controlled email content', () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe(
      '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;',
    );
  });
});

describe('calendar response signatures', () => {
  const secret = 'test-only-calendar-response-secret-32-chars';
  const eventId = '3d11d996-75cc-47ad-88ad-409b2f44ab88';
  const expiresAt = Date.now() + 60_000;

  it('accepts the signed event, action, and expiry tuple', async () => {
    const signature = await signCalendarResponse(
      secret,
      eventId,
      'confirm',
      expiresAt,
    );

    await expect(
      verifyCalendarResponse(
        secret,
        eventId,
        'confirm',
        expiresAt,
        signature,
      ),
    ).resolves.toBe(true);
  });

  it('rejects tampered actions and malformed signatures', async () => {
    const signature = await signCalendarResponse(
      secret,
      eventId,
      'confirm',
      expiresAt,
    );

    await expect(
      verifyCalendarResponse(
        secret,
        eventId,
        'decline',
        expiresAt,
        signature,
      ),
    ).resolves.toBe(false);
    await expect(
      verifyCalendarResponse(
        secret,
        eventId,
        'confirm',
        expiresAt,
        'not*base64',
      ),
    ).resolves.toBe(false);
  });
});
