import type { EditReview, ReviewRow } from '@/lib/projectionEditReview.ts';

function rowText({ after, before, label }: ReviewRow) {
  return before === null
    ? `${label}: ${after}`
    : `${label}: ${before} to ${after ?? 'none'}`;
}

/** Sums up an applied proposal from Walter's own review, not from the model. */
export function AppliedChanges({ changes }: { changes: EditReview[] }) {
  return (
    <div className="mt-4 rounded-lg border border-main-border p-4">
      <p className="font-semibold">Changes applied</p>
      <ul className="mt-2 list-disc space-y-2 pl-5">
        {changes.map(({ rows, title }, index) => (
          <li className="wrap-anywhere" key={index}>
            {title}
            {rows.some(({ note }) => !note) && (
              <>
                {' '}
                <span className="block text-sm text-base-content/80">
                  {rows
                    .filter(({ note }) => !note)
                    .map(rowText)
                    .join('; ')}
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm">Select Save plan to save them.</p>
    </div>
  );
}
