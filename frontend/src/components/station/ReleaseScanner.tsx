import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, KeyRound, ScanLine } from 'lucide-react';

function parseTicket(value: string) {
  let raw = value.trim();
  if (raw.startsWith('printshield:')) raw = raw.slice('printshield:'.length);
  else if (raw.includes('#')) {
    const url = new URL(raw);
    if (url.origin !== location.origin || url.pathname !== '/operator') throw new Error('Choose a PrintShield job QR from this station.');
    raw = new URLSearchParams(url.hash.slice(1)).get('ticket') || '';
  }
  raw = raw.replace(/[- ]/g, '');
  if (!/^\d{6}$/.test(raw)) throw new Error('Enter the six digits shown beside the customer QR.');
  return raw;
}
function decode(source: CanvasImageSource, width: number, height: number) {
  const scale = Math.min(1, 800 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(frame.data, frame.width, frame.height)?.data;
}
export function ReleaseScanner({receive}: {receive: (code: string) => Promise<void>}) {
  const [code, setCode] = useState(() => new URLSearchParams(location.hash.slice(1)).get('ticket') || '');
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval>;
    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access needs HTTPS or localhost. Choose a QR image or enter the code.');
        stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}, audio: false});
        if (cancelled || !video.current) { stream.getTracks().forEach(track => track.stop()); return; }
        video.current.srcObject = stream;
        await video.current.play();
        if (cancelled) return;
        timer = setInterval(() => {
          const el = video.current;
          if (!el?.videoWidth) return;
          const result = decode(el, el.videoWidth, el.videoHeight);
          if (result) {
            try { setCode(parseTicket(result)); setNote('QR read. Select Receive file to claim it.'); }
            catch (e) { setNote((e as Error).message); }
            setActive(false);
          }
        }, 240);
      } catch (e) { if (!cancelled) {setNote((e as Error).message); setActive(false);} }
    }
    void start();
    return () => { cancelled = true; clearInterval(timer); stream?.getTracks().forEach(track => track.stop()); };
  }, [active]);
  return <section id="scanner" className="ws-panel release-scanner"><h2><ScanLine size={20}/>Station release scanner</h2>
    <p>Scan the sender’s QR or enter their one-time code.</p>
    <form onSubmit={async e => {e.preventDefault(); setBusy(true); setNote('');
      try { await receive(parseTicket(code)); setCode(''); setNote('File received. Review its settings in the queue.'); }
      catch (err) { setNote((err as Error).message); } finally {setBusy(false);}
    }}><label>One-time code<input value={code} onChange={e => setCode(e.target.value)} placeholder="000-000" inputMode="numeric" autoComplete="off" required/></label>
    <button className="ws-primary" disabled={busy}><KeyRound size={15}/>{busy ? 'Receiving…' : 'Receive file'}</button></form>
    <div className="scan-actions"><button className="ws-secondary" onClick={() => {setNote(''); setActive(!active);}}><Camera size={15}/>{active ? 'Stop camera' : 'Scan QR'}</button>
    <label className="qr-image">Choose QR image<input type="file" accept="image/*" onChange={async e => {
      const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
      const url = URL.createObjectURL(file);
      try { const img = new Image(); img.src = url; await img.decode();
        const raw = decode(img, img.naturalWidth, img.naturalHeight);
        if (!raw) throw new Error('No QR found. Try a clearer image or enter the code.');
        setCode(parseTicket(raw)); setNote('QR read. Select Receive file to claim it.');
      } catch (err) {setNote((err as Error).message);} finally {URL.revokeObjectURL(url);}
    }}/></label></div>
    {active && <video ref={video} muted playsInline aria-label="QR scanner camera"/>}
    {note && <p role="status">{note}</p>}</section>;
}
