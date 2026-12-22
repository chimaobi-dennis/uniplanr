import type { EmailAdapter } from "./adapters";
import { EMAIL_FOOTER, copyViolations, interpolate } from "./templates";

/** Account emails (verification, reset...). Separate from the reminder pipeline; sent immediately, never quiet-hour deferred. */
const T: Record<string, { subject: string; body: string; vars: string[] }> = {
  verify_email: { subject: "Verify your email for Uniplanr", body: "Confirm your email address to finish setting up your account:\n\n{{verifyUrl}}\n\nIf you did not create an account you can ignore this message.", vars: ["verifyUrl"] },
  password_reset: { subject: "Reset your Uniplanr password", body: "Use this link to choose a new password:\n\n{{resetUrl}}\n\nIf you did not ask for this you can ignore this message; your password stays the same.", vars: ["resetUrl"] },
  magic_link: { subject: "Your Uniplanr sign-in link", body: "Use this link to sign in:\n\n{{loginUrl}}\n\nIt works once and expires soon. If you did not ask for it, ignore this message.", vars: ["loginUrl"] },
  email_change: { subject: "Confirm your new email address", body: "Confirm your new email address:\n\n{{confirmUrl}}\n\nIf you did not ask for this, ignore this message.", vars: ["confirmUrl"] },
  invite: { subject: "You are invited to Uniplanr", body: "You have been invited. Accept the invitation here:\n\n{{inviteUrl}}", vars: ["inviteUrl"] },
  account_exists: { subject: "You already have a Uniplanr account", body: "Someone tried to create an account with this email address. You already have one, so you can sign in here:\n\n{{loginUrl}}\n\nIf this was not you, no action is needed.", vars: ["loginUrl"] },
  account_deleted: { subject: "Your Uniplanr account was deleted", body: "Your account and personal data were deleted as requested. We are sorry to see you go.", vars: [] },
};
export const TRANSACTIONAL_TEMPLATES = Object.keys(T);

export function renderTransactional(template: string, data: Record<string, string>) {
  const t = T[template];
  if (!t) throw new Error(`unknown transactional template "${template}"`);
  const text = `${interpolate(t.body, data)}\n\n${EMAIL_FOOTER}`;
  const subject = interpolate(t.subject, data);
  if (copyViolations(`${subject}\n${text}`).length) throw new Error(`copy policy violation in "${template}"`);
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = text.split("\n\n").map((p) => `<p>${esc(p).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, "<br>")}</p>`).join("\n");
  return { subject, text, html };
}

/** MailerPort (src/server/ports.ts) over any EmailAdapter. Throws on failure so accounts can surface or retry. */
export function createTransactionalMailer(email: EmailAdapter, idem: () => string = () => crypto.randomUUID()) {
  return {
    async send(msg: { to: string; template: string; data: Record<string, string> }): Promise<void> {
      const r = renderTransactional(msg.template, msg.data);
      const res = await email.send({ to: msg.to, subject: r.subject, text: r.text, html: r.html, idempotencyKey: idem(), tags: [`tx:${msg.template}`] });
      if (!res.ok) throw new Error(`mail not sent (${msg.template}): ${res.error}`);
    },
  };
}
