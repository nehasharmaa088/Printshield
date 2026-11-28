import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, X } from 'lucide-react';
import { API_BASE_URL } from '../../services/api';

interface PreviewProps {
  headers: Record<string, string>;
  job: { id: string; filename: string; pages: number; expiresAt: string | null };
}

export function PagePreview({ headers, job }: PreviewProps) {
  const [opened, setOpened] = useState(false);
  const [page, setPage] = useState(1);
  const [image, setImage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    let objectUrl = '';
    const timer = job.expiresAt ? window.setTimeout(() => setOpened(false), Math.max(0, Date.parse(job.expiresAt) - Date.now())) : undefined;

    async function loadPage() {
      try {
        const url = API_BASE_URL + '/workspace/jobs/' + encodeURIComponent(job.id) + '/preview?page=' + page;
        const response = await fetch(url, { headers, cache: 'no-store', signal: controller.signal });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(typeof data.detail === 'string' ? data.detail : 'Could not load this page.');
        }
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setImage(objectUrl);
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Could not load this page.');
      }
    }

    void loadPage();
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [headers, job.id, job.expiresAt, opened, page]);

  function showPage(number: number) {
    setImage('');
    setError('');
    setPage(number);
  }

  return <div className="job-preview">
    <button type="button" className="ws-secondary" aria-expanded={opened} onClick={() => {
      showPage(1);
      setOpened(!opened);
    }}>
      {opened ? <X size={16}/> : <Eye size={16}/>}
      {opened ? 'Close preview' : 'Preview PDF'}
    </button>
    {opened && <div className="preview-sheet">
      <div className="preview-controls">
        <button type="button" className="ws-secondary" disabled={page === 1} aria-label="Previous page" onClick={() => showPage(page - 1)}>
          <ChevronLeft size={16}/>
        </button>
        <span>Page {page} of {job.pages}</span>
        <button type="button" className="ws-secondary" disabled={page >= job.pages} aria-label="Next page" onClick={() => showPage(page + 1)}>
          <ChevronRight size={16}/>
        </button>
      </div>
      {error ? <p role="alert">{error}</p> : image ? <img alt={job.filename + ', page ' + page} src={image}/> : <p role="status">Loading preview…</p>}
    </div>}
  </div>;
}
