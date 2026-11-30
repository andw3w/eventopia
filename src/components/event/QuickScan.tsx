import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, CheckCircle2, Keyboard, ScanLine, XCircle, Upload } from 'lucide-react';
import type { Registration } from '@/types';
import type { ScanResult } from '@/store/data';
import { useData } from '@/store/data';
import { useCurrentUser } from '@/store/session';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { passUrl } from '@/components/ui/QR';
import { cn, relTime } from '@/lib/utils';
import { scanTicket as apiScanTicket } from '@/lib/staffApi';
import { ScanFlash, flashFor, type ScanFlashState } from '@/components/event/ScanFlash';

const LABEL: Record<ScanResult['status'], string> = {
  success: 'Admitted',
  duplicate: 'Already checked in',
  'wrong-event': 'Pass is for another event',
  'not-approved': 'Not approved',
  'not-confirmed': 'RSVP not confirmed',
  invalid: 'Unrecognised pass',
};

/**
 * Compact check-in scanner used on the attendance page. Accepts a phone's pass QR URL, the legacy
 * `EVENTOPIA|id|code` payload or a typed ticket code. A successful scan marks the guest present.
 */
export function QuickScan({ eventId, onCheckedIn }: { eventId: string; onCheckedIn: () => void }) {
  const me = useCurrentUser();
  const localScan = useData((s) => s.scanTicket);
  const [mode, setMode] = useState<'camera' | 'code'>('camera');
  const [code, setCode] = useState('');
  const [last, setLast] = useState<ScanResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'running' | 'error'>('idle');
  const [cameraError, setCameraError] = useState('');
  const [flash, setFlash] = useState<ScanFlashState | null>(null);
  const [uploading, setUploading] = useState(false);
  const scannerRef = useRef<{ isScanning?: boolean; stop: () => Promise<void> } | null>(null);
  const lastRef = useRef({ text: '', at: 0 });

  const fire = (ok: boolean) => {
    const next = flashFor(ok);
    setFlash(next);
    window.setTimeout(() => setFlash((f) => (f?.id === next.id ? null : f)), 1100);
  };

  const run = useCallback(async (payload: string, method: Registration['checkInMethod']): Promise<ScanResult | null> => {
    if (busy) return null;
    setBusy(true);
    try {
      const remote = await apiScanTicket(payload, eventId, method);
      const result = remote ?? localScan(payload, eventId, method, me?.id ?? '');
      setLast(result);
      if (result.status === 'success') {
        try { navigator.vibrate?.(60); } catch { /* ignore */ }
        onCheckedIn();
      }
      return result;
    } finally { setBusy(false); }
  }, [busy, eventId, localScan, me?.id, onCheckedIn]);

  const stop = useCallback(async () => {
    try { if (scannerRef.current) await scannerRef.current.stop(); } catch { /* ignore */ }
    scannerRef.current = null;
    setCameraState('idle');
  }, []);
  useEffect(() => () => { void stop(); }, [stop]);

  const start = async () => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera needs HTTPS or localhost, and browser permission.');
      setCameraState('error');
      return;
    }
    setCameraError('');
    setCameraState('starting');
    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
      const qr = new Html5Qrcode('quick-qr', {
        verbose: false,
        useBarCodeDetectorIfSupported: false,
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      });
      scannerRef.current = qr;
      await qr.start(
        // html5-qrcode accepts only one key here (facingMode or deviceId).
        // Extra resolution constraints belong in videoConstraints below.
        { facingMode: 'environment' },
        {
          fps: 20,
          videoConstraints: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          qrbox: (width, height) => {
            const shortest = Math.min(width, height);
            const side = Math.min(shortest, Math.max(160, Math.floor(shortest * 0.8)));
            return { width: side, height: side };
          },
        },
        (text) => {
          const now = Date.now();
          if (text === lastRef.current.text && now - lastRef.current.at < 2500) return;
          lastRef.current = { text, at: now };
          void run(text, 'camera').then((r) => fire(!r || r.status === 'success'));
        },
        () => { /* no code in frame */ },
      );
      setCameraState('running');
    } catch (e) {
      setCameraError(e instanceof Error ? e.message : String(e));
      setCameraState('error');
      scannerRef.current = null;
    }
  };

  /** Decode a QR from a saved image — works on devices with no camera. */
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      await stop();
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
      const reader = new Html5Qrcode('quick-upload', { verbose: false, useBarCodeDetectorIfSupported: false, formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE] });
      const text = await reader.scanFile(file, false);
      reader.clear();
      const result = await run(text, 'camera');
      fire(!result || result.status === 'success');
    } catch (e) {
      fire(false);
      setCameraError(e instanceof Error ? e.message : String(e));
      setCameraState('error');
    } finally { setUploading(false); }
  };

  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold"><ScanLine className="h-4 w-4 text-gold dark:text-champagne" />Scan to check in</p>
        <div className="flex rounded-lg border border-line p-0.5">
          {([['camera', Camera, 'Camera'], ['code', Keyboard, 'Code']] as const).map(([v, Icon, label]) => (
            <button key={v} type="button" onClick={() => { void stop(); setMode(v); }} className={cn('flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold', mode === v ? 'bg-forest text-ivory dark:bg-champagne dark:text-forest' : 'text-muted')}>
              <Icon className="h-3.5 w-3.5" />{label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'camera' ? (
        <div className="relative mt-3 aspect-video w-full overflow-hidden rounded-xl bg-forest">
          <div id="quick-qr" className="h-full w-full" />
          <div id="quick-upload" className="hidden" />
          {cameraState !== 'running' && (
            <div className="absolute inset-0 z-[2] flex flex-col items-center justify-center gap-2 px-4 text-center text-ivory">
              {cameraState === 'error' ? <>
                <CameraOff className="h-6 w-6" />
                <p className="text-xs">Couldn’t start the camera</p>
                <p className="max-w-sm text-[0.7rem] text-ivory/70">{cameraError.includes('NotFoundError') ? 'No camera found on this device — upload the QR image or use the code tab.' : cameraError || 'Permission denied or no camera found.'}</p>
                <label className="press flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-ivory/30 px-3 text-xs font-semibold">
                  <Upload className="h-3.5 w-3.5" />{uploading ? 'Reading…' : 'Upload QR image'}
                  <input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
              </> : <p className="text-xs text-ivory/80">Point the camera at a guest’s pass QR.</p>}
            </div>
          )}
          <ScanFlash flash={flash} />
        </div>
      ) : (
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) { void run(code.trim(), 'code'); setCode(''); } }}>
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Ticket code or pass URL" aria-label="Ticket code" className="font-mono" />
          <Button type="submit" disabled={!code.trim() || busy}>Check in</Button>
        </form>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {mode === 'camera' && cameraState === 'running'
          ? <Button variant="secondary" size="sm" onClick={() => void stop()} icon={<CameraOff className="h-3.5 w-3.5" />}>Stop</Button>
          : mode === 'camera' ? <Button size="sm" onClick={() => void start()} loading={cameraState === 'starting'} icon={<Camera className="h-3.5 w-3.5" />}>Start camera</Button> : null}
        <Button variant="ghost" size="sm" onClick={() => window.open('/organizer/scanner', '_self')}>Full scanner</Button>
      </div>

      {last && (
        <div role="status" aria-live="polite" className={cn('mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-sm', last.status === 'success' ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger')} data-testid="quick-scan-result">
          {last.status === 'success' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
          <span className="min-w-0 flex-1 truncate"><span className="font-semibold">{LABEL[last.status]}</span>{last.status !== 'invalid' && last.user ? ` · ${last.user.name}` : last.status === 'invalid' ? ` · ${last.message}` : ''}</span>
          {last.status !== 'invalid' && <a className="shrink-0 font-mono text-[0.7rem] underline" href={passUrl(last.registration.id, last.registration.ticketCode)} target="_blank" rel="noreferrer">RSVP</a>}
        </div>
      )}
    </div>
  );
}
