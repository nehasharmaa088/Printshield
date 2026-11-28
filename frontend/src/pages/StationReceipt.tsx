import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Fingerprint, ShieldCheck } from 'lucide-react';
import { Navbar } from '../components/layout/Navbar';
import { ReceiptDownload } from '../components/station/ReceiptSearch';
import { StationRail } from '../components/layout/StationRail';
import { ShieldLogo } from '../components/common/ShieldLogo';
import { API_BASE_URL } from '../services/api';

type Receipt = {receipt_id:string; original_filename:string; job_id:string; document_hash:string; station_id:string;
  upload_timestamp:string; qr_redemption_timestamp?:string; print_submission_status:string;
  server_cleanup_status:string; created_at:string; canonical_data:string;
  job_parameters:{total_pages:number; copies:number; total_sheets:number; total_cost:number; color_mode:string}};
const when = (s?: string) => s ? new Date(/Z$|[+-]\d\d:\d\d$/.test(s) ? s : s + 'Z').toLocaleString() : '—';
export function StationReceipt() {
  const {receiptId} = useParams();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true; let timer: ReturnType<typeof setTimeout>;
    setReceipt(null); setError('');
    async function read() {
      try {
        const res = await fetch(API_BASE_URL + '/receipts/' + encodeURIComponent(receiptId || ''), {cache:'no-store'});
        if (!res.ok) throw new Error(res.status === 404 ? 'Receipt not found.' : 'Could not connect to the receipt service.');
        const data: Receipt = await res.json(); if (!live) return;
        setReceipt(data); setError('');
        if (data.server_cleanup_status === 'COMPLETED' && data.print_submission_status !== 'PRINT_SUBMITTED') return;
      } catch (err) { if (!live) return; setError((err as Error).message); }
      timer = setTimeout(read, 2000);
    }
    void read(); return () => {live = false; clearTimeout(timer);};
  }, [receiptId]);
  const details = receipt ? JSON.parse(receipt.canonical_data) : {};
  const demo = receipt?.print_submission_status === 'DEMO_COMPLETED';
  const clean = receipt?.server_cleanup_status === 'COMPLETED';
  return <div className="workspace"><Navbar/><div className="station-shell"><StationRail current="receipt"/>
    <main className="receipt-main"><div className="receipt-tools"><Link to="/customer"><ArrowLeft size={15}/>Dashboard</Link>
    {receipt && <Link className="ws-secondary" to={'/verify-receipt?receiptId=' + receipt.receipt_id}><ShieldCheck size={16}/>Verify signature &amp; integrity</Link>}</div>
    {error && <p role="alert" className="ws-alert">{error}</p>}
    {receipt ? <article className="certificate"><div className="certificate-top"><ShieldLogo size="md"/><span className="station-live"><Fingerprint size={14}/> Digitally signed</span></div>
    <p className="station-label">Print station record</p><h1>{demo ? 'Demo print receipt' : 'Print receipt'}</h1>
    <div className="cert-pair"><div><small>Issuing terminal</small><strong>{receipt.station_id}</strong></div><div><small>Receipt code</small><strong>{receipt.receipt_id}</strong></div></div>
    <div className="cert-checks">{[['Document integrity','Verified'],['Print status',demo ? 'Demo completed' : receipt.print_submission_status === 'PRINT_SUCCESS' ? 'Printer confirmed' : receipt.print_submission_status === 'PRINT_SUBMITTED' ? 'Submitted' : receipt.print_submission_status],['Server cleanup', clean ? 'Completed' : receipt.server_cleanup_status],['Operator access','Locked']].map(([key,value]) => <div key={key}><small>{key}</small><strong>{value}</strong></div>)}</div>
    <p className="station-label">Audit milestones &amp; document identity</p><h2>{receipt.original_filename}</h2>
    <p>{receipt.job_parameters.total_pages} pages · {receipt.job_parameters.copies} copies · {details.orientation} · {receipt.job_parameters.color_mode.replace(/_/g,' ')}</p>
    <dl className="cert-timeline">{[['Uploaded',when(receipt.upload_timestamp)],['QR / code received',when(receipt.qr_redemption_timestamp)],[demo ? 'Demo started' : 'Printer accepted',when(details.submitted_at)],['File expiry',when(details.expires_at)],['Server cleanup',details.cleaned_at ? when(details.cleaned_at) : 'Pending']].map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <p className="receipt-notice" aria-live="polite">{clean ? 'File expired. The station removed the document and its key.' : 'Operator access is locked. ' + (Date.parse(details.expires_at) > Date.now() ? 'The file expires in ' + Math.ceil((Date.parse(details.expires_at)-Date.now())/1000) + ' seconds.' : 'Waiting for cleanup confirmation.')}</p>
    <div className="cert-total"><strong>PrintShield total</strong><strong>{receipt.job_parameters.total_cost === 0 ? 'Free' : '$' + receipt.job_parameters.total_cost.toFixed(2)}</strong></div>
    <p>Find this receipt later by entering its code in <Link to="/audit" className="underline">Printing history</Link>.</p>
    <ReceiptDownload code={receipt.receipt_id}/><small>Document SHA-256</small><code>{receipt.document_hash}</code></article> : !error && <p>Loading receipt…</p>}</main></div></div>;
}
