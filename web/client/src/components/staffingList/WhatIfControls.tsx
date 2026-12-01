import { useEffect, useId, useState } from 'react';
import { XMarkIcon } from '@heroicons/react/20/solid';
import { formatCurrency } from '@/lib/currency.ts';
import {
  addWhatIfLine,
  addedLinesFor,
  isPositionEdited,
  positionBalance,
  removeWhatIfLine,
  resetPosition,
  setLinePercent,
  whatIfPercent,
  type StaffingPosition,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import type { StaffingLine } from '@/queries/staffingList.ts';
import { formatPercent } from '@/components/staffingList/StaffingTable.tsx';

export interface FundOption {
  code: string;
  description: string | null;
}

const displayPercent = (value: number) => String(Math.round(value * 100) / 100);

const parsePercent = (text: string) => {
  const value = Number(text);
  return text.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
};

/** Keeps the typed text while it is incomplete; commits only valid percents. */
function PercentInput({
  label,
  onCommit,
  value,
}: {
  label: string;
  onCommit: (value: number) => void;
  value: number;
}) {
  const [text, setText] = useState(displayPercent(value));

  useEffect(() => {
    if (parsePercent(text) !== value && text !== displayPercent(value)) {
      setText(displayPercent(value));
    }
    // Sync only when the committed value changes from outside (reset, reload).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <input
      aria-label={label}
      className="input input-xs input-bordered w-20 text-right"
      max={100}
      min={0}
      onChange={(e) => {
        setText(e.target.value);
        const parsed = parsePercent(e.target.value);
        if (parsed !== null) {
          onCommit(parsed);
        }
      }}
      step="any"
      type="number"
      value={text}
    />
  );
}

export function LineWhatIfCells({
  line,
  onChange,
  position,
  state,
}: {
  line: StaffingLine;
  onChange: (state: WhatIfState) => void;
  position: StaffingPosition;
  state: WhatIfState;
}) {
  const percent = whatIfPercent(line, state);
  if (percent === null) {
    return (
      <>
        <td />
        <td />
      </>
    );
  }
  return (
    <>
      <td className="text-right">
        <PercentInput
          label={`New % for ${line.fundCode ?? 'this line'}`}
          onCommit={(value) => onChange(setLinePercent(state, line, value))}
          value={percent}
        />
      </td>
      <td className="text-right">{formatCurrency((position.totalCost * percent) / 100)}</td>
    </>
  );
}

function BalanceBadge({ position, state }: { position: StaffingPosition; state: WhatIfState }) {
  if (!isPositionEdited(position, state)) {
    return null;
  }
  const { checkable, sum } = positionBalance(position, state);
  if (!checkable) {
    return <span className="badge badge-sm badge-ghost">Balance can&apos;t be checked</span>;
  }
  const diff = 100 - sum;
  if (Math.abs(diff) <= 0.005) {
    return <span className="badge badge-sm badge-success badge-soft">Adds to 100%</span>;
  }
  return (
    <span className="badge badge-sm badge-warning badge-soft">
      {formatPercent(sum)} of pay, {formatPercent(Math.abs(diff))} {diff > 0 ? 'short' : 'over'}
    </span>
  );
}

function AddLineForm({
  fundOptions,
  onAdd,
  onCancel,
}: {
  fundOptions: FundOption[];
  onAdd: (fundCode: string, activity: string | null, percent: number) => void;
  onCancel: () => void;
}) {
  const listId = useId();
  const [fund, setFund] = useState('');
  const [activity, setActivity] = useState('');
  const [percent, setPercent] = useState('');
  const parsed = parsePercent(percent);
  const canAdd = fund.trim() !== '' && parsed !== null && parsed > 0;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        aria-label="Fund"
        className="input input-xs input-bordered w-28"
        list={listId}
        onChange={(e) => setFund(e.target.value)}
        placeholder="Fund"
        value={fund}
      />
      <datalist id={listId}>
        {fundOptions.map((f) => (
          <option key={f.code} value={f.code}>
            {f.description ?? f.code}
          </option>
        ))}
      </datalist>
      <input
        aria-label="Activity"
        className="input input-xs input-bordered w-24"
        onChange={(e) => setActivity(e.target.value)}
        placeholder="Activity"
        value={activity}
      />
      <input
        aria-label="Percent of pay"
        className="input input-xs input-bordered w-20 text-right"
        max={100}
        min={0}
        onChange={(e) => setPercent(e.target.value)}
        placeholder="%"
        step="any"
        type="number"
        value={percent}
      />
      <button
        className="btn btn-primary btn-xs"
        disabled={!canAdd}
        onClick={() => onAdd(fund.trim(), activity.trim() || null, parsed ?? 0)}
        type="button"
      >
        Add
      </button>
      <button className="btn btn-ghost btn-xs" onClick={onCancel} type="button">
        Cancel
      </button>
    </div>
  );
}

export function PositionWhatIf({
  fundOptions,
  onChange,
  position,
  state,
}: {
  fundOptions: FundOption[];
  onChange: (state: WhatIfState) => void;
  position: StaffingPosition;
  state: WhatIfState;
}) {
  const [adding, setAdding] = useState(false);
  const added = addedLinesFor(position, state);
  const descriptions = new Map(fundOptions.map((f) => [f.code, f.description]));

  return (
    <div className="flex w-full flex-col gap-2">
      {added.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm">
          {added.map((a) => (
            <li className="flex items-center gap-3" key={a.id}>
              <span className="badge badge-sm badge-info badge-soft">What-if</span>
              <span>
                {a.fundCode}
                {a.activity ? ` / ${a.activity}` : ''}
              </span>
              <span>{formatPercent(a.percent)}</span>
              <span>{formatCurrency((position.totalCost * a.percent) / 100)}</span>
              <button
                aria-label={`Remove ${a.fundCode}`}
                className="btn btn-ghost btn-xs"
                onClick={() => onChange(removeWhatIfLine(state, a.id))}
                type="button"
              >
                <XMarkIcon className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <BalanceBadge position={position} state={state} />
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
          />
        ) : (
          <button className="btn btn-ghost btn-xs" onClick={() => setAdding(true)} type="button">
            Add funding line
          </button>
        )}
        {isPositionEdited(position, state) ? (
          <button
            className="btn btn-ghost btn-xs"
            onClick={() => onChange(resetPosition(state, position))}
            type="button"
          >
            Reset
          </button>
        ) : null}
      </div>
    </div>
  );
}
