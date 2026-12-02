import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { ReportStatus } from '../../shared/types';
import { api } from '../lib/api';
import { useToast } from '../context/ToastContext';

interface ReportModalProps {
  open: boolean;
  roomId: string;
  roomName: string;
  onClose: () => void;
  onSubmitted: () => void;
}

const REPORT_OPTIONS: Array<{
  value: ReportStatus;
  label: string;
  helper: string;
}> = [
  {
    value: 'AVAILABLE',
    label: 'Room is available',
    helper: 'Space is currently free and open for study.',
  },
  {
    value: 'OCCUPIED',
    label: 'Room is occupied',
    helper: 'Students or a class are currently using the room.',
  },
  {
    value: 'UNAVAILABLE',
    label: 'Room is temporarily closed',
    helper: 'Door is locked, under maintenance, or restricted.',
  },
  {
    value: 'INCORRECT_INFO',
    label: 'Room information is incorrect',
    helper: 'Wrong capacity, facilities, floor, or room number.',
  },
];

export function ReportModal({
  open,
  roomId,
  roomName,
  onClose,
  onSubmitted,
}: ReportModalProps) {
  const { showToast } = useToast();
  const [reportedStatus, setReportedStatus] =
    useState<ReportStatus>('AVAILABLE');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.submitReport(roomId, {
        reportedStatus,
        comment: comment.trim() || undefined,
      });
      showToast(
        res.consensusApplied
          ? `Report recorded and ${roomName} status updated.`
          : 'Report submitted for verification and admin review.',
        'success',
      );
      setComment('');
      onSubmitted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="report-modal-title"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              Report room status
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {roomName} — reports help keep campus availability accurate.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report modal"
            className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">
              What did you observe?
            </legend>
            {REPORT_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
                  reportedStatus === opt.value
                    ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/20'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <input
                  type="radio"
                  name="reportedStatus"
                  value={opt.value}
                  checked={reportedStatus === opt.value}
                  onChange={() => setReportedStatus(opt.value)}
                  className="mt-0.5 accent-emerald-700"
                />
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {opt.label}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {opt.helper}
                  </div>
                </div>
              </label>
            ))}
          </fieldset>

          <div>
            <label
              htmlFor="report-comment"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Optional note
            </label>
            <textarea
              id="report-comment"
              rows={3}
              maxLength={400}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Add helpful context (e.g., projector cable missing, 4 seats free)..."
              className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Single anonymous reports cannot overwrite verified statuses immediately;
            corroborating reports or administrator review confirm changes.
          </p>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-emerald-700 hover:bg-emerald-800 px-5 py-2 text-sm font-medium text-white transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {busy ? 'Submitting...' : 'Submit report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
