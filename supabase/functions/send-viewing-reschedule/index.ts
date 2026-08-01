import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  RequestAuthError,
  requireAuthenticatedUser,
} from "../_shared/auth.ts";
import { signCalendarResponse } from "../_shared/calendar-response-token.ts";
import { escapeHtml } from "../_shared/html.ts";
import { badRequest, missingStringFields } from "../_shared/http-validation.ts";
import { buildHashUrl } from "../_shared/notification-links.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Client-Info, Apikey",
};

type RescheduleEmailRequest = {
  calendarEventId: string;
};

type CalendarEventRecord = {
  id: string;
  agent_id: string;
  event_type: string;
  title: string;
  description: string | null;
  start_time: string;
  end_time: string;
  original_start_time: string | null;
  location: string | null;
  requestor_email: string | null;
  requestor_name: string | null;
  property: {
    address_line1: string;
    city: string;
    state: string;
  } | null;
};

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function calendarTimestamp(value: string): string {
  return new Date(value).toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
}

function formattedDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formattedTime(value: string): string {
  return new Date(value).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function eventTypeLabel(eventType: string): string {
  const labels: Record<string, string> = {
    viewing: "property viewing",
    appointment: "appointment",
    meeting: "meeting",
    closing: "closing",
    other: "calendar event",
  };
  return labels[eventType] || "calendar event";
}

function responseUrl(
  siteUrl: string,
  eventId: string,
  action: "confirm" | "decline",
  expiresAt: number,
  signature: string,
): string {
  return buildHashUrl(siteUrl, "/calendar-response", {
    eventId,
    action,
    expiresAt: String(expiresAt),
    signature,
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const auth = await requireAuthenticatedUser(request);
    const body: RescheduleEmailRequest = await request.json();
    const missingFields = missingStringFields({
      calendarEventId: body.calendarEventId,
    });

    if (missingFields.length > 0) {
      return badRequest(
        `Missing required fields: ${missingFields.join(", ")}`,
        corsHeaders,
        { success: false },
      );
    }

    const { data, error } = await auth.client
      .from("calendar_events")
      .select(
        "id,agent_id,event_type,title,description,start_time,end_time,original_start_time,location,requestor_email,requestor_name,property:properties(address_line1,city,state)",
      )
      .eq("id", body.calendarEventId)
      .eq("agent_id", auth.user.id)
      .single();

    if (error || !data) {
      return jsonResponse(
        {
          success: false,
          error: "Calendar event not found or not accessible.",
        },
        404,
      );
    }

    const event = data as unknown as CalendarEventRecord;
    if (!event.requestor_email) {
      return badRequest(
        "The calendar event does not have a recipient email.",
        corsHeaders,
        { success: false },
      );
    }
    if (!event.original_start_time) {
      return badRequest(
        "The calendar event does not have an original time to compare.",
        corsHeaders,
        { success: false },
      );
    }

    const [{ data: agentProfile }, resendApiKey, signingSecret, siteUrl] =
      await Promise.all([
        auth.client
          .from("profiles")
          .select("full_name,email,phone_number")
          .eq("id", auth.user.id)
          .maybeSingle(),
        Promise.resolve(Deno.env.get("RESEND_API_KEY")),
        Promise.resolve(Deno.env.get("CALENDAR_RESPONSE_SIGNING_SECRET")),
        Promise.resolve(Deno.env.get("SITE_URL") || Deno.env.get("APP_URL")),
      ]);

    if (!resendApiKey) throw new Error("RESEND_API_KEY is not configured.");
    if (!signingSecret || signingSecret.length < 32) {
      throw new Error(
        "CALENDAR_RESPONSE_SIGNING_SECRET must contain at least 32 characters.",
      );
    }
    if (!siteUrl) throw new Error("SITE_URL is not configured.");

    const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
    const [confirmSignature, declineSignature] = await Promise.all([
      signCalendarResponse(
        signingSecret,
        event.id,
        "confirm",
        expiresAt,
      ),
      signCalendarResponse(
        signingSecret,
        event.id,
        "decline",
        expiresAt,
      ),
    ]);
    const confirmUrl = responseUrl(
      siteUrl,
      event.id,
      "confirm",
      expiresAt,
      confirmSignature,
    );
    const declineUrl = responseUrl(
      siteUrl,
      event.id,
      "decline",
      expiresAt,
      declineSignature,
    );

    const label = eventTypeLabel(event.event_type);
    const title = event.title || label;
    const location = event.property
      ? `${event.property.address_line1}, ${event.property.city}, ${event.property.state}`
      : event.location || "To be confirmed";
    const agentName = agentProfile?.full_name || "Your real estate professional";
    const startTimestamp = calendarTimestamp(event.start_time);
    const endTimestamp = calendarTimestamp(event.end_time);
    const calendarTitle = `${title} — rescheduled`;
    const calendarDetails = `${label} with ${agentName}`;
    const googleCalendarUrl =
      `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${
        encodeURIComponent(calendarTitle)
      }&dates=${startTimestamp}/${endTimestamp}&details=${
        encodeURIComponent(calendarDetails)
      }&location=${encodeURIComponent(location)}`;
    const outlookCalendarUrl =
      `https://outlook.live.com/calendar/0/deeplink/compose?subject=${
        encodeURIComponent(calendarTitle)
      }&startdt=${encodeURIComponent(event.start_time)}&enddt=${
        encodeURIComponent(event.end_time)
      }&body=${encodeURIComponent(calendarDetails)}&location=${
        encodeURIComponent(location)
      }`;
    const recipientName = event.requestor_name || "there";

    const emailHtml = `<!doctype html>
<html>
  <body style="margin:0;background:#f5f5f5;font-family:Arial,sans-serif;color:#1f2937">
    <div style="max-width:620px;margin:0 auto;background:#fff">
      <div style="background:#d97706;color:#fff;padding:36px 28px;text-align:center">
        <h1 style="margin:0">${escapeHtml(title)} rescheduled</h1>
      </div>
      <div style="padding:36px 28px">
        <p>Hello ${escapeHtml(recipientName)},</p>
        <p>Your ${escapeHtml(label)} has a proposed new date and time. Please confirm or decline below.</p>
        <div style="background:#fef3c7;border-left:4px solid #f59e0b;padding:18px;margin:22px 0">
          <strong>Previous</strong><br>${escapeHtml(formattedDate(event.original_start_time))} at ${escapeHtml(formattedTime(event.original_start_time))}
        </div>
        <div style="background:#d1fae5;border-left:4px solid #10b981;padding:18px;margin:22px 0">
          <strong>Proposed</strong><br>${escapeHtml(formattedDate(event.start_time))} at ${escapeHtml(formattedTime(event.start_time))}<br>
          <span style="color:#4b5563">${escapeHtml(location)}</span>
        </div>
        <p style="text-align:center;margin:28px 0">
          <a href="${escapeHtml(confirmUrl)}" style="display:inline-block;background:#059669;color:#fff;padding:13px 24px;border-radius:6px;text-decoration:none;font-weight:700;margin:6px">Confirm new time</a>
          <a href="${escapeHtml(declineUrl)}" style="display:inline-block;background:#dc2626;color:#fff;padding:13px 24px;border-radius:6px;text-decoration:none;font-weight:700;margin:6px">Decline</a>
        </p>
        <p style="text-align:center;margin:24px 0">
          <a href="${escapeHtml(googleCalendarUrl)}">Add to Google Calendar</a>
          &nbsp;·&nbsp;
          <a href="${escapeHtml(outlookCalendarUrl)}">Add to Outlook</a>
        </p>
        <p style="font-size:14px;color:#4b5563">Organizer: ${escapeHtml(agentName)}${
          agentProfile?.email ? ` · ${escapeHtml(agentProfile.email)}` : ""
        }${
          agentProfile?.phone_number
            ? ` · ${escapeHtml(agentProfile.phone_number)}`
            : ""
        }</p>
        <p style="font-size:12px;color:#6b7280">These response links expire in seven days and can be used only while this reschedule request is pending.</p>
      </div>
    </div>
  </body>
</html>`;

    const resendResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${resendApiKey}`,
      },
      body: JSON.stringify({
        from: "Proprieta Calendar <noreply@proprieta.co>",
        to: [event.requestor_email],
        subject: `${title} rescheduled — response requested`,
        html: emailHtml,
        text:
          `${title} has been rescheduled from ${formattedDate(event.original_start_time)} at ${formattedTime(event.original_start_time)} to ${formattedDate(event.start_time)} at ${formattedTime(event.start_time)}.\n\nConfirm: ${confirmUrl}\nDecline: ${declineUrl}`,
      }),
    });
    const resendResult = await resendResponse.json();

    if (!resendResponse.ok) {
      throw new Error(resendResult.message || "Resend rejected the email.");
    }

    return jsonResponse(
      { success: true, calendarEventId: event.id, emailId: resendResult.id },
      200,
    );
  } catch (error) {
    console.error("Calendar reschedule delivery failed:", error);
    const status = error instanceof RequestAuthError ? error.status : 500;
    return jsonResponse(
      {
        success: false,
        error: error instanceof Error
          ? error.message
          : "Failed to send calendar reschedule email.",
      },
      status,
    );
  }
});
