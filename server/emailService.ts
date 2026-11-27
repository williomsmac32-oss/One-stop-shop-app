import nodemailer from 'nodemailer';

export type EmailProviderKind = 'resend' | 'sendgrid' | 'smtp';

export interface EmailProviderStatus {
  configured: boolean;
  provider: EmailProviderKind | null;
  fromEmail: string;
  missingVariables: string[];
}

export interface SendOtpEmailPayload {
  toEmail: string;
  fullName: string;
  code: string;
  expiresMinutes: number;
}

export type EmailTransportFn = (payload: SendOtpEmailPayload) => Promise<{
  provider: string;
  messageId?: string;
}>;

export class EmailProviderNotConfiguredError extends Error {
  code = 'EMAIL_PROVIDER_NOT_CONFIGURED';
  missingVariables: string[];

  constructor(missingVariables: string[]) {
    super(
      'External email delivery service is not configured. Add RESEND_API_KEY, SENDGRID_API_KEY, or SMTP credentials (SMTP_HOST, SMTP_USER, SMTP_PASS) in your environment secrets.'
    );
    this.name = 'EmailProviderNotConfiguredError';
    this.missingVariables = missingVariables;
  }
}

export function getEmailProviderStatus(): EmailProviderStatus {
  const explicitFromEmail =
    (process.env.OTP_FROM_EMAIL || '').trim() ||
    (process.env.SMTP_USER || '').trim();
  const fromEmail = explicitFromEmail || 'no-reply@campusmarket.local';

  if ((process.env.RESEND_API_KEY || '').trim()) {
    return {
      configured: true,
      provider: 'resend',
      fromEmail: explicitFromEmail || 'CAMPUS MARKET <onboarding@resend.dev>',
      missingVariables: [],
    };
  }

  if ((process.env.SENDGRID_API_KEY || '').trim()) {
    return {
      configured: true,
      provider: 'sendgrid',
      fromEmail,
      missingVariables: [],
    };
  }

  if (
    (process.env.SMTP_HOST || '').trim() &&
    (process.env.SMTP_USER || '').trim() &&
    (process.env.SMTP_PASS || '').trim()
  ) {
    return {
      configured: true,
      provider: 'smtp',
      fromEmail,
      missingVariables: [],
    };
  }

  return {
    configured: false,
    provider: null,
    fromEmail,
    missingVariables: [
      'RESEND_API_KEY (recommended) or SENDGRID_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS',
      'OTP_FROM_EMAIL',
    ],
  };
}

function buildOtpEmailContent(payload: SendOtpEmailPayload): {
  subject: string;
  text: string;
  html: string;
} {
  const safeName = payload.fullName.trim() || 'Campus Seller';
  const subject = `${payload.code} is your CAMPUS MARKET seller verification code`;
  const text = [
    `Hello ${safeName},`,
    '',
    `Use this 6-digit verification code to verify your email address for CAMPUS MARKET (Powered by FUOTUOKE) seller registration:`,
    '',
    `Verification Code: ${payload.code}`,
    '',
    `This code expires in ${payload.expiresMinutes} minutes. Do not share this code with anyone.`,
    '',
    'If you did not request seller registration, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #0f172a; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px;">
      <div style="margin-bottom: 16px;">
        <span style="display: inline-block; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; color: #15803d; text-transform: uppercase;">CAMPUS MARKET &middot; Powered by FUOTUOKE</span>
      </div>
      <h1 style="font-size: 20px; margin: 0 0 12px; color: #0f172a;">Verify your seller email address</h1>
      <p style="font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 20px;">
        Hello ${safeName.replace(/[<>&"']/g, '')}, enter the 6-digit verification code below to confirm ownership of your email address and proceed to the ₦2,000 monthly seller subscription payment step.
      </p>
      <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 20px;">
        <div style="font-size: 11px; font-weight: 600; color: #15803d; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 6px;">Email Verification Code</div>
        <div style="font-family: 'Courier New', monospace; font-size: 32px; font-weight: 800; letter-spacing: 0.22em; color: #14532d;">${payload.code}</div>
      </div>
      <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin: 0;">
        This code expires in <strong>${payload.expiresMinutes} minutes</strong>. Never share your verification code with anyone.
      </p>
    </div>
  `.trim();

  return { subject, text, html };
}

export async function sendSellerOtpEmail(
  payload: SendOtpEmailPayload,
  customTransport?: EmailTransportFn
): Promise<{ provider: string; messageId?: string }> {
  if (customTransport) {
    return customTransport(payload);
  }

  const status = getEmailProviderStatus();
  if (!status.configured || !status.provider) {
    throw new EmailProviderNotConfiguredError(status.missingVariables);
  }

  const content = buildOtpEmailContent(payload);

  if (status.provider === 'resend') {
    const apiKey = (process.env.RESEND_API_KEY || '').trim();
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: status.fromEmail,
        to: [payload.toEmail],
        subject: content.subject,
        text: content.text,
        html: content.html,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Resend delivery failed (${res.status}): ${errBody || res.statusText}`);
    }

    const result = (await res.json()) as { id?: string };
    return { provider: 'resend', messageId: result.id };
  }

  if (status.provider === 'sendgrid') {
    const apiKey = (process.env.SENDGRID_API_KEY || '').trim();
    const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: payload.toEmail }] }],
        from: { email: status.fromEmail, name: 'CAMPUS MARKET' },
        subject: content.subject,
        content: [
          { type: 'text/plain', value: content.text },
          { type: 'text/html', value: content.html },
        ],
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`SendGrid delivery failed (${res.status}): ${errBody || res.statusText}`);
    }

    return {
      provider: 'sendgrid',
      messageId: res.headers.get('x-message-id') || undefined,
    };
  }

  // SMTP via Nodemailer
  const port = Number(process.env.SMTP_PORT || 587);
  const secure =
    process.env.SMTP_SECURE === 'true' || port === 465;

  const transporter = nodemailer.createTransport({
    host: (process.env.SMTP_HOST || '').trim(),
    port,
    secure,
    auth: {
      user: (process.env.SMTP_USER || '').trim(),
      pass: (process.env.SMTP_PASS || '').trim(),
    },
  });

  const info = await transporter.sendMail({
    from: `"CAMPUS MARKET" <${status.fromEmail}>`,
    to: payload.toEmail,
    subject: content.subject,
    text: content.text,
    html: content.html,
  });

  return { provider: 'smtp', messageId: info.messageId };
}
