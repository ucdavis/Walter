import { useEffect, useId, useState } from 'react';

export interface FundOption {
  code: string;
  description: string | null;
}

const displayPercent = (value: number) => String(Math.round(value * 100) / 100);

const parsePercent = (text: string) => {
  const value = Number(text);
  return text.trim() !== '' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 100
    ? value
    : null;
};

/** What-if percent box; commits a changed, valid percent on blur or Enter, and puts back the last value otherwise. */
export function PercentInput({
  edited = false,
  label,
  onCommit,
  value,
}: {
  edited?: boolean;
  label: string;
  onCommit: (value: number) => void;
  value: number;
}) {
  const id = useId();
  const [text, setText] = useState(displayPercent(value));

  useEffect(() => {
    if (parsePercent(text) !== value && text !== displayPercent(value)) {
      setText(displayPercent(value));
    }
    // Sync only when the committed value changes from outside (reset, reload).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <input
        className={`input input-sm w-24 text-right tabular-nums ${
          edited ? 'border-base-content font-semibold' : 'input-bordered'
        }`}
        id={id}
        max={100}
        min={0}
        onBlur={() => {
          if (text === displayPercent(value)) {
            return;
          }
          const parsed = parsePercent(text);
          if (parsed === null) {
            setText(displayPercent(value));
          } else if (parsed !== value) {
            onCommit(parsed);
          }
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          }
        }}
        step="any"
        type="number"
        value={text}
      />
    </>
  );
}

export function AddLineForm({
  fundOptions,
  onAdd,
  onCancel,
  takenFunds,
}: {
  fundOptions: FundOption[];
  onAdd: (fundCode: string, activity: string | null, percent: number) => void;
  onCancel: () => void;
  /** Funds the position already has; each fund gets one editor row. */
  takenFunds: string[];
}) {
  const listId = useId();
  const [fund, setFund] = useState('');
  const [activity, setActivity] = useState('');
  const [percent, setPercent] = useState('');
  const parsed = parsePercent(percent);
  const code = fund.trim().toUpperCase();
  const taken = takenFunds.some((f) => f.toUpperCase() === code);
  const canAdd = code !== '' && !taken && parsed !== null && parsed > 0;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        aria-label="Fund"
        className="input input-sm input-bordered w-32"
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
        className="input input-sm input-bordered w-28"
        onChange={(e) => setActivity(e.target.value)}
        placeholder="Activity"
        value={activity}
      />
      <input
        aria-label="Percent of pay"
        className="input input-sm input-bordered w-24 text-right tabular-nums"
        max={100}
        min={0}
        onChange={(e) => setPercent(e.target.value)}
        placeholder="%"
        step="any"
        type="number"
        value={percent}
      />
      <button
        className="btn btn-primary btn-sm"
        disabled={!canAdd}
        onClick={() => onAdd(fund.trim(), activity.trim() || null, parsed ?? 0)}
        type="button"
      >
        Add
      </button>
      <button className="btn btn-ghost btn-sm" onClick={onCancel} type="button">
        Cancel
      </button>
      {taken ? (
        <p className="w-full text-sm text-error">
          {code} is already on this position. Change its what-if % instead.
        </p>
      ) : null}
    </div>
  );
}
