import type { DbEvent } from '../types';

type InvitationEmailKind = 'invitation' | 'reminder' | 'link_resent';

export interface InvitationEmailData {
  event: Pick<DbEvent, 'title' | 'tagline' | 'poster' | 'date' | 'start_time' | 'end_time' | 'category' | 'organizer_name'>;
  guestName: string;
  venue: string;
  pass: string;
  reference: string;
  expiresAt: string;
  link: string;
  kind: InvitationEmailKind;
  direct: boolean;
  messageBody?: string;
  credentials?: { username: string; password: string };
}

interface InlineAttachment {
  filename: string;
  content: Buffer;
  cid: string;
  contentType: string;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!);

function utcDate(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

function formatDate(date: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(utcDate(date));
}

function formatTime(value: string) {
  const [hours, minutes] = value.split(':').map(Number);
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(1970, 0, 1, hours, minutes)));
}

function inlinePoster(poster: string | null): { src: string | null; attachments: InlineAttachment[] } {
  const match = poster?.match(/^data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (!match) return { src: null, attachments: [] };

  const base64 = match[2].replace(/\s/g, '');
  if (base64.length > 5_600_000) return { src: null, attachments: [] };

  const subtype = match[1].toLowerCase();
  const contentType = `image/${subtype === 'jpg' ? 'jpeg' : subtype}`;
  const extension = subtype === 'jpeg' || subtype === 'jpg' ? 'jpg' : subtype;
  const cid = 'event-poster@eventopia';
  return {
    src: `cid:${cid}`,
    attachments: [{
      filename: `event-poster.${extension}`,
      content: Buffer.from(base64, 'base64'),
      cid,
      contentType,
    }],
  };
}

function infoRow(label: string, value: string) {
  return `<td width="50%" valign="top" style="padding:6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e1da;border-radius:12px;"><tr><td style="padding:12px 14px;font-family:Arial,sans-serif;"><div style="font-size:10px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:#8a7762;">${escapeHtml(label)}</div><div style="padding-top:5px;font-size:14px;line-height:20px;font-weight:bold;color:#262521;">${escapeHtml(value)}</div></td></tr></table></td>`;
}

export function renderInvitationEmail(input: InvitationEmailData): { html: string; attachments: InlineAttachment[] } {
  const poster = inlinePoster(input.event.poster);
  const firstName = input.guestName.trim().split(/\s+/)[0] || 'there';
  const date = formatDate(input.event.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const dateNumber = formatDate(input.event.date, { day: 'numeric' });
  const dateMonth = formatDate(input.event.date, { month: 'long', year: 'numeric' }).toUpperCase();
  const time = `${formatTime(input.event.start_time)} &ndash; ${formatTime(input.event.end_time)}`;
  const expiry = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(input.expiresAt));
  const defaultIntro = input.kind === 'reminder'
    ? 'A gentle reminder to reply to this invitation.'
    : input.kind === 'link_resent'
      ? 'Here is your refreshed private RSVP invitation.'
      : `${escapeHtml(input.event.organizer_name)} requests the pleasure of your company.`;
  const customMessage = (input.messageBody ?? '')
    .split(input.link).join('')
    .replace(/^\s*(?:hi|hello|dear)\s+[^,\r\n]+,\s*/i, '')
    .replace(/\s*(?:confirm here:?\s*|please confirm your place at .+|here is a fresh rsvp link for .+)\s*$/i, '')
    .trim();
  const intro = customMessage
    ? escapeHtml(customMessage).replace(/\r?\n/g, '<br>')
    : defaultIntro;
  const image = poster.src
    ? `<img src="${poster.src}" width="560" alt="${escapeHtml(input.event.title)} event poster" style="display:block;width:100%;max-width:560px;height:auto;border:0;">`
    : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#17221e"><tr><td height="190" align="center" style="height:190px;padding:24px;color:#f0d7a8;font-family:Georgia,serif;"><div style="font-family:Arial,sans-serif;font-size:11px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:#f7f3ed;">${escapeHtml(input.event.category)}</div><div style="padding-top:12px;font-size:58px;line-height:1;">${escapeHtml(dateNumber)}</div><div style="padding-top:8px;font-family:Arial,sans-serif;font-size:11px;font-weight:bold;letter-spacing:2px;">${escapeHtml(dateMonth)}</div></td></tr></table>`;
  const tagline = input.event.tagline
    ? `<p style="margin:8px 0 0;font-family:Georgia,serif;font-size:16px;line-height:24px;font-style:italic;color:#8a6e4b;">${escapeHtml(input.event.tagline)}</p>`
    : '';
  const safeLink = escapeHtml(input.link);
  const credentialsBlock = input.credentials
    ? `<tr><td style="padding:20px 22px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e1da;border-radius:12px;background:#faf5ee;"><tr><td style="padding:12px 14px;font-family:Arial,sans-serif;"><div style="font-size:10px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:#8a7762;">Your Eventopia account</div><div style="padding-top:6px;font-size:13px;line-height:21px;color:#262521;">Username: <strong>${escapeHtml(input.credentials.username)}</strong><br>Temporary password: <strong style="font-family:monospace;">${escapeHtml(input.credentials.password)}</strong><br><span style="color:#77716b;">Open your RSVP link below to replace this temporary password with one of your own.</span></div></td></tr></table></td></tr>`
    : '';

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><title>Your Eventopia invitation</title></head>
<body style="margin:0;padding:0;background:#f3f0ec;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your personal RSVP invitation for ${escapeHtml(input.event.title)}.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f3f0ec" style="width:100%;background:#f3f0ec;">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#fffdfb;border:1px solid #e8e1da;border-radius:18px;overflow:hidden;">
        <tr><td style="padding:18px 24px;border-bottom:1px solid #eee8e2;font-family:Georgia,serif;font-size:15px;font-weight:bold;letter-spacing:3px;color:#242521;">&#10022; EVENTOPIA</td></tr>
        <tr><td>${image}</td></tr>
        <tr><td align="center" style="padding:30px 28px 8px;font-family:Arial,sans-serif;font-size:10px;font-weight:bold;letter-spacing:3px;text-transform:uppercase;color:#927a60;">${input.direct ? 'A personal invitation' : 'Your application was accepted'}</td></tr>
        <tr><td align="center" style="padding:4px 28px 0;font-family:Georgia,serif;font-size:18px;line-height:28px;color:#77716b;">Dear ${escapeHtml(firstName)},</td></tr>
        <tr><td align="center" style="padding:6px 28px 0;font-family:Arial,sans-serif;font-size:14px;line-height:22px;color:#77716b;">${intro}</td></tr>
        <tr><td align="center" style="padding:16px 28px 0;font-family:Georgia,serif;font-size:34px;line-height:40px;color:#262521;">${escapeHtml(input.event.title)}</td></tr>
        ${tagline ? `<tr><td align="center" style="padding:0 28px;">${tagline}</td></tr>` : ''}
        <tr><td style="padding:24px 22px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${infoRow('Date', date)}${infoRow('Time', time)}</tr><tr>${infoRow('Venue', input.venue)}${infoRow('Your pass', input.pass)}</tr></table></td></tr>
        <tr><td align="center" style="padding:24px 24px 0;font-family:Arial,sans-serif;font-size:13px;line-height:21px;color:#77716b;">Kindly reply by <strong style="color:#262521;">${escapeHtml(expiry)}</strong><br>Reference <strong style="color:#262521;">${escapeHtml(input.reference)}</strong></td></tr>
        ${credentialsBlock}
        <tr><td align="center" style="padding:20px 24px 0;"><a href="${safeLink}" style="display:inline-block;padding:14px 26px;border-radius:28px;background:#ead4ad;color:#28261f;text-decoration:none;font-family:Arial,sans-serif;font-size:14px;font-weight:bold;">View invitation &amp; RSVP</a></td></tr>
        <tr><td align="center" style="padding:14px 24px 28px;font-family:Arial,sans-serif;font-size:12px;line-height:19px;color:#77716b;">Open the invitation to accept or decline.<br>If the button doesn’t work, use this link:<br><a href="${safeLink}" style="color:#426b62;word-break:break-all;">${safeLink}</a></td></tr>
      </table>
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;"><tr><td align="center" style="padding:16px 20px;font-family:Arial,sans-serif;font-size:11px;line-height:17px;color:#8b8580;">Sent by Eventopia for ${escapeHtml(input.event.organizer_name)}.<br>This invitation is private to ${escapeHtml(input.guestName)}.</td></tr></table>
    </td></tr>
  </table>
</body>
</html>`;

  return { html, attachments: poster.attachments };
}
