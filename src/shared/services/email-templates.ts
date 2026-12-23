const BRAND = '#7c3aed';
const BRAND_DARK = '#5b21b6';
const GOLD = '#f5b83d';
const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#e6e1f0';
const PAGE_BG = '#f4f1fb';
const LOGO_CID = 'spatryx-logo';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface EmailShellOptions {
  appName: string;
  preheader?: string;
  eyebrow?: string;
  title: string;
  bodyHtml: string;
  footerNote?: string;
}

export function renderEmailShell(options: EmailShellOptions): string {
  const { appName, preheader = '', eyebrow = '', title, bodyHtml, footerNote = '' } = options;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background:${PAGE_BG};font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${INK};">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAGE_BG};padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:20px;overflow:hidden;box-shadow:0 24px 60px -40px rgba(43,20,90,0.45);">
            <tr>
              <td style="background:linear-gradient(135deg,#8b5cf6 0%,${BRAND} 55%,${BRAND_DARK} 100%);padding:26px 32px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="width:112px;vertical-align:middle;">
                      <table role="presentation" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:10px;">
                        <tr>
                          <td style="padding:8px 10px;line-height:0;">
                            <img src="cid:${LOGO_CID}" width="75" height="30" alt="${escapeHtml(appName)}" style="display:block;border:0;outline:none;text-decoration:none;width:75px;height:30px;" />
                          </td>
                        </tr>
                      </table>
                    </td>
                    <td style="padding-left:14px;vertical-align:middle;">
                      <div style="font-size:18px;font-weight:700;letter-spacing:-0.2px;color:#ffffff;">${escapeHtml(appName)}</div>
                      <div style="font-size:11.5px;letter-spacing:1.6px;text-transform:uppercase;color:rgba(255,255,255,0.72);padding-top:2px;">Marketplace platform</div>
                    </td>
                    <td align="right" style="vertical-align:middle;">
                      <div style="height:4px;width:56px;border-radius:999px;background:${GOLD};"></div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:34px 32px 10px 32px;">
                ${eyebrow ? `<div style="font-size:11.5px;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;color:${BRAND};">${escapeHtml(eyebrow)}</div>` : ''}
                <h1 style="margin:10px 0 0 0;font-size:25px;line-height:1.25;letter-spacing:-0.5px;color:${INK};font-weight:700;">${escapeHtml(title)}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:14px 32px 30px 32px;font-size:14.5px;line-height:1.65;color:${MUTED};">
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px;">
                <div style="height:1px;background:${LINE};"></div>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 30px 32px;font-size:12px;line-height:1.6;color:#94a3b8;">
                ${footerNote ? `<p style="margin:0 0 8px 0;">${escapeHtml(footerNote)}</p>` : ''}
                <p style="margin:0;">This is an automated message from ${escapeHtml(appName)}. Please do not reply to this email.</p>
                <p style="margin:6px 0 0 0;">&copy; ${new Date().getFullYear()} ${escapeHtml(appName)}. All rights reserved.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildOtpEmail(input: {
  appName: string;
  code: string;
  expiresMinutes: number;
  context?: 'admin' | 'account';
}): { subject: string; html: string; text: string } {
  const { appName, code, expiresMinutes, context = 'account' } = input;
  const subject = `Your ${appName} verification code`;
  const intro =
    context === 'admin'
      ? 'Use the code below to finish signing in to the admin console.'
      : 'Use the code below to continue verifying your account.';

  const html = renderEmailShell({
    appName,
    preheader: `Your ${appName} verification code is ${code}.`,
    eyebrow: context === 'admin' ? 'Admin security check' : 'Account security',
    title: 'Your verification code',
    bodyHtml: `
      <p style="margin:0 0 18px 0;">${escapeHtml(intro)}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px 0;">
        <tr>
          <td align="center" style="background:#f7f2ff;border:1px dashed #cdb6f5;border-radius:14px;padding:22px 12px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:${BRAND_DARK};padding-bottom:8px;">Verification code</div>
            <div style="font-size:38px;line-height:1;font-weight:700;letter-spacing:12px;color:${BRAND_DARK};font-family:'Courier New',Consolas,monospace;padding-left:12px;">${escapeHtml(code)}</div>
          </td>
        </tr>
      </table>
      <p style="margin:0 0 18px 0;font-size:13.5px;">This code expires in <strong style="color:${INK};">${expiresMinutes} minute${expiresMinutes === 1 ? '' : 's'}</strong>.</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0;">
        <tr>
          <td style="background:#fff8e6;border:1px solid #f7e0a3;border-radius:12px;padding:14px 16px;font-size:12.5px;line-height:1.6;color:#8a6412;">
            <strong style="color:#6b4e0c;">Security notice:</strong> if you did not request this code, someone may be trying to access your account. Do not share this code with anyone.
          </td>
        </tr>
      </table>
    `,
    footerNote: 'Never share your verification code. Spatryx staff will never ask for it.',
  });

  const text = `${intro}\n\nYour verification code is ${code}. It expires in ${expiresMinutes} minute${expiresMinutes === 1 ? '' : 's'}.\n\nNever share this code with anyone. If you did not request it, ignore this email.`;

  return { subject, html, text };
}

export function buildActionEmail(input: {
  appName: string;
  title: string;
  intro: string;
  actionLabel: string;
  actionUrl: string;
  footnote?: string;
  footerNote?: string;
  preheader?: string;
}): { html: string; text: string } {
  const { appName, title, intro, actionLabel, actionUrl, footnote, footerNote, preheader } = input;

  const html = renderEmailShell({
    appName,
    preheader: preheader ?? intro,
    eyebrow: 'Action required',
    title,
    bodyHtml: `
      <p style="margin:0 0 22px 0;">${escapeHtml(intro)}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px 0;">
        <tr>
          <td align="center" style="border-radius:12px;background:${BRAND};">
            <a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${escapeHtml(actionLabel)}</a>
          </td>
        </tr>
      </table>
      ${footnote ? `<p style="margin:0;font-size:12.5px;line-height:1.6;color:#94a3b8;">${escapeHtml(footnote)}</p>` : ''}
    `,
    footerNote: footerNote ?? 'If you did not request this action, you can safely ignore this email.',
  });

  const text = `${intro}\n\n${actionLabel}: ${actionUrl}\n\n${footnote ?? ''}`;
  return { html, text };
}
