import { useState, type FormEvent } from 'react';
import { Copy, DoorOpen } from 'lucide-react';

export function CustomerRoomCode({code}: {code:string}) {
  const [notice, setNotice] = useState('');
  async function copy() {
    try { await navigator.clipboard.writeText(code); setNotice('Copied'); }
    catch { setNotice('Select the digits to copy them.'); }
  }
  return <div className="customer-room"><div><small>Operator room code</small><strong>{code.slice(0,3)} {code.slice(3)}</strong></div>
    <button type="button" className="ws-secondary" onClick={copy} aria-label="Copy room code"><Copy size={15}/>Copy</button>
    <p role="status">{notice || 'Paste this code into Incoming print jobs at the operator kiosk.'}</p></div>;
}

export function RoomEntry({open}: {open: (code:string) => Promise<void>}) {
  const [input, setInput] = useState(() => new URLSearchParams(location.hash.slice(1)).get('ticket') || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const code = input.replace(/[\s-]/g, '');
    if (!/^\d{6}$/.test(code)) { setError('Enter the six digits shown on the customer dashboard.'); return; }
    setError(''); setBusy(true);
    try { await open(code); setInput(''); } catch (e) { setError((e as Error).message); } finally {setBusy(false);}
  }
  return <form className="operator-entry" onSubmit={submit}><label htmlFor="operator-room-code">Customer room code</label>
    <div><input id="operator-room-code" required inputMode="numeric" autoComplete="off" placeholder="000 000" value={input} maxLength={16} onChange={e => setInput(e.target.value)}/>
    <button className="ws-primary" disabled={busy}><DoorOpen size={17}/>{busy ? 'Opening…' : 'Open room'}</button></div>
    {error && <p role="alert" className="ws-alert">{error}</p>}</form>;
}
