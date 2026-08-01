export type CalendarResponseAction = "confirm" | "decline";

function responsePayload(
  eventId: string,
  action: CalendarResponseAction,
  expiresAt: number,
): string {
  return `${eventId}:${action}:${expiresAt}`;
}
function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function importSigningKey(
  secret: string,
  usage: KeyUsage,
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

export async function signCalendarResponse(
  secret: string,
  eventId: string,
  action: CalendarResponseAction,
  expiresAt: number,
): Promise<string> {
  const key = await importSigningKey(secret, "sign");
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(responsePayload(eventId, action, expiresAt)),
  );

  return bytesToBase64Url(new Uint8Array(signature));
}

export async function verifyCalendarResponse(
  secret: string,
  eventId: string,
  action: CalendarResponseAction,
  expiresAt: number,
  signature: string,
): Promise<boolean> {
  const key = await importSigningKey(secret, "verify");
  const normalized = signature.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    "=",
  );

  let signatureBytes: Uint8Array;
  try {
    signatureBytes = Uint8Array.from(atob(padded), (char) =>
      char.charCodeAt(0)
    );
  } catch {
    return false;
  }

  return crypto.subtle.verify(
    "HMAC",
    key,
    signatureBytes,
    new TextEncoder().encode(responsePayload(eventId, action, expiresAt)),
  );
}
