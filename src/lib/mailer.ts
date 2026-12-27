
import type { SendMailOptions } from "nodemailer";

type MailInput = {
  to: string;
  subject: string;
  html: string;
};

type SmtpConfig = {
  host: string;
  user: string;
  pass: string;
  from: string;
  port: number;
};

type MailTransport = {
  sendMail: (opts: SendMailOptions) => Promise<{ messageId?: string }>;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let transportPromise: Promise<MailTransport> | undefined;
let transportCacheKey: string | undefined;

const BRAND = {
  name: "SMM Panel",
  primary: "#635BFF",
  background: "#F4F6FB",
  surface: "#FFFFFF",
  text: "#172033",
  muted: "#667085",
  border: "#E8EBF2",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[char];
  });
}

function safeLink(value: string): string {
  const url = new URL(value);

  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error("Invalid email action URL.");
  }

  return escapeHtml(url.toString());
}

function getSupportEmail(): string | undefined {
  const email = process.env.SUPPORT_EMAIL?.trim();
  return email && EMAIL_PATTERN.test(email) ? email : undefined;
}

export function getSmtpConfig(): SmtpConfig | { error: string } {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM?.trim();
  const port = Number(process.env.SMTP_PORT ?? 587);

  if (!host || !user || !pass) {
    return { error: "SMTP_HOST, SMTP_USER, and SMTP_PASS must be configured." };
  }
  if (!from) return { error: "SMTP_FROM must be configured with a Brevo-verified sender email address." };
  if (!EMAIL_PATTERN.test(from)) return { error: "SMTP_FROM must be a valid sender email address." };
  if (![465, 587].includes(port)) return { error: "SMTP_PORT must be either 465 or 587." };

  return { host, user, pass, from, port };
}

