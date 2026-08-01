import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  RequestAuthError,
  requireAuthenticatedUser,
} from "../_shared/auth.ts";
import { escapeHtml } from "../_shared/html.ts";
import { badRequest, missingStringFields } from "../_shared/http-validation.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Client-Info, Apikey",
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return Response.json(body, {
    status,
    headers: corsHeaders,
  });
}

function eventLabel(eventType: string): string {
  return {
    viewing: "property viewing",
    appointment: "appointment",
    meeting: "meeting",
    closing: "closing",
    other: "calendar event",
  }[eventType] || "calendar event";
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const payload = await request.json();
    const missing = missingStringFields(payload, [
      "calendarEventId",
      "notificationType",
    ]);
    if (missing.length) {
      return badRequest(`Missing required fields: ${missing.join(", ")}`, corsHeaders);
    }
    if (!["confirmed", "cancelled"].includes(payload.notificationType)) {
      return badRequest("notificationType must be confirmed or cancelled.", corsHeaders);
    }

    const { user, client } = await requireAuthenticatedUser(request);
    const { data: event, error: eventError } = await client
      .from("calendar_events")
      .select(`
        id,agent_id,event_type,title,description,start_time,end_time,location,
        requestor_email,requestor_name,
        property:properties(address_line1,city,state)
      `)
      .eq("id", payload.calendarEventId)
      .eq("agent_id", user.id)
      .maybeSingle();

    if (eventError) throw eventError;
    if (!event) return jsonResponse({ error: "Calendar event not found." }, 404);
    if (!event.requestor_email) {
      return jsonResponse({ error: "Calendar event has no recipient email." }, 422);
    }

    const { data: organizer } = await client
      .from("profiles")
      .select("full_name,email,phone_number")
      .eq("id", user.id)
      .maybeSingle();

    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) {
      return jsonResponse({ error: "Email delivery is not configured." }, 503);
    }

    const label = eventLabel(event.event_type);
    const title = event.title || label;
    const start = new Date(event.start_time);
    const date = start.toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    const time = start.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
    const property = Array.isArray(event.property)
      ? event.property[0]
      : event.property;
    const location = event.location ||
      (property
        ? `${property.address_line1}, ${property.city}, ${property.state}`
        : "Location to be confirmed");
    const isConfirmed = payload.notificationType === "confirmed";
    const subject = isConfirmed
      ? `${title} confirmed`
      : `${title} cancelled`;
    const heading = isConfirmed
      ? `Your ${label} is confirmed`
      : `Your ${label} was cancelled`;

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Proprieta Calendar <noreply@proprieta.co>",
        to: [event.requestor_email],
        subject,
        html: `
          <main style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#1f2937">
            <h1>${escapeHtml(heading)}</h1>
            <p>Hello ${escapeHtml(event.requestor_name || "there")},</p>
            <p>${isConfirmed ? "The following calendar event has been confirmed." : "The following calendar event has been cancelled."}</p>
            <section style="background:#f3f4f6;padding:16px;border-radius:8px">
              <strong>${escapeHtml(title)}</strong><br>
              ${escapeHtml(date)} at ${escapeHtml(time)}<br>
              ${escapeHtml(location)}
            </section>
            <p>Organizer: ${escapeHtml(organizer?.full_name || "Your Proprieta contact")}</p>
          </main>
        `,
      }),
    });
    const result = await response.json();
    if (!response.ok) {
      console.error("Resend calendar notification failed:", result);
      return jsonResponse({ error: "Email provider rejected the message." }, 502);
    }

    return jsonResponse({ success: true, providerMessageId: result.id }, 200);
  } catch (error) {
    if (error instanceof RequestAuthError) {
      return jsonResponse({ error: error.message }, error.status);
    }
    console.error("Calendar notification failed:", error);
    return jsonResponse({ error: "Unable to send calendar notification." }, 500);
  }
});
