import { useState } from 'react';
import {
  ArrowUturnLeftIcon,
  PlusIcon,
  XMarkIcon,
} from '@heroicons/react/20/solid';
import { formatCurrency } from '@/lib/currency.ts';
import {
  addWhatIfLine,
  addedLinesFor,
  fundLineCurrent,
  fundLineWhatIf,
  fundLines,
  hasFilters,
  hiddenShare,
  type LineFilters,
  lineKey,
  lineSharePercent,
  positionBalance,
  removeWhatIfLine,
  resetPosition,
  setFundPercent,
  type StaffingPosition,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import { plural, setAddedPercent } from '@/lib/staffingListView.ts';
import {
  AddLineForm,
  PercentInput,
  type FundOption,
} from '@/components/staffingList/WhatIfControls.tsx';
import type { StaffingMode } from '@/components/staffingList/StaffingTable.tsx';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';

const percentFormatter = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 2,
});
export const formatPercent = (value: number | null) =>
  value === null ? '' : `${percentFormatter.format(value)}%`;

const BALANCE_TOLERANCE = 0.005;
const UNKNOWN_SPLIT = 'Unknown, UCP-310 unavailable';

interface FundingEditorProps {
  /** Lines these filters hide roll into the read-only row too. */
  filters: LineFilters;
  fundOptions: FundOption[];
  /** False rolls lines outside the picked departments into one read-only row. */
  includeOutside: boolean;
  mode: StaffingMode;
  onChange: (state: WhatIfState) => void;
  onOpenEmployee: (employeeId: string) => void;
  position: StaffingPosition;
  state: WhatIfState;
}

function DistributionStatus({
  position,
  state,
}: {
  position: StaffingPosition;
  state: WhatIfState;
}) {
  const { checkable, sum } = positionBalance(position, state);
  if (!checkable) {
    return (
      <p className="alert alert-info alert-soft text-sm" role="status">
        Distribution can&apos;t be checked because this pay is split across earn
        codes and the UCP-310 is unavailable.
      </p>
    );
  }
  if (Math.abs(sum - 100) <= BALANCE_TOLERANCE) {
    return (
      <p className="text-sm font-semibold text-success">
        ✓ Distribution is 100%
      </p>
    );
  }
  return (
    <p className="alert alert-error alert-soft text-sm" role="status">
      Distribution is {formatPercent(sum)}, but payroll needs exactly 100%.
    </p>
  );
}

