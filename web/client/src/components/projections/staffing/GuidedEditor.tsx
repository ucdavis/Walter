import { useRef, useState } from 'react';
import { PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import {
  allocationPercentText as percentText,
  type AllocationShare,
  type FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import {
  ChangeDialog,
  DateFields,
  type ChangeProps,
} from '@/components/projections/staffing/ChangeDialog.tsx';
import {
  coverageText,
  dateError,
  isBalanced,
  parsePercent,
  pct,
  periodLabel,
  sourceName,
  totalShare,
  type Dates,
} from '@/components/projections/staffing/staffing.ts';
import {
  ShareList,
  SplitBar,
  SourceLimits,
} from '@/components/projections/staffing/FundingHelp.tsx';

const row = (share?: AllocationShare) => ({
  key: crypto.randomUUID(),
  original: share?.percent,
  source: share ? String(share.fundingSourceId ?? 'outside') : '',
  text: share ? percentText(share.percent) : '100',
});

export function GuidedEditor(props: ChangeProps & { period: FundingPeriod }) {
  const { appointment, period, periods, plan } = props;
  const sources = plan.content.fundingSources;
  const limit = {
    endDate: periods.at(-1)!.endDate,
    startDate: periods[0].startDate,
  };
  const [dates, setDates] = useState<Dates>({
    endDate: period.endDate,
    startDate: period.startDate,
  });
  const [rows, setRows] = useState(() => period.shares.map(row));
  const [visitedSplit, setVisitedSplit] = useState(false);
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  function go(to: number) {
    if (to === 1 && !visitedSplit) {
      // Moving the start date may select a different split. Back should preserve typed shares.
      const initial = previous[0].shares;
      setRows(initial.length ? initial.map(row) : [row()]);
      setVisitedSplit(true);
    }
    setStep(to);
    heading.current?.focus();
  }
  const shares = rows.map(({ original, source, text }) => ({
    fundingSourceId: source === 'outside' ? null : Number(source),
    percent: parsePercent(text, original),
  }));
  const total = totalShare(shares);
  const invalid = shares.findIndex(
    (s) => !Number.isFinite(s.percent) || s.percent < 0 || s.percent > 1
  );
  const empty = rows.findIndex((r) => !r.source);
  const error =
    dateError(dates, limit) ??
    (step === 0
      ? null
      : empty >= 0
        ? 'Choose who pays share ' +
          (empty + 1) +
          '. Use Outside this plan if another budget pays it.'
        : invalid >= 0
          ? 'Enter a percentage from 0 to 100 for share ' + (invalid + 1) + '.'
          : null);
  const previous = periods.filter(
    (p) => p.startDate <= dates.endDate && p.endDate >= dates.startDate
  );
  const replacesSeveral = previous.length > 1;
  const dirty =
    dates.startDate !== period.startDate ||
    dates.endDate !== period.endDate ||
    rows.length !== period.shares.length ||
    rows.some(
      (r, i) =>
        period.shares[i] &&
        (r.source !== String(period.shares[i].fundingSourceId ?? 'outside') ||
          r.text !== percentText(period.shares[i].percent))
    );
  const remaining = isBalanced(total) ? 0 : Math.max(0, 1 - total);
  const add = () =>
    setRows([
      ...rows,
      { ...row(), text: remaining > 0 ? percentText(remaining) : '' },
    ]);
  const steps = ['Dates', 'Split', 'Review'];
  return (
    <ChangeDialog
      {...props}
      changes={[{ ...dates, shares }]}
      dirty={dirty}
      error={error}
      nextLabel={
        step === 0
          ? 'Choose funding'
          : step === 1
            ? 'Review changes'
            : undefined
      }
      onBack={step > 0 ? () => go(step - 1) : undefined}
      onNext={step < 2 ? () => go(step + 1) : undefined}
      title="Change funding"
    >
      <ol className="flex gap-2 text-sm">
        {steps.map((label, index) => (
          <li
            aria-current={step === index ? 'step' : undefined}
            className={
              'flex-1 border-t-4 pt-1.5 ' +
              (index <= step
                ? 'border-primary font-semibold text-primary'
                : 'border-base-300')
            }
            key={label}
          >
            {index + 1}. {label}
          </li>
        ))}
      </ol>
      <h3
        className="text-lg font-semibold focus:outline-none"
        ref={heading}
        tabIndex={-1}
      >
        {
          [
            'When should the split apply?',
            'Who pays for this time?',
            'Check the new split',
          ][step]
        }
      </h3>
      {step === 0 ? (
        <>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn btn-sm"
              onClick={() =>
                setDates({
                  endDate: period.endDate,
                  startDate: period.startDate,
                })
              }
              type="button"
            >
              Selected period
            </button>
            <button
              className="btn btn-sm"
              onClick={() => setDates(limit)}
              type="button"
            >
              All active forecast dates
            </button>
          </div>
          <DateFields dates={dates} limit={limit} onChange={setDates} />
          <p className="text-sm">
            Both dates are included. Funding before and after these dates stays
            the same.{' '}
            {visitedSplit &&
              'Your proposed shares are kept when you change dates.'}
          </p>
        </>
      ) : (
        <p className="text-sm font-medium">{periodLabel(dates)}</p>
      )}
      {step !== 1 && !error && (
        <div className="space-y-2 rounded-md bg-base-200 p-3 text-sm">
          <p className="font-semibold">Current funding</p>
          {previous.map((p) => (
            <div key={p.startDate}>
              {replacesSeveral && (
                <p>
                  {periodLabel({
                    endDate:
                      p.endDate < dates.endDate ? p.endDate : dates.endDate,
                    startDate:
                      p.startDate > dates.startDate
                        ? p.startDate
                        : dates.startDate,
                  })}
                </p>
              )}
              <ShareList shares={p.shares} sources={sources} />
              <SourceLimits dates={p} shares={p.shares} sources={sources} />
            </div>
          ))}
          {replacesSeveral && (
            <p className="font-semibold text-error">
              One new split will replace all {previous.length} periods shown
              here.
            </p>
          )}
        </div>
      )}
      {step === 1 && (
        <>
          <p className="text-sm">
            {appointment.fte === 1 ? (
              'Aim for 100% across all sources.'
            ) : (
              <>
                This appointment is {pct(appointment.fte)} of full time. Its
                shares still add up to 100%.
              </>
            )}{' '}
            Choose Outside this plan for time another budget pays.
          </p>
          <div className="space-y-3">
            {rows.map((r, i) => {
              const update = (values: Partial<typeof r>) =>
                setRows(
                  rows.map((current, j) =>
                    j === i ? { ...current, ...values } : current
                  )
                );
              return (
                <div
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_auto]"
                  key={r.key}
                >
                  <label className="col-span-full grid min-w-0 gap-1 text-sm sm:col-span-1">
                    Funding source {i + 1}
                    <select
                      className="select w-full min-w-0"
                      onChange={(e) => update({ source: e.target.value })}
                      value={r.source}
                    >
                      <option value="">Choose a source</option>
                      {sources.map((s) => (
                        <option key={s.id} value={s.id}>
                          {sourceName(sources, s.id)}
                        </option>
                      ))}
                      <option value="outside">Outside this plan</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm">
                    Share %
                    <input
                      aria-label={'Share ' + (i + 1) + ' (%)'}
                      className="input min-w-0 w-full"
                      inputMode="decimal"
                      onChange={(e) => update({ text: e.target.value })}
                      value={r.text}
                    />
                  </label>
                  <button
                    aria-label={'Remove share ' + (i + 1)}
                    className="btn btn-square btn-ghost"
                    onClick={() => setRows(rows.filter((x) => x !== r))}
                    type="button"
                  >
                    <XMarkIcon aria-hidden="true" className="size-5" />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-sm" onClick={add} type="button">
              <PlusIcon aria-hidden="true" className="size-4" />
              Add source
            </button>
            {rows.length > 1 && (
              <button
                className="btn btn-sm"
                onClick={() => {
                  const each = Math.floor(10_000 / rows.length);
                  setRows(
                    rows.map((r, index) => ({
                      ...r,
                      text: String(
                        (index === rows.length - 1
                          ? 10_000 - each * index
                          : each) / 100
                      ),
                    }))
                  );
                }}
                type="button"
              >
                Split evenly
              </button>
            )}
            {invalid < 0 && remaining > 1e-9 && (
              <button
                className="btn btn-sm"
                onClick={() =>
                  setRows([
                    ...rows,
                    row({ fundingSourceId: null, percent: remaining }),
                  ])
                }
                type="button"
              >
                Cover {pct(remaining)} outside
              </button>
            )}
          </div>
        </>
      )}
      {step > 0 && !error && (
        <div
          className="space-y-2 rounded-md border border-main-border p-4 text-sm"
          role="status"
        >
          <p className="font-semibold">New split · {pct(total)} assigned</p>
          <SplitBar shares={shares} sources={sources} />
          {step === 2 && <ShareList shares={shares} sources={sources} />}
          {!isBalanced(total) && (
            <p>
              <strong>{coverageText(total)}.</strong>{' '}
              {total < 1
                ? 'The forecast will leave out the cost of the remaining time.'
                : 'Overlapping shares can count costs twice. Reduce shares to reach 100%.'}
            </p>
          )}
          {shares.some((s) => s.fundingSourceId === null && s.percent > 0) && (
            <p>Outside funding counts toward 100% and costs this plan $0.</p>
          )}
          <SourceLimits dates={dates} shares={shares} sources={sources} />
        </div>
      )}
    </ChangeDialog>
  );
}
