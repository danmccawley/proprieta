import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  createServiceClient,
  RequestAuthError,
  requireAuthenticatedUser,
} from "../_shared/auth.ts";
import { escapeHtml } from "../_shared/html.ts";
import { badRequest, missingStringFields } from "../_shared/http-validation.ts";
import { buildHashUrl, normalizeSiteUrl } from "../_shared/notification-links.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Client-Info, Apikey",
};

type TeamInvitationEmailRequest = {
  invitationId: string;
};

type TeamInvitationRecord = {
  id: string;
  inviter_id: string;
  invitee_email: string;
  invitee_name: string;
  team: {
    name: string;
    description: string | null;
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

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  let invitationId: string | undefined;

  try {
    const auth = await requireAuthenticatedUser(request);
    const body: TeamInvitationEmailRequest = await request.json();
    invitationId = body.invitationId;
    const missingFields = missingStringFields({ invitationId });

    if (missingFields.length > 0) {
      return badRequest(
        `Missing required fields: ${missingFields.join(", ")}`,
        corsHeaders,
        { success: false },
      );
    }

    const { data, error } = await auth.client
      .from("team_invitations")
      .select("id,inviter_id,invitee_email,invitee_name,team:teams(name,description)")
      .eq("id", invitationId)
      .single();

    if (error || !data) {
      return jsonResponse(
        {
          success: false,
          error: "Team invitation not found or not accessible.",
        },
        404,
      );
    }

    const invitation = data as unknown as TeamInvitationRecord;
    if (invitation.inviter_id !== auth.user.id) {
      return jsonResponse(
        { success: false, error: "You cannot send this team invitation." },
        403,
      );
    }

    const { data: inviter } = await auth.client
      .from("profiles")
      .select("full_name")
      .eq("id", auth.user.id)
      .maybeSingle();

    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    const configuredSiteUrl = Deno.env.get("SITE_URL") ||
      Deno.env.get("APP_URL");
    if (!resendApiKey) throw new Error("RESEND_API_KEY is not configured.");
    if (!configuredSiteUrl) throw new Error("SITE_URL is not configured.");
    if (!invitation.team) throw new Error("The invited team no longer exists.");

    const siteUrl = normalizeSiteUrl(configuredSiteUrl);
    const dashboardUrl = buildHashUrl(siteUrl, "/dashboard", {
      section: "teams",
    });
    const inviterName = inviter?.full_name || "A team member";
    const teamDescription = invitation.team.description
      ? `<p style="margin:8px 0 0">${escapeHtml(invitation.team.description)}</p>`
      : "";

    const emailHtml = `<!doctype html>
<html>
  <body style="margin:0;background:#f5f5f5;font-family:Arial,sans-serif;color:#1f2937">
    <div style="max-width:600px;margin:0 auto;background:#fff">
      <div style="background:#1d4ed8;color:#fff;padding:36px 28px;text-align:center">
        <h1 style="margin:0">Team invitation</h1>
      </div>
      <div style="padding:36px 28px">
        <p>Hello ${escapeHtml(invitation.invitee_name)},</p>
        <p><strong>${escapeHtml(inviterName)}</strong> invited you to join their team on Proprieta.</p>
        <div style="background:#eff6ff;border-left:4px solid #2563eb;padding:18px;margin:24px 0;border-radius:4px">
          <h2 style="margin:0;color:#1e40af">${escapeHtml(invitation.team.name)}</h2>
          ${teamDescription}
        </div>
        <p style="text-align:center;margin:30px 0">
          <a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;background:#2563eb;color:#fff;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:700">View invitation</a>
        </p>
        <p style="font-size:13px;color:#6b7280">Sign in with ${escapeHtml(invitation.invitee_email)}. The link opens the Teams section, where you can accept or decline.</p>
        <p style="font-size:13px;word-break:break-all;background:#f3f4f6;padding:12px;border-radius:4px">${escapeHtml(dashboardUrl)}</p>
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
        from: "Proprieta Teams <noreply@proprieta.co>",
        to: [invitation.invitee_email],
        subject:
          `${inviterName} invited you to join ${invitation.team.name} on Proprieta`,
        html: emailHtml,
      }),
    });
    const resendResult = await resendResponse.json();

    if (!resendResponse.ok) {
      throw new Error(resendResult.message || "Resend rejected the email.");
    }

    await createServiceClient()
      .from("team_invitations")
      .update({
        delivery_status: "sent",
        email_sent_at: new Date().toISOString(),
        email_provider_id: resendResult.id ?? null,
        delivery_error: null,
      })
      .eq("id", invitation.id);

    return jsonResponse(
      {
        success: true,
        invitationId: invitation.id,
        emailId: resendResult.id,
      },
      200,
    );
  } catch (error) {
    console.error("Team invitation delivery failed:", error);

    if (invitationId) {
      try {
        await createServiceClient()
          .from("team_invitations")
          .update({
            delivery_status: "failed",
            delivery_error: error instanceof Error
              ? error.message.slice(0, 500)
              : "Unknown delivery error",
          })
          .eq("id", invitationId);
      } catch (auditError) {
        console.error(
          "Could not record team invitation delivery failure:",
          auditError,
        );
      }
    }

    const status = error instanceof RequestAuthError ? error.status : 500;
    return jsonResponse(
      {
        success: false,
        error: error instanceof Error
          ? error.message
          : "Failed to send team invitation email.",
      },
      status,
    );
  }
});
