import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Clock, Copy, FileText, Inbox, Link2, Printer, Send, ShieldCheck } from 'lucide-react';
import { Navbar } from '../components/layout/Navbar';
import { QRCodeSVG } from 'qrcode.react';
import { CustomerRoomCode, RoomEntry } from '../components/station/OperatorRoom';
import { PagePreview } from '../components/jobs/PagePreview';
import { ReceiptDownload, ReceiptSearch } from '../components/station/ReceiptSearch';
import { StationStats } from '../components/station/StationStats';
import { StationRail } from '../components/layout/StationRail';
import { Link, useLocation } from 'react-router-dom';
import { API_BASE_URL } from '../services/api';
import './WorkspacePage.css';

interface Job {
  id: string;
  filename: string;
  roomId: string;
  position: number;
  ownRoom: boolean;
  status: string;
  pages: number;
  selected: number;
  sheets: number;
  copies: number;
  range: string;
  orientation: string;
  color: string;
  duplex: string;
  expiresAt: string | null;
  roomExpiresAt: string | null;
  purged: boolean;
  code: string | null;
  receiptId: string | null;
  received: boolean;
  printedHere: boolean;
  claimed: boolean;
  canPreview: boolean;
}

function randomKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
}

// Resolves the 32-hex workspace token from URL hash (`#room=`), sessionStorage, or generates a new one.
function workspaceKey() {
  const linked = new URLSearchParams(location.hash.slice(1)).get('room');
  if (linked && /^[a-f0-9]{32}$/.test(linked)) return linked;
  const previous = sessionStorage.getItem('printshield-room');
  if (previous && /^[a-f0-9]{32}$/.test(previous)) return previous;
  return randomKey();
}