export function FundingEditor({
  filters,
  fundOptions,
  includeOutside,
  mode,
  onChange,
  onOpenEmployee,
  position,
  state,
}: FundingEditorProps) {
  const [adding, setAdding] = useState(false);
  const added = addedLinesFor(position, state);
  const descriptions = new Map(fundOptions.map((f) => [f.code, f.description]));
  const amount = (percent: number | null) =>
    percent === null
      ? ''
      : formatCurrency((position.totalCost * percent) / 100);
  const saved = position.lines.reduce(
    (total, l) => total + (lineSharePercent(l) ?? 0),
    0
  );
  const { checkable, sum: whatIf } = positionBalance(position, state);
  const total = (text: string) => (checkable ? text : 'Unknown');
  const showsOutside = mode === 'departments' && position.hasOutsideLines;
  const hidden = hiddenShare(position, state, includeOutside, filters);

  return (
    <div className="flex flex-col gap-4 p-5">
      <table className="table walter-table staffing-funding-table">
        <caption className="sr-only">Funding for {position.name}</caption>
        <thead>
          <tr>
            <th scope="col">Fund</th>
            <th scope="col">Activity</th>
            <th scope="col">Department</th>
            <th className="text-right" scope="col">
              <TooltipLabel
                label="% of pay"
                placement="bottom"
                tooltip={tooltipDefinitions.staffingPayPercent}
              />
            </th>
            <th className="text-right" scope="col">
              Amount
            </th>
            <th className="text-right" scope="col">
              <TooltipLabel
                label="What-if %"
                placement="bottom"
                tooltip={tooltipDefinitions.staffingWhatIfPercent}
              />
            </th>
            <th className="text-right" scope="col">
              <TooltipLabel
                label="What-if $"
                placement="bottom"
                tooltip={tooltipDefinitions.staffingWhatIfAmount}
              />
            </th>
          </tr>
        </thead>
        <tbody>
          {fundLines(position, includeOutside, filters).map((fund) => {
            const current = fundLineCurrent(fund);
            const next = fundLineWhatIf(fund, state);
            const edited = fund.lines.some((l) => lineKey(l) in state.percents);
            const outsideLabel =
              mode !== 'departments' || !fund.outside
                ? null
                : fund.inSelection
                  ? 'Partly outside'
                  : 'Outside';
            return (
              <tr
                className={edited ? 'font-semibold' : undefined}
                key={fund.key}
              >
                <td className="max-w-56">
                  <div className="font-semibold">{fund.fundCode}</div>
                  <div className="truncate text-sm font-normal text-base-content/70">
                    {fund.fundDescription}
                  </div>
                </td>
                <td>{fund.activities.join(', ')}</td>
                <td>
                  <div className="flex items-center gap-2">
                    {fund.departments.join(', ')}
                    {outsideLabel ? (
                      <span className="badge badge-outline badge-sm font-normal">
                        {outsideLabel}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-sm font-normal text-base-content/70">
                    {fund.departmentDescription}
                  </div>
                </td>
                <td className="text-right tabular-nums">
                  <span className="text-base-content/85">
                    {formatPercent(current)}
                  </span>
                </td>
                <td className="text-right tabular-nums">
                  <span className="text-base-content/85">
                    {current === null ? UNKNOWN_SPLIT : amount(current)}
                  </span>
                </td>
                <td className="text-right">
                  {next === null ? null : (
                    <PercentInput
                      edited={edited}
                      label={`What-if % for ${fund.fundCode || 'this fund'}`}
                      onCommit={(value) =>
                        onChange(setFundPercent(state, fund, value))
                      }
                      value={next}
                    />
                  )}
                </td>
                <td className="text-right tabular-nums">{amount(next)}</td>
              </tr>
            );
          })}
          {hidden ? (
            <tr>
              <th className="font-normal" colSpan={3} scope="row">
                {hasFilters(filters)
                  ? 'Not in this view'
                  : 'Outside these departments'}
                <div className="text-sm text-base-content/70">
                  {plural(hidden.funds, 'fund')}
                </div>
              </th>
              <td className="text-right tabular-nums">
                <span className="text-base-content/85">
                  {formatPercent(hidden.current)}
                </span>
              </td>
              <td className="text-right tabular-nums">
                <span className="text-base-content/85">
                  {hidden.current === null
                    ? UNKNOWN_SPLIT
                    : amount(hidden.current)}
                </span>
              </td>
              <td className="text-right tabular-nums">
                {formatPercent(hidden.whatIf)}
              </td>
              <td className="text-right tabular-nums">
                {amount(hidden.whatIf)}
              </td>
            </tr>
          ) : null}
          {added.map((a) => (
            <tr className="font-semibold" key={a.id}>
              <td>
                <div className="font-semibold">{a.fundCode}</div>
                <div className="truncate text-sm font-normal text-base-content/70">
                  {a.fundDescription}
                </div>
              </td>
              <td>{a.activity}</td>
              <td>
                <div className="flex items-center gap-2 font-normal">
                  Added in what-if
                  <button
                    aria-label={`Remove ${a.fundCode}`}
                    className="btn btn-ghost btn-sm btn-square shrink-0"
                    onClick={() => onChange(removeWhatIfLine(state, a.id))}
                    type="button"
                  >
                    <XMarkIcon className="h-4 w-4" />
                  </button>
                </div>
              </td>
              <td />
              <td />
              <td className="text-right">
                <PercentInput
                  edited
                  label={`What-if % for added ${a.fundCode}`}
                  onCommit={(value) =>
                    onChange(setAddedPercent(state, a.id, value))
                  }
                  value={a.percent}
                />
              </td>
              <td className="text-right tabular-nums">{amount(a.percent)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="totaltr">
            <th colSpan={3} scope="row">
              Distribution total
            </th>
            <td className="text-right tabular-nums">
              <span className="text-base-content/85">
                {total(formatPercent(saved))}
              </span>
            </td>
            <td className="text-right tabular-nums">
              <span className="text-base-content/85">
                {total(amount(saved))}
              </span>
            </td>
            <td className="text-right tabular-nums">
              {total(formatPercent(whatIf))}
            </td>
            <td className="text-right tabular-nums">{total(amount(whatIf))}</td>
          </tr>
        </tfoot>
      </table>

      <DistributionStatus position={position} state={state} />

      <div className="flex flex-wrap items-center gap-2">
        {adding ? (
          <AddLineForm
            fundOptions={fundOptions}
            onAdd={(fundCode, activity, percent) => {
              onChange(
                addWhatIfLine(state, {
                  activity,
                  fundCode,
                  fundDescription: descriptions.get(fundCode) ?? null,
                  id: crypto.randomUUID(),
                  percent,
                  positionKey: position.key,
                })
              );
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
            takenFunds={[
              ...position.lines.flatMap((l) =>
                l.fundCode ? [l.fundCode] : []
              ),
              ...added.map((a) => a.fundCode),
            ]}
          />
        ) : (
          <button
            className="btn btn-sm"
            onClick={() => setAdding(true)}
            type="button"
          >
            <PlusIcon aria-hidden="true" className="size-4" />
            Add funding line
          </button>
        )}
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => onChange(resetPosition(state, position))}
          type="button"
        >
          <ArrowUturnLeftIcon aria-hidden="true" className="size-4" />
          Revert this position
        </button>
        {showsOutside ? (
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => onOpenEmployee(position.employeeId)}
            type="button"
          >
            All funding for this person
          </button>
        ) : null}
      </div>
    </div>
  );
}
