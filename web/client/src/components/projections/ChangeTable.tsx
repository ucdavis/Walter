import type { ReactNode } from 'react';

export interface ChangeRow {
  action?: ReactNode;
  after: string | null;
  before: string | null;
  label: string;
  /** Links or buttons shown beside the label. */
  labelActions?: ReactNode;
  note?: string;
}

/** One look for every before and after comparison in a projection. */
export function ChangeTable({
  afterHeading,
  beforeHeading,
  label,
  regionLabel = `${label} comparison`,
  rowHeading = label,
  rows,
}: {
  afterHeading: string;
  /** Omit to hide the before column, such as for something new. */
  beforeHeading?: string;
  label: string;
  regionLabel?: string;
  rowHeading?: string;
  rows: ChangeRow[];
}) {
  if (!rows.length) {
    return null;
  }
  const hasActions = rows.some(({ action }) => action);
  return (
    <div
      aria-label={regionLabel}
      className="overflow-x-auto rounded-lg border border-main-border"
      role="region"
      tabIndex={0}
    >
      <table aria-label={label} className="table w-full min-w-md tabular-nums">
        <thead className="bg-base-200 text-base-content/85">
          <tr>
            <th className="w-1/2" scope="col">
              {rowHeading}
            </th>
            {beforeHeading && (
              <th className="text-right" scope="col">
                {beforeHeading}
              </th>
            )}
            <th className="text-right" scope="col">
              {afterHeading}
            </th>
            {hasActions && (
              <th scope="col">
                <span className="sr-only">Action</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              className="border-b border-main-border last:border-b-0"
              key={index}
            >
              <th className="font-normal wrap-anywhere" scope="row">
                {row.labelActions ? (
                  <span className="flex flex-wrap items-center gap-x-1">
                    {row.label}
                    {row.labelActions}
                  </span>
                ) : (
                  row.label
                )}
                {row.note && (
                  <span className="mt-0.5 block text-sm text-base-content/70">
                    {row.note}
                  </span>
                )}
              </th>
              {beforeHeading && (
                <td className="text-right whitespace-nowrap">
                  {row.before ?? '—'}
                </td>
              )}
              <td className="text-right font-semibold whitespace-nowrap">
                {row.after ?? '—'}
              </td>
              {hasActions && (
                <td className="text-right whitespace-nowrap">{row.action}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
