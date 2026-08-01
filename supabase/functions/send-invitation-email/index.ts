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

type InvitationEmailRequest = {
  invitationId: string;
};

type InvitationRecord = {
  id: string;
  email: string;
  invitee_name: string | null;
  user_type: string;
  token: string;
  message: string | null;
  agent_id: string | null;
  service_provider_id: string | null;
  property_owner_id: string | null;
  mortgage_lender_id: string | null;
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
    const body: InvitationEmailRequest = await request.json();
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
      .from("invitations")
      .select(
        "id,email,invitee_name,user_type,token,message,agent_id,service_provider_id,property_owner_id,mortgage_lender_id",
      )
      .eq("id", invitationId)
      .single();

    if (error || !data) {
      return jsonResponse(
        { success: false, error: "Invitation not found or not accessible." },
        404,
      );
    }

    const invitation = data as InvitationRecord;
    const senderIds = [
      invitation.agent_id,
      invitation.service_provider_id,
      invitation.property_owner_id,
      invitation.mortgage_lender_id,
    ].filter(Boolean);

    if (!senderIds.includes(auth.user.id)) {
      return jsonResponse(
        { success: false, error: "You cannot send this invitation." },
        403,
      );
    }

    const [{ data: senderProfile }, resendApiKey, configuredSiteUrl] =
      await Promise.all([
        auth.client
          .from("profiles")
          .select("full_name,user_type")
          .eq("id", auth.user.id)
          .maybeSingle(),
        Promise.resolve(Deno.env.get("RESEND_API_KEY")),
        Promise.resolve(Deno.env.get("SITE_URL") || Deno.env.get("APP_URL")),
      ]);

    if (!resendApiKey) throw new Error("RESEND_API_KEY is not configured.");
    if (!configuredSiteUrl) throw new Error("SITE_URL is not configured.");

    const siteUrl = normalizeSiteUrl(configuredSiteUrl);
    const invitationUrl = buildHashUrl(siteUrl, `/invite/${invitation.token}`);
    const senderName = senderProfile?.full_name || "Your real estate contact";
    const senderType = senderProfile?.user_type || "professional";
    const inviteeName = invitation.invitee_name || "there";
    const roleLabel = invitation.user_type.replace(/_/g, " ");
    const personalMessage = invitation.message
      ? `<div style="background:#eff6ff;border-left:4px solid #2563eb;padding:16px;margin:24px 0;border-radius:4px"><strong>Personal message:</strong><p style="margin:8px 0 0">${escapeHtml(invitation.message)}</p></div>`
      : "";

    const emailHtml = `<!doctype html>
<html>
  <body style="margin:0;background:#f5f5f5;font-family:Arial,sans-serif;color:#1f2937">
    <div style="max-width:600px;margin:0 auto;background:#fff">
      <div style="background:#1d4ed8;color:#fff;padding:36px 28px;text-align:center">
        <h1 style="margin:0">You're invited to Proprieta</h1>
      </div>
      <div style="padding:36px 28px">
        <p>Hello ${escapeHtml(inviteeName)},</p>
        <p><strong>${escapeHtml(senderName)}</strong>, a ${escapeHtml(senderType.replace(/_/g, " "))}, invited you to join Proprieta as a <strong>${escapeHtml(roleLabel)}</strong>.</p>
        ${personalMessage}
        <p style="text-align:center;margin:30px 0">
          <a href="${escapeHtml(invitationUrl)}" style="display:inline-block;background:#2563eb;color:#fff;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:700">Accept invitation</a>
        </p>
        <p style="font-size:13px;color:#6b7280">Or copy this secure link:</p>
        <p style="font-size:13px;word-break:break-all;background:#f3f4f6;padding:12px;border-radius:4px">${escapeHtml(invitationUrl)}</p>
        <p style="font-size:13px;color:#6b7280">This invitation expires in seven days. If you did not expect it, you can ignore this message.</p>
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
        from: "Proprieta <noreply@proprieta.co>",
        to: [invitation.email],
        subject: `${senderName} invited you to Proprieta`,
        html: emailHtml,
      }),
    });
    const resendResult = await resendResponse.json();

    if (!resendResponse.ok) {
      throw new Error(resendResult.message || "Resend rejected the email.");
    }

    const serviceClient = createServiceClient();
    await serviceClient
      .from("invitations")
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
    console.error("Invitation email delivery failed:", error);

    if (invitationId) {
      try {
        await createServiceClient()
          .from("invitations")
          .update({
            delivery_status: "failed",
            delivery_error: error instanceof Error
              ? error.message.slice(0, 500)
              : "Unknown delivery error",
          })
          .eq("id", invitationId);
      } catch (auditError) {
        console.error("Could not record invitation delivery failure:", auditError);
      }
    }

    const status = error instanceof RequestAuthError ? error.status : 500;
    return jsonResponse(
      {
        success: false,
        error: error instanceof Error
          ? error.message
          : "Failed to send invitation email.",
      },
      status,
    );
  }
});
