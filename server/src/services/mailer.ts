import nodemailer from "nodemailer";

/**
 * Transactional email. Uses the first provider configured:
 *   1. BREVO_API_KEY   — HTTPS API (works on hosts that block SMTP, e.g. Render free)
 *   2. RESEND_API_KEY  — HTTPS API
 *   3. SMTP_HOST/SMTP_USER/SMTP_PASS — any SMTP server (e.g. Gmail app password)
 * MAIL_FROM is the sender address, e.g. "Home <you@gmail.com>".
 */

interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export function isMailConfigured(): boolean {
  return (
    !!process.env.MAIL_FROM &&
    (!!process.env.BREVO_API_KEY ||
      !!process.env.RESEND_API_KEY ||
      (!!process.env.SMTP_HOST && !!process.env.SMTP_USER && !!process.env.SMTP_PASS))
  );
}

/** Split `Name <addr@x.com>` into its parts. */
function parseFrom(from: string): { name?: string; email: string } {
  const match = from.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  return match ? { name: match[1] || undefined, email: match[2] } : { email: from.trim() };
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Mail provider responded ${res.status}: ${await res.text()}`);
  }
}

export async function sendMail(mail: Mail): Promise<void> {
  const from = process.env.MAIL_FROM;
  if (!from) throw new Error("MAIL_FROM is not configured");

  if (process.env.BREVO_API_KEY) {
    await postJson(
      "https://api.brevo.com/v3/smtp/email",
      { "api-key": process.env.BREVO_API_KEY },
      {
        sender: parseFrom(from),
        to: [{ email: mail.to }],
        subject: mail.subject,
        htmlContent: mail.html,
        textContent: mail.text,
      }
    );
    return;
  }

  if (process.env.RESEND_API_KEY) {
    await postJson(
      "https://api.resend.com/emails",
      { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      { from, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }
    );
    return;
  }

  if (process.env.SMTP_HOST) {
    const port = parseInt(process.env.SMTP_PORT || "587", 10);
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    await transporter.sendMail({ from, ...mail });
    return;
  }

  throw new Error("No email provider configured");
}
