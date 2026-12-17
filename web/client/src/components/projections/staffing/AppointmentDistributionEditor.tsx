import { PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import { useEffect, useId, useRef } from 'react';
import {
  distributionRow,
  type DistributionRow,
} from '@/lib/projectionDistribution.ts';
import type {
  ProjectionAppointment,
  ProjectionFundingSource,
} from '@/queries/projections.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import { DatePicker } from '@/shared/DatePicker.tsx';
import { formatDate } from '@/lib/date.ts';
import { color } from '@/components/projections/staffing/staffing.ts';

export function AppointmentDistributionEditor({
  appointment,
  error,
  name,
  onCancel,
  onChange,
  onSave,
  rows,
  sources,
  window,
}: {
  appointment: ProjectionAppointment;
  error: string | null;
  name: string;
  onCancel: () => void;
  onChange: (rows: DistributionRow[]) => void;
  onSave: () => void;
  rows: DistributionRow[];
  sources: ProjectionFundingSource[];
  window: { endDate: string; startDate: string };
}) {
  const id = useId();
  const editor = useRef<HTMLElement>(null);
  useEffect(() => {
    editor.current?.focus();
  }, []);
  const update = (index: number, changes: Partial<DistributionRow>) =>
    onChange(
      rows.map((row, i) => (i === index ? { ...row, ...changes } : row))
    );
  return (
    <section
      aria-label={'Edit distribution for ' + name}
      className="@container space-y-4 focus:outline-none"
      id={'distribution-editor-' + appointment.id}
      ref={editor}
      tabIndex={-1}
    >
      <div>
        <p className="mt-1 text-sm text-base-content/85">
          Set each funding source’s share and dates. Alerts and balances preview
          your changes. Use Save distribution to apply them to this plan’s
          draft.
        </p>
      </div>
      <div className="space-y-3">
        {rows.map((row, index) => (
          <div
            aria-label={'Allocation ' + (index + 1)}
            className="grid min-w-0 grid-cols-1 items-start gap-3 border-s-4 py-2 ps-3 @xl:grid-cols-2 @5xl:grid-cols-[minmax(12rem,1fr)_6rem_12rem_12rem_auto]"
            key={row.key}
            role="group"
            style={{
              borderInlineStartColor: row.source
                ? color(
                    sources,
                    row.source === 'outside' ? null : Number(row.source)
                  )
                : 'var(--color-base-300)',
            }}
          >
            <label className="grid min-w-0 gap-2 text-sm font-medium">
              Funding source
              <select
                aria-label={'Funding source ' + (index + 1)}
                className="select w-full min-w-0 bg-base-100"
                onChange={(event) =>
                  update(index, { source: event.target.value })
                }
                value={row.source}
              >
                <option value="">Choose a source</option>
                <option value="outside">Outside this plan</option>
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {sourceLabel(source)}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 gap-2 text-sm font-medium">
              Share %
              <input
                aria-label={'Appointment share ' + (index + 1) + ' (%)'}
                className="input w-full min-w-0 bg-base-100"
                inputMode="decimal"
                onChange={(event) =>
                  update(index, { percent: event.target.value })
                }
                value={row.percent}
              />
            </label>
            {(['startDate', 'endDate'] as const).map((bound) => {
              const start = bound === 'startDate';
              const label = start ? 'Start' : 'End';
              const appointmentDate = start
                ? appointment.startDate
                : appointment.endDate;
              return (
                <div className="min-w-0 space-y-2 [&>div]:w-full" key={bound}>
                  {row[bound] !== null || !start ? (
                    <DatePicker
                      disabled={row[bound] === null}
                      id={`${id}-${row.key}-${bound}`}
                      label={`${label} date`}
                      onChange={(value) => update(index, { [bound]: value })}
                      placeholder={
                        row[bound] === null ? 'No end limit' : 'Choose a date'
                      }
                      value={row[bound] ?? appointmentDate ?? ''}
                    />
                  ) : (
                    <div className="text-sm">
                      <p className="mb-2 font-medium">{label} date</p>
                      <p className="flex min-h-11 items-center">
                        {formatDate(
                          appointmentDate,
                          'No ' + label.toLowerCase() + ' limit'
                        )}
                      </p>
                    </div>
                  )}
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      aria-label={`Use appointment ${start ? 'start' : 'end'} for allocation ${index + 1}`}
                      checked={row[bound] === null}
                      className="checkbox checkbox-sm"
                      onChange={(event) =>
                        update(index, {
                          [bound]: event.target.checked
                            ? null
                            : (appointmentDate ?? window[bound]),
                        })
                      }
                      type="checkbox"
                    />
                    Use appointment {start ? 'start' : 'end'}
                  </label>
                </div>
              );
            })}
            <button
              aria-label={'Remove allocation ' + (index + 1)}
              className="btn btn-ghost btn-square justify-self-end @5xl:mt-7"
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
              type="button"
            >
              <TrashIcon aria-hidden="true" className="size-5" />
            </button>
          </div>
        ))}
        {!rows.length && (
          <p className="rounded-md bg-base-200 p-4 text-sm">
            No funding is assigned. Add an allocation to assign a funding
            source.
          </p>
        )}
      </div>
      <button
        className="btn btn-sm"
        onClick={() => onChange([...rows, distributionRow()])}
        type="button"
      >
        <PlusIcon aria-hidden="true" className="size-4" />
        Add allocation
      </button>
      {error && (
        <p
          className="text-sm font-semibold text-error"
          id={id + '-error'}
          role="alert"
        >
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2 border-t border-main-border pt-4">
        <button className="btn" onClick={onCancel} type="button">
          Cancel
        </button>
        <button
          aria-describedby={error ? id + '-error' : undefined}
          className="btn btn-primary"
          disabled={!!error}
          onClick={onSave}
          type="button"
        >
          Save distribution
        </button>
      </div>
    </section>
  );
}
