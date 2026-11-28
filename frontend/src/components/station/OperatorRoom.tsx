import { useEffect, useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, Copy, DoorOpen, Eye, X } from 'lucide-react';
import { API_BASE_URL } from '../../services/api';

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

async function jobFile(workspace:string, id:string, path:string, signal?:AbortSignal) {
  const result = await fetch(API_BASE_URL + '/workspace/jobs/' + encodeURIComponent(id) + path,
    {headers:{'X-Print-Workspace':workspace},cache:'no-store',signal});
  if (!result.ok) {
    const detail = await result.json().catch(() => ({}));
    throw new Error(detail.detail || 'Could not load this file.');
  }
  return result.blob();
}

export function PagePreview({workspace,job}: {workspace:string;job:{id:string;filename:string;pages:number;expiresAt:string}}) {
  const [opened, setOpened] = useState(false);
  const [page, setPage] = useState(1);
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    let objectUrl = '';
    setImage(''); setError('');
    const timer = window.setTimeout(() => setOpened(false), Math.max(0, Date.parse(job.expiresAt) - Date.now()));
    jobFile(workspace,job.id,'/preview?page=' + page,controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob); setImage(objectUrl);
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => {clearTimeout(timer); controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl);};
  }, [workspace,job.id,job.expiresAt,opened,page]);
  return <div className="job-preview"><button type="button" className="ws-secondary" aria-expanded={opened} onClick={() => {setImage(''); setOpened(!opened);}}>
    {opened ? <X size={16}/> : <Eye size={16}/>}{opened ? 'Close preview' : 'Preview PDF'}</button>
    {opened && <div className="preview-sheet"><div className="preview-controls"><button className="ws-secondary" disabled={page === 1} aria-label="Previous page" onClick={() => {setImage('');setPage(page-1);}}><ChevronLeft size={16}/></button>
    <span>Page {page} of {job.pages}</span><button className="ws-secondary" disabled={page >= job.pages} aria-label="Next page" onClick={() => {setImage('');setPage(page+1);}}><ChevronRight size={16}/></button></div>
    {error ? <p role="alert">{error}</p> : image ? <img alt={job.filename + ', page ' + page} src={image}/> : <p role="status">Loading preview…</p>}</div>}</div>;
}

