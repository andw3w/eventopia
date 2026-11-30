import { useMemo } from 'react';
import QRCode from 'qrcode';

/** Pure-SVG QR renderer (offline, synchronous) using the `qrcode` encoder. */
export function QR({ value, size = 160, fg = 'currentColor', bg = 'transparent', className, label, level = 'M' }: { value: string; size?: number; fg?: string; bg?: string; className?: string; label?: string; level?: 'L' | 'M' | 'Q' | 'H' }) {
  const { path, n } = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: level });
    const count = qr.modules.size;
    let d = '';
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (qr.modules.get(x, y)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
    return { path: d, n: count + 4 };
  }, [value, level]);
  return (
    <svg viewBox={`0 0 ${n} ${n}`} width={size} height={size} className={className} role="img" aria-label={label ?? 'QR code'} shapeRendering="crispEdges">
      <rect width={n} height={n} fill={bg} />
      <path d={path} fill={fg} />
    </svg>
  );
}

export const ticketPayload = (regId: string, code: string) => `EVENTOPIA|${regId}|${code}`;

/**
 * What the guest's QR actually encodes. A normal phone camera opens this URL and shows the guest's
 * RSVP/pass on their own device; the door scanner accepts the same URL and checks them in.
 * The optional token is the private RSVP link, so the phone can jump straight to the full page.
 */
export function passUrl(regId: string, code: string, token?: string, source?: string) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://eventopia.app';
  const url = new URL(`/p/${encodeURIComponent(regId)}`, origin);
  url.searchParams.set('c', code);
  if (token) url.searchParams.set('t', token);
  if (source) url.searchParams.set('s', source);
  return url.toString();
}

/** Extract a registration id + code from any payload the scanner may see. */
export function parseTicketPayload(text: string): { id: string | null; code: string } {
  const value = text.trim();
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      const match = url.pathname.match(/\/p\/([^/]+)\/?$/);
      const code = url.searchParams.get('c');
      if (match && code) return { id: decodeURIComponent(match[1]), code: code.toUpperCase() };
    } catch { /* fall through */ }
  }
  const parts = value.split('|');
  if (parts[0] === 'EVENTOPIA' && parts.length >= 3) return { id: parts[1], code: parts[2].toUpperCase() };
  return { id: null, code: value.toUpperCase() };
}