function emailLayout(options: {
  preheader: string;
  heading: string;
  greeting: string;
  message: string;
  buttonText: string;
  link: string;
  expiry?: string;
  securityNote: string;
}): string {
  const supportEmail = getSupportEmail();

  const preheader = escapeHtml(options.preheader);
  const heading = escapeHtml(options.heading);
  const greeting = escapeHtml(options.greeting);
  const message = escapeHtml(options.message);
  const buttonText = escapeHtml(options.buttonText);
  const actionUrl = safeLink(options.link);
  const expiry = options.expiry
    ? escapeHtml(options.expiry)
    : "";
  const securityNote = escapeHtml(options.securityNote);

  const supportSection = supportEmail
    ? `<p style="margin:12px 0 0;font-size:13px;color:${BRAND.muted};">
         Need help?
         <a href="mailto:${escapeHtml(supportEmail)}"
            style="color:${BRAND.primary};text-decoration:none;">
           Contact support
         </a>
       </p>`
    : "";

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${heading}</title>
</head>

<body style="
  margin:0;
  padding:0;
  background:${BRAND.background};
  font-family:Arial,Helvetica,sans-serif;
  color:${BRAND.text};
">

  <div style="
    display:none;
    max-height:0;
    overflow:hidden;
    opacity:0;
    color:transparent;
  ">
    ${preheader}
  </div>

  <table role="presentation" width="100%" cellspacing="0"
    cellpadding="0" border="0"
    style="background:${BRAND.background};">
    <tr>
      <td align="center" style="padding:40px 16px;">

        <table role="presentation" width="100%" cellspacing="0"
          cellpadding="0" border="0"
          style="
            max-width:560px;
            background:${BRAND.surface};
            border:1px solid ${BRAND.border};
            border-radius:14px;
            overflow:hidden;
          ">

          <!-- Brand header -->
          <tr>
            <td style="padding:28px 32px;border-bottom:1px solid ${BRAND.border};">
              <table role="presentation" width="100%">
                <tr>
                  <td align="left">
                    <span style="
                      font-size:22px;
                      font-weight:700;
                      letter-spacing:-0.5px;
                      color:${BRAND.text};
                    ">
                      SMM <span style="color:${BRAND.primary};">Panel</span>
                    </span>
                  </td>
                  <td align="right">
                    <span style="
                      font-size:11px;
                      font-weight:600;
                      color:${BRAND.muted};
                      letter-spacing:1px;
                      text-transform:uppercase;
                    ">
                      ACCOUNT SERVICES
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main content -->
          <tr>
            <td style="padding:36px 32px 28px;">

              <div style="
                display:inline-block;
                padding:7px 11px;
                background:#F0EFFF;
                color:${BRAND.primary};
                border-radius:6px;
                font-size:11px;
                font-weight:700;
                letter-spacing:0.5px;
                margin-bottom:20px;
              ">
                ACCOUNT NOTIFICATION
              </div>

              <h1 style="
                margin:0 0 18px;
                font-size:25px;
                line-height:1.3;
                font-weight:700;
                color:${BRAND.text};
              ">
                ${heading}
              </h1>

              <p style="
                margin:0 0 14px;
                font-size:15px;
                line-height:1.7;
                color:${BRAND.text};
              ">
                ${greeting}
              </p>

              <p style="
                margin:0 0 24px;
                font-size:14px;
                line-height:1.8;
                color:${BRAND.muted};
              ">
                ${message}
              </p>

              <!-- Action button -->
              <table role="presentation" cellspacing="0"
                cellpadding="0" border="0"
                style="margin:0 0 24px;">
                <tr>
                  <td align="center"
                    bgcolor="${BRAND.primary}"
                    style="border-radius:8px;">
                    <a href="${actionUrl}"
                      target="_blank"
                      style="
                        display:inline-block;
                        padding:14px 26px;
                        font-size:14px;
                        font-weight:700;
                        color:#FFFFFF;
                        text-decoration:none;
                        border-radius:8px;
                      ">
                      ${buttonText}
                    </a>
                  </td>
                </tr>
              </table>

              ${expiry ? `
                <p style="
                  margin:0 0 22px;
                  font-size:13px;
                  line-height:1.6;
                  color:${BRAND.muted};
                ">
                  <strong style="color:${BRAND.text};">Important:</strong>
                  ${expiry}
                </p>
              ` : ""}

              <!-- Fallback link -->
              <div style="
                padding:18px;
                background:#F8F9FC;
                border:1px solid ${BRAND.border};
                border-radius:8px;
              ">
                <p style="
                  margin:0 0 8px;
                  font-size:12px;
                  font-weight:600;
                  color:${BRAND.text};
                ">
                  Button not working?
                </p>

                <p style="
                  margin:0;
                  font-size:12px;
                  line-height:1.7;
                  color:${BRAND.muted};
                  word-break:break-all;
                ">
                  Copy and paste this link into your browser:
                  <br>
                  <a href="${actionUrl}"
                    style="color:${BRAND.primary};">
                    ${actionUrl}
                  </a>
                </p>
              </div>

              <!-- Security notice -->
              <p style="
                margin:24px 0 0;
                font-size:13px;
                line-height:1.7;
                color:${BRAND.muted};
              ">
                <strong style="color:${BRAND.text};">Security notice:</strong>
                ${securityNote}
              </p>

              ${supportSection}

            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="
              padding:22px 32px;
              background:#FAFBFD;
              border-top:1px solid ${BRAND.border};
            ">
              <p style="
                margin:0 0 7px;
                font-size:12px;
                font-weight:600;
                color:${BRAND.text};
              ">
                ${BRAND.name}
              </p>

              <p style="
                margin:0;
                font-size:11px;
                line-height:1.7;
                color:${BRAND.muted};
              ">
                This is an automated email. Please do not reply directly
                to this message.
              </p>

              <p style="
                margin:12px 0 0;
                font-size:11px;
                color:${BRAND.muted};
              ">
                &copy; ${new Date().getFullYear()} ${BRAND.name}.
                All rights reserved.
              </p>
            </td>
          </tr>

        </table>

      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function smtpTransportOptions(
  host: string,
  user: string,
  pass: string,
  port: number,
) {
  return {
    host,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  };
}

function isSmtpConfig(config: SmtpConfig | { error: string }): config is SmtpConfig {
  return "host" in config;
}

async function getTransport(config: SmtpConfig): Promise<MailTransport> {
  // Module scope is reused by warm serverless instances. The key prevents a
  // stale transport if an environment is changed in a long-lived process.
  const cacheKey = `${config.host}:${config.port}:${config.user}:${config.from}`;
  if (!transportPromise || transportCacheKey !== cacheKey) {
    transportCacheKey = cacheKey;
    transportPromise = (async () => {
      const specifier = "nodemailer";
      const mod = (await import(specifier).catch(() => null)) as {
        createTransport?: (opts: Record<string, unknown>) => MailTransport;
      } | null;
      if (!mod?.createTransport) throw new Error("nodemailer_unavailable");
      return mod.createTransport(
        smtpTransportOptions(config.host, config.user, config.pass, config.port),
      );
    })();
  }

  try {
    return await transportPromise;
  } catch (error) {
    transportPromise = undefined;
    transportCacheKey = undefined;
    throw error;
  }
}

function mailErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return "unknown_failure";
  if (error.message === "nodemailer_unavailable") return error.message;
  const candidate = error as Error & { code?: unknown; responseCode?: unknown };
  if (typeof candidate.code === "string") return candidate.code;
  if (typeof candidate.responseCode === "number") return `smtp_${candidate.responseCode}`;
  return "transport_failure";
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h1|h2|tr)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function sendEmail({
  to,
  subject,
  html,
}: MailInput) {
  const config = getSmtpConfig();
  if (!isSmtpConfig(config)) {
    console.error("[mail:error] configuration", { reason: config.error });
    return { delivered: false as const };
  }

  try {
    const transporter = await getTransport(config);

    const supportEmail = getSupportEmail();

    const result = await transporter.sendMail({
      from: {
        name: BRAND.name,
        address: config.from,
      },
      to,
      subject,
      html,
      text: htmlToText(html),
      ...(supportEmail ? { replyTo: supportEmail } : {}),
    });

    console.info("[mail:accepted]", {
      messageId: result.messageId,
    });

    return {
      delivered: true as const,
      messageId: result.messageId,
    };
  } catch (error) {
    // Do not log provider responses: they can include recipient/action URLs.
    console.error("[mail:error] transport", { code: mailErrorCode(error) });
    return { delivered: false as const };
  }
}

// Password reset email
export function resetPasswordEmail(name: string, link: string) {
  return emailLayout({
    preheader: "Reset your SMM Panel account password securely.",
    heading: "Reset your password",
    greeting: `Hello ${name},`,
    message:
      "We received a request to reset the password associated with your SMM Panel account. Click the button below to choose a new password.",
    buttonText: "Reset Password",
    link,
    expiry:
      "This password reset link expires in 60 minutes. For your security, it can only be used once.",
    securityNote:
      "If you did not request a password reset, you can safely ignore this email. Your current password will remain unchanged.",
  });
}

// Email verification email
export function verifyEmailEmail(name: string, link: string) {
  return emailLayout({
    preheader: "Confirm your email address to activate your SMM Panel account.",
    heading: "Verify your email address",
    greeting: `Welcome to SMM Panel, ${name}!`,
    message:
      "Thank you for creating an account with us. Please verify your email address to confirm your account and access the available panel features.",
    buttonText: "Verify Email Address",
    link,
    expiry:
      "Please complete email verification before this link expires, according to the validity configured by your application.",
    securityNote:
      "If you did not create an SMM Panel account, you can ignore this email. No further action is required.",
  });
}
