import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Download, Search } from 'lucide-react';
import { API_BASE_URL } from '../../services/api';

export function ReceiptDownload({code}: {code: string}) {
  return <a className="ws-secondary receipt-download" download={code + '.pdf'}
    href={API_BASE_URL + '/receipts/' + encodeURIComponent(code) + '/pdf'}>
    <Download size={15}/>Download receipt (PDF)
  </a>;
}

type Match = {receipt_id: string; original_filename: string};

export function ReceiptSearch() {
  const [code, setCode] = useState('');
  const [match, setMatch] = useState<Match | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function search(event: FormEvent) {
    event.preventDefault();
    const term = code.trim();
    setMatch(null);
    if (!/^RCPT-[\w-]+$/i.test(term)) {
      setMessage('Enter the full receipt code starting with RCPT-.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(API_BASE_URL + '/receipts/' + encodeURIComponent(term), {cache:'no-store'});
      if (!response.ok) throw new Error(response.status === 404 ? 'No receipt matches that code.' : 'Receipt search is unavailable. Try again.');
      setMatch(await response.json());
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="operator-entry"><form onSubmit={search}>
    <label htmlFor="history-code">Search history by receipt code</label>
    <div className="scan-actions"><input id="history-code" type="search" required maxLength={64} placeholder="RCPT-…"
      value={code} disabled={busy} onChange={e => {setCode(e.target.value); setMatch(null); setMessage('');}}/>
      <button className="ws-primary" disabled={busy}><Search size={15}/>{busy ? 'Searching…' : 'Search history'}</button></div>
  </form><div aria-live="polite">{message && <p>{message}</p>}{match && <div className="receipt-notice">
    <strong>{match.original_filename}</strong><p><Link to={'/receipt/' + match.receipt_id}>View receipt</Link>
    <ReceiptDownload code={match.receipt_id}/></p></div>}</div></section>;
}
