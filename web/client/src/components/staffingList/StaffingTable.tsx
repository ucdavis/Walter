import { type ReactNode, useState } from 'react';
import { formatCurrency } from '@/lib/currency.ts';
import {
  isPositionEdited,
  lineKey,
  lineSharePercent,
  type StaffingPosition,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import type { StaffingLine } from '@/queries/staffingList.ts';

export type StaffingMode = 'departments' | 'employees';

interface StaffingTableProps {
  includeOutside: boolean;
  mode: StaffingMode;
  onOpenEmployee: (employeeId: string) => void;
  positions: StaffingPosition[];
  /** What-if cells for one line (New % and New $). */
  renderLineWhatIf?: (position: StaffingPosition, line: StaffingLine) => ReactNode;
  /** What-if controls under a position. */
  renderWhatIf?: (position: StaffingPosition) => ReactNode;
  state: WhatIfState;
}

const percentFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export const formatPercent = (value: number | null) =>
  value === null ? '' : `${percentFormatter.format(value)}%`;

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs uppercase text-base-content/60">{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

function PositionBlock({
  includeOutside,
  mode,
  onOpenEmployee,
  position,
  renderLineWhatIf,
  renderWhatIf,
  state,
}: Omit<StaffingTableProps, 'positions'> & { position: StaffingPosition }) {
  const [expanded, setExpanded] = useState(false);
  const showAll =
    mode === 'employees' || includeOutside || expanded || isPositionEdited(position, state);
  const lines = showAll ? position.lines : position.lines.filter((l) => l.inSelection);
  const marksOutside = mode === 'departments' && position.hasOutsideLines;

  return (
    <article
      aria-label={position.name}
      className="border-main-border rounded-sm border bg-base-100"
    >
      <header className="flex flex-wrap items-end gap-x-6 gap-y-2 border-b border-base-200 px-4 py-3">
        <div className="min-w-56 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="font-sans text-base font-bold">{position.name}</h3>
            {marksOutside ? (
              <span className="badge badge-sm badge-warning badge-soft">Also funded elsewhere</span>
            ) : null}
          </div>
          <div className="text-sm text-base-content/70">
            {[position.jobCode, position.positionDescription].filter(Boolean).join(' ')} · Position{' '}
            {position.positionNumber} · Employee ID {position.employeeId}
          </div>
        </div>
        <Stat label="FTE" value={position.fte} />
        <Stat label="Monthly rate" value={formatCurrency(position.monthlyRate)} />
        <Stat label="Annual salary" value={formatCurrency(position.annualSalary)} />
        <Stat
          label="Annual benefits"
          value={
            position.annualBenefits === null ? (
              <span className="text-warning">Benefit rate missing</span>
            ) : (
              formatCurrency(position.annualBenefits)
            )
          }
        />
        <Stat label="Total cost" value={formatCurrency(position.totalCost)} />
      </header>

      <table className="table table-sm">
        <thead>
          <tr>
            <th className="text-right">% of pay</th>
            <th className="text-right">Amount</th>
            <th>Fund</th>
            <th>Activity</th>
            <th>Financial department</th>
            {renderLineWhatIf ? (
              <>
                <th className="text-right">New %</th>
                <th className="text-right">New $</th>
              </>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const percent = lineSharePercent(line);
            const outside = mode === 'departments' && !line.inSelection;
            return (
              <tr className={outside ? 'text-base-content/60' : undefined} key={lineKey(line)}>
                <td className="text-right">{formatPercent(percent)}</td>
                <td className="text-right">
                  {percent === null ? (
                    <span className="text-base-content/60">Amount unknown</span>
                  ) : (
                    formatCurrency((position.totalCost * percent) / 100)
                  )}
                </td>
                <td>
                  <div>{line.fundCode}</div>
                  <div className="text-xs text-base-content/60">{line.fundDescription}</div>
                </td>
                <td>{line.activity}</td>
                <td>
                  <div className="flex items-center gap-2">
                    {line.financialDept}
                    {outside ? <span className="badge badge-xs badge-ghost">Outside</span> : null}
                  </div>
                  <div className="text-xs text-base-content/60">{line.financialDeptDescription}</div>
                </td>
                {renderLineWhatIf?.(position, line)}
              </tr>
            );
          })}
        </tbody>
      </table>

      {marksOutside || renderWhatIf ? (
        <footer className="flex flex-wrap items-center gap-3 border-t border-base-200 px-4 py-2">
          {marksOutside && !includeOutside ? (
            <button
              className="btn btn-ghost btn-xs"
              onClick={() => setExpanded((v) => !v)}
              type="button"
            >
              {expanded ? 'Hide funding elsewhere' : 'Show funding elsewhere'}
            </button>
          ) : null}
          {marksOutside ? (
            <button
              className="btn btn-ghost btn-xs"
              onClick={() => onOpenEmployee(position.employeeId)}
              type="button"
            >
              All funding for this person
            </button>
          ) : null}
          {renderWhatIf?.(position)}
        </footer>
      ) : null}
    </article>
  );
}

export function StaffingTable({ positions, ...rest }: StaffingTableProps) {
  return (
    <div aria-label="Staffing list" className="flex flex-col gap-3" role="list">
      {positions.map((position) => (
        <div key={position.key} role="listitem">
          <PositionBlock position={position} {...rest} />
        </div>
      ))}
    </div>
  );
}
