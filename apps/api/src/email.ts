export type EmailDeliveryEnvironment = {
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
};

export type AuthEmailKind = "verification" | "password-reset";

export function isEmailDeliveryConfigured(environment: EmailDeliveryEnvironment) {
  return Boolean(environment.RESEND_API_KEY?.trim() && environment.EMAIL_FROM?.trim());
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendAuthEmail(
  environment: EmailDeliveryEnvironment,
  input: { kind: AuthEmailKind; to: string; url: string },
) {
  const apiKey = environment.RESEND_API_KEY?.trim();
  const from = environment.EMAIL_FROM?.trim();

  if (!apiKey || !from) {
    throw new Error("Email delivery requires both RESEND_API_KEY and EMAIL_FROM.");
  }

  const verification = input.kind === "verification";
  const subject = verification ? "Verify your Kotacet email" : "Reset your Kotacet password";
  const heading = verification ? "Verify your email address" : "Reset your password";
  const description = verification
    ? "Confirm this email address to finish setting up your Kotacet account."
    : "A password reset was requested for your Kotacet account.";
  const action = verification ? "Verify email" : "Reset password";
  const safeUrl = escapeHtml(input.url);

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject,
      text: description + "\n\n" + input.url + "\n\nIf you did not request this, you can ignore this email.",
      html: '<!doctype html><html><body style="margin:0;padding:32px;background:#f4f8fb;color:#25435c;font-family:Arial,sans-serif"><main style="max-width:520px;margin:auto;padding:28px;border:1px solid #dce7ef;border-radius:16px;background:#fff"><p style="margin:0 0 16px;color:#2878d4;font-weight:700">KOTACET</p><h1 style="font-size:22px">' + heading + '</h1><p style="line-height:1.6">' + description + '</p><p style="margin:26px 0"><a href="' + safeUrl + '" style="display:inline-block;padding:12px 18px;border-radius:9px;background:#2878d4;color:#fff;text-decoration:none;font-weight:700">' + action + '</a></p><p style="font-size:12px;line-height:1.6;color:#71859a">If the button does not work, copy this link into your browser:</p><p style="font-size:12px;overflow-wrap:anywhere"><a href="' + safeUrl + '">' + safeUrl + '</a></p><p style="font-size:12px;color:#71859a">If you did not request this, you can ignore this email.</p></main></body></html>',
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error("Resend email delivery failed with HTTP " + response.status + ".");
  }
}
