import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createServiceClient } from "../_shared/auth.ts";
import {
  type CalendarResponseAction,
  verifyCalendarResponse,
} from "../_shared/calendar-response-token.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Client-Info, Apikey",
};
const maxLinkLifetimeMs = 8 * 24 * 60 * 60 * 1000;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return Response.json(body, { status, headers: corsHeaders });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ success: false, result: "invalid" }, 405);
  }

  try {
    const body = await request.json();
    const eventId = typeof body.eventId === "string" ? body.eventId : "";
    const action = body.action as CalendarResponseAction;
    const expiresAt = Number(body.expiresAt);
    const signature = typeof body.signature === "string" ? body.signature : "";
    const signingSecret = Deno.env.get("CALENDAR_RESPONSE_SIGNING_SECRET") || "";
    const now = Date.now();

    if (
      !uuidPattern.test(eventId) ||
      !["confirm", "decline"].includes(action) ||
      !Number.isFinite(expiresAt) ||
      !signature ||
      signingSecret.length < 32
    ) {
      return jsonResponse({ success: false, result: "invalid" }, 400);
    }
    if (expiresAt < now || expiresAt - now > maxLinkLifetimeMs) {
      return jsonResponse({ success: false, result: "expired" }, 410);
    }

    const verified = await verifyCalendarResponse(
      signingSecret,
      eventId,
      action,
      expiresAt,
      signature,
    );
    if (!verified) {
      return jsonResponse({ success: false, result: "invalid" }, 403);
    }

    const serviceClient = createServiceClient();
    const { data: event, error: readError } = await serviceClient
      .from("calendar_events")
      .select(
        "id,status,reschedule_status,original_start_time,original_end_time,start_time,end_time",
      )
      .eq("id", eventId)
      .maybeSingle();

    if (readError || !event) {
      return jsonResponse({ success: false, result: "not-found" }, 404);
    }
    if (event.reschedule_status !== "pending_confirmation") {
      return jsonResponse(
        { success: true, result: "already-handled" },
        200,
      );
    }

    const changes = action === "confirm"
      ? {
        reschedule_status: "confirmed",
        reschedule_confirmed_at: new Date().toISOString(),
        status: "confirmed",
      }
      : {
        reschedule_status: "declined",
        start_time: event.original_start_time || event.start_time,
        end_time: event.original_end_time || event.end_time,
        status: "pending",
      };
    const { data: updated, error: updateError } = await serviceClient
      .from("calendar_events")
      .update(changes)
      .eq("id", eventId)
      .eq("reschedule_status", "pending_confirmation")
      .select("id")
      .maybeSingle();

    if (updateError) throw updateError;
    if (!updated) {
      return jsonResponse(
        { success: true, result: "already-handled" },
        200,
      );
    }

    return jsonResponse(
      {
        success: true,
        result: action === "confirm" ? "confirmed" : "declined",
      },
      200,
    );
  } catch (error) {
    console.error("Calendar response failed:", error);
    return jsonResponse({ success: false, result: "error" }, 500);
  }
});
