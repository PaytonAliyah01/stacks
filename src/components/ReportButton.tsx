import { useState } from 'react';
import { REASONS, reportItem, type ReportKind, type ReportReason } from '../lib/reports';

const WHAT: Record<ReportKind, string> = { post: 'this post', profile: 'this profile', club: 'this club' };

/** A quiet "Report" link that opens a short form in place. */
export function ReportButton({ kind, id, className = 'link small muted' }: Readonly<{ kind: ReportKind; id: string; className?: string }>) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>('hurtful');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  if (done) return <span className="muted small report-done" role="status">Thanks. It’s been sent to the people who run Stacks.</span>;
  if (!open)
    return (
      <button type="button" className={className} onClick={() => setOpen(true)}>
        Report
      </button>
    );
  return (
    <form
      className="report-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          await reportItem(kind, id, reason, note);
          setDone(true);
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <fieldset>
        <legend>What’s wrong with {WHAT[kind]}?</legend>
        {REASONS.map((r) => (
          <label key={r.v} className="report-reason">
            <input type="radio" name={`report-${kind}-${id}`} checked={reason === r.v} onChange={() => setReason(r.v)} /> {r.label}
          </label>
        ))}
      </fieldset>
      <textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything to add? (optional)" aria-label="Anything to add" />
      {error && <p className="danger-text small">{error}</p>}
      <p className="muted small">They won’t be told who reported them.</p>
      <div className="account-actions">
        <button className="btn danger small-btn" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
        <button className="link small" type="button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}