async function workspaceRequest<T>(headers: Record<string, string>, path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(API_BASE_URL + '/workspace/jobs' + path, {
    ...options, headers: { ...options.headers, ...headers }, cache: 'no-store',
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(typeof data.detail === 'string' ? data.detail : 'The request failed. Check the file and print settings.');
  }
  return response.json();
}

const EXPIRY_PRESETS = [
  { minutes: 5, label: '5 min' },
  { minutes: 15, label: '15 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hour' },
] as const;

// Human-readable display labels for backend job lifecycle states.
const statusLabels: Record<string, string> = {
  WAITING: 'Waiting in room', PENDING: 'Ready to print', SUBMITTING: 'Sending to printer', PRINTING: 'At the printer',
  DEMO_PRINTING: 'Printing in progress (demo)', DEMO_COMPLETED: 'Demo complete',
  PRINTED: 'Printed', PRINT_FAILED: 'Print failed', EXPIRED: 'Expired', UNCONFIRMED: 'Check printer',
};

function formatRemaining(ms: number) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function groupRooms(jobs: Job[]) {
  const rooms = new Map<string, Job[]>();
  for (const job of jobs) {
    const files = rooms.get(job.roomId);
    if (files) files.push(job);
    else rooms.set(job.roomId, [job]);
  }
  for (const files of rooms.values()) files.sort((a, b) => a.position - b.position);
  return rooms;
}

export function WorkspacePage() {
  const { pathname, search } = useLocation();
  const isAudit = pathname === '/audit';
  const isOperator = pathname === '/operator';
  const fileInput = useRef<HTMLInputElement>(null);
  const [room] = useState(workspaceKey);
  const [headers] = useState(() => {
    const result: Record<string, string> = { 'X-Print-Workspace': room };
    if (!isOperator && !isAudit) {
      // The workspace link can be shared. Keep guest preview access private to this tab.
      const key = sessionStorage.getItem('ps-preview-key') || randomKey();
      sessionStorage.setItem('ps-preview-key', key);
      result['X-Print-Preview-Key'] = key;
    }
    return result;
  });
  useEffect(() => {
    if (new URLSearchParams(search).get('focus') === 'upload') fileInput.current?.focus();
    else if (new URLSearchParams(search).get('focus') === 'room') document.getElementById('operator-room-code')?.focus();
    else window.scrollTo(0, 0);
  }, [pathname, search]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [activeRoom, setActiveRoom] = useState(() => sessionStorage.getItem('ps-open-job') || '');
  const receivedJobs = jobs.filter(job => job.received);
  const rooms = groupRooms(isOperator ? receivedJobs : jobs);
  const shownJobs = isOperator ? rooms.get(activeRoom) || [] : isAudit ? jobs : Array.from(rooms.values()).flat();
  const openRooms = Array.from(rooms.values()).filter(files => files.some(job => job.ownRoom &&
    ['WAITING', 'PENDING', 'SUBMITTING', 'PRINTING', 'DEMO_PRINTING'].includes(job.status) &&
    (!job.roomExpiresAt || Date.parse(job.roomExpiresAt) > now)));
  const [targetRoom, setTargetRoom] = useState<string | null>(null);
  const uploadRoom = targetRoom === null ? openRooms[0]?.[0].roomId || '' :
    openRooms.some(([head]) => head.roomId === targetRoom) ? targetRoom : '';
  const activeUploadRoom = openRooms.find(([head]) => head.roomId === uploadRoom);
  const selectedRoomDeadline = activeUploadRoom?.[0]?.roomExpiresAt || activeUploadRoom?.[0]?.expiresAt || null;
  const [printerConfigured, setPrinterConfigured] = useState<boolean>();
  const [connected, setConnected] = useState<boolean>();
  const [sending, setSending] = useState(false);
  const [printing, setPrinting] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [expiryChoice, setExpiryChoice] = useState<number | 'custom' | null>(null);
  const [customMinutes, setCustomMinutes] = useState('');
  const parsedCustom = /^\d+$/.test(customMinutes.trim()) ? Number(customMinutes.trim()) : NaN;
  const validCustom = Number.isInteger(parsedCustom) && parsedCustom >= 1 && parsedCustom <= 1440;
  const selectedExpiryMinutes = expiryChoice === 'custom' ? (validCustom ? parsedCustom : null) : expiryChoice;
  const requestId = useRef('');
  const [share, setShare] = useState(false);
  const [copied, setCopied] = useState(false);
  const generation = useRef(0);
  const shareUrl = new URL('/workspace#room=' + room, location.origin).href;

  // Fetch latest workspace jobs; `generation` discards out-of-order responses from slower requests.
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    try {
      const data = await workspaceRequest<{ jobs: Job[]; printerConfigured: boolean }>(headers, '');
      if (current !== generation.current) return;
      setJobs(data.jobs);
      setPrinterConfigured(data.printerConfigured);
      setConnected(true);
    } catch {
      if (current === generation.current) setConnected(false);
    }
  }, [headers]);

  useEffect(() => {
    const hasCountdown = jobs.some(job =>
      ['WAITING', 'PENDING', 'PRINTING', 'DEMO_PRINTING'].includes(job.status) ||
      (job.expiresAt && Date.parse(job.expiresAt) > Date.now()));
    if (!hasCountdown) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [jobs]);

  // Persist room key and poll the backend every 2 seconds for job status, print progress, and expiry updates.
  useEffect(() => {
    sessionStorage.setItem('printshield-room', room);
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await refresh();
      if (active) timer = setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      active = false;
      generation.current++;
      clearTimeout(timer);
    };
  }, [room, refresh]);

  // Upload a PDF and its print settings into the shared workspace queue.
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!files.length || sending) return;
    if (!uploadRoom && selectedExpiryMinutes === null) {
      setError('Choose how long this room should stay open (1 to 1440 minutes).');
      return;
    }
    const form = event.currentTarget;
    const body = new FormData(form);
    if (uploadRoom) body.set('room_id', uploadRoom);
    else body.set('expiry_minutes', String(selectedExpiryMinutes));
    requestId.current ||= randomKey();
    body.set('request_id', requestId.current);
    setSending(true);
    setError('');
    setMessage('');
    try {
      const job = await workspaceRequest<Job>(headers, '', { method: 'POST', body });
      setMessage(files.length === 1 ? job.filename + ' was added to the room.' : files.length + ' PDFs were added to the same room.');
      setJobs(previous => previous.some(item => item.id === job.id) ? previous : [job, ...previous]);
      setTargetRoom(job.roomId);
      form.reset();
      setFiles([]);
      setExpiryChoice(null);
      setCustomMinutes('');
      requestId.current = '';
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the file.');
    } finally {
      setSending(false);
    }
  }

  function selectRoom(id: string) {
    setActiveRoom(id);
    sessionStorage.setItem('ps-open-job', id);
  }

  // Redeem a customer's 6-digit room code on the operator kiosk to claim and inspect that job.
  async function openRoom(code: string) {
    const result = await workspaceRequest<{roomId:string}>(headers, '/open-room', {method:'POST',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify({code})});
    selectRoom(result.roomId);
    setMessage('Room opened. Print the files in the order shown below.');
    setError('');
    await refresh();
  }

  // Trigger single-use print release on the station printer (or demo mode countdown when unconfigured).
  async function print(job: Job) {
    setPrinting(ids => [...ids, job.id]);
    setError('');
    setMessage('');
    try {
      const released = await workspaceRequest<Job>(headers, '/' + job.id + '/print', { method: 'POST' });
      setJobs(rows => rows.map(row => row.id === released.id ? released : row));
      if (released.status !== 'DEMO_PRINTING') setMessage(job.filename + ' was accepted by the printer.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not release the job.');
    } finally {
      await refresh();
      setPrinting(ids => ids.filter(id => id !== job.id));
    }
  }

  return <div className="workspace">
    <Navbar />
    <div className={isOperator || isAudit ? 'station-shell' : ''}>
    {(isOperator || isAudit) && <StationRail current={isAudit ? 'history' : 'queue'}/>}
    <main className="ws-width ws-main">
      {(isOperator || isAudit) && <><div className="station-banner"><div className="station-orb"/><div><p className="station-label">Operator terminal</p><h1>{isAudit ? 'Printing history' : 'Station operator kiosk'}</h1>
        <p>{isAudit ? 'Release activity and expiry records for this workspace.' : 'Receive a document, check its settings, and release it to print.'}</p></div><span className="station-live">{connected ? 'Connected' : 'Connecting'}</span></div>
        <StationStats jobs={isOperator ? receivedJobs : jobs} history={isAudit}/></>}
      <div className="ws-heading"><div>
        {!isOperator && !isAudit && <><p className="ps-kicker">Shared print workspace</p><h1>Customer dashboard</h1></>}
      </div><button className="ws-secondary" onClick={() => { setShare(!share); setCopied(false); }} aria-expanded={share}>
        <Link2 size={16} /> Share workspace
      </button></div>
      <p className="ws-intro">{isAudit ? 'Review job settings, expiry, and cleanup for this workspace. Completed jobs include a signed receipt.'
        : isOperator ? 'Review incoming jobs and release them to the station printer. Open a room with the customer code.'
        : 'Choose one or more PDFs and give the operator one room code. Each file prints in the order shown in the queue.'}</p>
      {share && !isOperator && !isAudit && <div className="ws-share">
        <QRCodeSVG className="ws-qr" value={shareUrl} size={140} marginSize={3} title="Scan to join this print workspace" />
        <label htmlFor="room-link">Scan or copy the workspace link</label>
        <div><input id="room-link" readOnly value={shareUrl} onFocus={e => e.target.select()} />
          <button className="ws-secondary" onClick={async () => {
            try { await navigator.clipboard.writeText(shareUrl); setCopied(true); }
            catch { const input = document.getElementById('room-link') as HTMLInputElement; input.focus(); input.select(); }
          }}><Copy size={15} />{copied ? 'Copied' : 'Copy link'}</button></div>
      </div>}
      {connected === false && <p className="ws-alert" role="alert">Connection lost. Reconnecting to the print service…</p>}
      {printerConfigured === false && !isAudit && <p className="ws-notice">Demo mode · {isOperator ? 'Select Print to simulate a 1-minute print for that file; the room stays open until its expiry time.' : 'Each printed file completes and purges 1 minute after Print starts; your room stays open until its expiry time.'}</p>}
      {error && <p className="ws-alert" role="alert">{error}</p>}
      {message && <p className="ws-notice" role="status">{message}</p>}
      <div className={'ws-grid' + (isAudit ? ' ws-audit' : isOperator ? ' ws-operator' : '')}>
        {!isAudit && !isOperator && <section className="ws-panel upload-panel">
          <h2><Send size={19} /> Send PDFs</h2>
          <form onSubmit={send} onChange={() => { requestId.current = ''; }}><fieldset disabled={sending}>
            <label className="ws-file"><FileText size={26} /><span>{files.length ? files.length + (files.length === 1 ? ' PDF selected' : ' PDFs selected') : 'Choose PDFs'}</span>
              <small>{files.length ? 'Choose different files' : 'Select one or more files'}</small>
              <input ref={fileInput} type="file" name="file" multiple accept=".pdf,application/pdf" required aria-label="Choose PDFs" onChange={e => setFiles(Array.from(e.target.files || []))} />
            </label>
            {files.length > 0 && <ol className="ws-selected-files">{files.map((file, index) => <li key={index}>{file.name}</li>)}</ol>}
            {openRooms.length > 0 && <label className="room-picker">Send to<select value={uploadRoom} onChange={e => setTargetRoom(e.target.value)}>
              <option value="">New room</option>
              {openRooms.map(([head]) => <option key={head.roomId} value={head.roomId}>Room with {head.filename} ({head.roomId.slice(-6)})</option>)}
            </select></label>}
            <div className="ws-fields">
              <label>Pages<input name="page_range" placeholder="All pages" maxLength={128} /></label>
              <label>Copies<input type="number" name="copies" defaultValue="1" min="1" max="50" required /></label>
              <label>Orientation<select name="orientation"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
              <label>Color<select name="color"><option value="black_and_white">Black and white</option><option value="color">Color</option></select></label>
              <label>Sides<select name="duplex"><option value="single_sided">Single-sided</option><option value="double_sided">Double-sided</option></select></label>
              <label>Paper<input readOnly value="A4" /></label>
            </div>
            {!uploadRoom ? <div className="ws-expiry-box">
              <div className="ws-expiry-head">
                <label id="room-expiry-label"><Clock size={14} /> Room expiry time (required)</label>
                <small className="ws-hint">Set your comfortable time limit based on the files to print.</small>
              </div>
              <div className="ws-expiry-presets" role="group" aria-labelledby="room-expiry-label">
                {EXPIRY_PRESETS.map(preset => (
                  <button
                    key={preset.minutes}
                    type="button"
                    className={expiryChoice === preset.minutes ? 'ws-primary' : 'ws-secondary'}
                    aria-pressed={expiryChoice === preset.minutes}
                    onClick={() => { setExpiryChoice(preset.minutes); requestId.current = ''; }}
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  className={expiryChoice === 'custom' ? 'ws-primary' : 'ws-secondary'}
                  aria-pressed={expiryChoice === 'custom'}
                  onClick={() => { setExpiryChoice('custom'); requestId.current = ''; }}
                >
                  Custom
                </button>
              </div>
              {expiryChoice === 'custom' && (
                <label className="ws-expiry-custom">
                  Custom time (minutes, 1–1440)
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    step={1}
                    required
                    inputMode="numeric"
                    placeholder="e.g. 20"
                    value={customMinutes}
                    onChange={e => { setCustomMinutes(e.target.value); requestId.current = ''; }}
                  />
                </label>
              )}
              <p className="ws-hint">
                {selectedExpiryMinutes !== null
                  ? `This room and all its unprinted files will expire ${selectedExpiryMinutes} ${selectedExpiryMinutes === 1 ? 'minute' : 'minutes'} after creation.`
                  : expiryChoice === 'custom' && customMinutes.trim() !== ''
                    ? 'Enter a whole number between 1 and 1440 minutes (up to 24 hours).'
                    : 'Choose a preset or enter custom minutes to continue.'}
              </p>
            </div> : <p className="ws-hint ws-expiry-active">Adding to existing room{selectedRoomDeadline ? ` · expires at ${new Date(selectedRoomDeadline).toLocaleTimeString()}` : ''}.</p>}
            <p className="ws-hint">Settings apply to every selected PDF. For different settings, send files to the same room separately. Leave Pages blank to print all pages.</p>
            <button className="ws-primary ws-send" disabled={!files.length || sending || connected === false || (!uploadRoom && selectedExpiryMinutes === null)}><Send size={16} />{sending ? 'Sending…' : 'Send to queue'}</button>
          </fieldset></form>
        </section>}
        <section className="ws-panel queue-panel"><h2><Printer size={20} /> {isAudit ? 'Job history' : isOperator ? 'Incoming print jobs' : 'Shared queue'}</h2>
          {isAudit && <ReceiptSearch/>}
          {isOperator && <><RoomEntry open={openRoom}/>
            {rooms.size > 0 && <label className="room-picker">Opened rooms<select value={shownJobs.length ? activeRoom : ''} onChange={e => {selectRoom(e.target.value); setMessage('');}}>
              <option value="">Select an opened room</option>
              {Array.from(rooms.values(), files => <option value={files[0].roomId} key={files[0].roomId}>{files[0].filename} · {files.length} {files.length === 1 ? 'file' : 'files'} ({files[0].roomId.slice(-6)})</option>)}</select></label>}</>}
          {shownJobs.length === 0 ? <div className="ws-empty"><Inbox size={32} /><h3>{connected === undefined ? 'Connecting…' : connected ? isOperator ? 'Open a room to see its files' : 'The queue is empty' : 'Queue unavailable'}</h3>
            {connected && <p>{isOperator ? 'Enter the code from the customer dashboard above.' : 'Your uploaded files and room code appear here.'}</p>}</div> :
            <ul className="ws-jobs">{shownJobs.map(job => {
              const expires = job.expiresAt ? Date.parse(job.expiresAt) : 0;
              const roomExpires = job.roomExpiresAt ? Date.parse(job.roomExpiresAt) : expires;
              const ready = job.status === 'PENDING' && expires > now && (!job.roomExpiresAt || roomExpires > now);
              const status = (job.status === 'PENDING' && !ready) || (job.status === 'WAITING' && job.roomExpiresAt && roomExpires <= now)
                ? 'EXPIRED'
                : job.status;
              const roomSize = rooms.get(job.roomId)?.length || 1;
              return <li key={job.id}><div className="ws-job-head"><h3>{!isAudit && roomSize > 1 && <small>File {job.position} of {roomSize} · </small>}{job.filename}</h3>
                <span className={'ws-status ws-' + status.toLowerCase()}>{statusLabels[status] || status}{status !== 'EXPIRED' && job.purged ? ' · File expired' : ''}</span></div>
                <p>{job.selected} of {job.pages} pages · {job.copies} {job.copies === 1 ? 'copy' : 'copies'} · {job.sheets} {job.sheets === 1 ? 'sheet' : 'sheets'}</p>
                <p>A4 · {job.orientation} · {job.color === 'color' ? 'color' : 'black and white'} · {job.duplex === 'double_sided' ? 'double-sided' : 'single-sided'}</p>
                {job.range !== 'all' && <p>Page range: {job.range}</p>}
                {!isOperator && !isAudit && (ready || status === 'WAITING') && job.canPreview && <PagePreview headers={headers} job={job}/>}
                {ready && !isOperator && !isAudit && job.code && <CustomerRoomCode code={job.code}/>}
                {ready && !isOperator && !isAudit && job.code && <details className="job-ticket"><summary>Show QR</summary>
                  <QRCodeSVG value={new URL('/operator#ticket=' + job.code, location.origin).href} size={124} marginSize={3} title="Print room QR"/><strong>{job.code.slice(0,3)}-{job.code.slice(3)}</strong><small>Scan once to open this room and its files.</small></details>}
                {job.claimed && ready && <p>Received and ready for release</p>}
                {status === 'DEMO_PRINTING' && <p role="status">Demo print finishes in {formatRemaining(expires - now)} (this file purges after printing){job.roomExpiresAt ? ` · Room expires in ${formatRemaining(roomExpires - now)} (at ${new Date(roomExpires).toLocaleTimeString()})` : ''}</p>}
                {status === 'PRINTING' && job.roomExpiresAt && <p role="status">Printing in progress · Room expires in {formatRemaining(roomExpires - now)} (at {new Date(roomExpires).toLocaleTimeString()})</p>}
                {status === 'DEMO_COMPLETED' && !job.receiptId && <p role="status">Finalizing cleanup and receipt…</p>}
                {job.receiptId && <div className="receipt-notice"><p>{job.purged ? 'File expired. The station copy and key were removed.' : expires > now ? 'Operator access locked. File expires in ' + formatRemaining(expires - now) + '.' : 'Access expired. Checking cleanup...'}</p><Link to={'/receipt/' + job.receiptId}>View signed receipt &rarr;</Link>
                  <p>Receipt code <code style={{userSelect:'all',overflowWrap:'anywhere'}}>{job.receiptId}</code></p>
                  <ReceiptDownload code={job.receiptId}/></div>}
                {isAudit && <p className="ws-audit-id">Job {job.id} · {job.purged ? 'File and key removed' : 'Cleanup pending'}</p>}
                {status === 'WAITING' && !isAudit && job.roomExpiresAt && <div className="ws-job-foot"><small>Queued · room expires in {formatRemaining(roomExpires - now)} (at {new Date(roomExpires).toLocaleTimeString()})</small></div>}
                {ready && !isAudit && <div className="ws-job-foot"><small>{job.roomExpiresAt ? `Room expires in ${formatRemaining(roomExpires - now)} (at ${new Date(roomExpires).toLocaleTimeString()})` : `Available for ${formatRemaining(expires - now)} · until ${new Date(expires).toLocaleTimeString()}`}</small>
                  {isOperator && <button disabled={!connected || printing.includes(job.id)} title={printerConfigured === false ? 'Start a one-minute demo print' : undefined} className="ws-primary" onClick={() => print(job)}><Printer size={15} />{printing.includes(job.id) ? 'Sending…' : 'Print'}</button>}</div>}
              </li>;
            })}</ul>}
          <p className="ws-retention"><ShieldCheck size={17} /> Files expire after printing or when their time limit runs out.</p>
        </section>
      </div>
    </main></div>
  </div>;
}
