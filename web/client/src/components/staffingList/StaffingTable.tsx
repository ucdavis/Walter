import { Fragment, useState } from 'react';
import { ChevronRightIcon } from '@heroicons/react/20/solid';
import { formatCurrency } from '@/lib/currency.ts';
import {
  isPositionEdited,
  type StaffingPosition,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import { plural, positionFunds } from '@/lib/staffingListView.ts';
import { FundingEditor, formatPercent } from '@/components/staffingList/FundingEditor.tsx';
import type { FundOption } from '@/components/staffingList/WhatIfControls.tsx';

export type StaffingMode = 'departments' | 'employees';

interface StaffingTableProps {
  fundOptions: FundOption[];
  includeOutside: boolean;
  mode: StaffingMode;
  onChange: (state: WhatIfState) => void;
  onOpenEmployee: (employeeId: string) => void;
  positions: StaffingPosition[];
  state: WhatIfState;
}

const COLUMNS = 7;
const SHOWN_FUNDS = 3;

function FundsCell({
  includeOutside,
  position,
  state,
}: {
  includeOutside: boolean;
  position: StaffingPosition;
  state: WhatIfState;
}) {
  const funds = positionFunds(position, state, includeOutside);
  const extra = funds.length - SHOWN_FUNDS;
  return (
    <td>
      <div>
        {funds.slice(0, SHOWN_FUNDS).join(', ')}
        {extra > 0 ? ` +${extra}` : ''}
      </div>
      <div className="text-xs text-base-content/60">{plural(funds.length, 'fund')}</div>
    </td>
  );
}

export function StaffingTable({
  fundOptions,
  includeOutside,
  mode,
  onChange,
  onOpenEmployee,
  positions,
  state,
}: StaffingTableProps) {
  const [openKey, setOpenKey] = useState<string | null>(null);

  return (
    <div className="max-h-[75vh] overflow-auto rounded-lg border border-base-300 bg-base-100">
      <table className="table table-sm min-w-[960px]">
        <caption className="sr-only">Staffing list positions</caption>
        <thead className="sticky top-0 z-10 bg-base-100">
          <tr>
            <th scope="col">Employee &amp; position</th>
            <th scope="col">Funds</th>
            <th className="text-right" scope="col">FTE</th>
            <th className="text-right" scope="col">Monthly</th>
            <th className="text-right" scope="col">Annual salary</th>
            <th className="text-right" scope="col">CBR</th>
            <th className="text-right" scope="col">Total cost</th>
          </tr>
        </thead>
        <tbody>
          {positions.map((position) => {
            const open = openKey === position.key;
            const edited = isPositionEdited(position, state);
            const title = [
              position.positionDescription,
              position.jobCode,
              `Position ${position.positionNumber}`,
              `ID ${position.employeeId}`,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <Fragment key={position.key}>
                <tr className="align-top">
                  <td>
                    <div className="flex items-start gap-2">
                      <button
                        aria-expanded={open}
                        aria-label={`Show funding for ${position.name}`}
                        className="btn btn-ghost btn-square h-[26px] min-h-0 w-[26px] p-0"
                        onClick={() => setOpenKey(open ? null : position.key)}
                        type="button"
                      >
                        <ChevronRightIcon
                          className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`}
                        />
                      </button>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">{position.name}</span>
                          {edited ? (
                            <span className="badge badge-outline badge-xs">Edited</span>
                          ) : null}
                          {mode === 'departments' && position.hasOutsideLines ? (
                            <span className="badge badge-outline badge-xs">
                              Also funded elsewhere
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-base-content/60">{title}</div>
                      </div>
                    </div>
                  </td>
                  <FundsCell includeOutside={includeOutside} position={position} state={state} />
                  <td className="text-right tabular-nums">{position.fte.toFixed(2)}</td>
                  <td className="text-right tabular-nums text-base-content/60">
                    {formatCurrency(position.monthlyRate)}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatCurrency(position.annualSalary)}
                  </td>
                  <td className="text-right tabular-nums text-base-content/60">
                    {position.annualBenefits === null
                      ? 'Rate missing'
                      : formatCurrency(position.annualBenefits)}
                    {position.cbr === null ? null : (
                      <div className="text-xs">{formatPercent(position.cbr * 100)}</div>
                    )}
                  </td>
                  <td className="text-right font-semibold tabular-nums">
                    {formatCurrency(position.totalCost)}
                  </td>
                </tr>
                {open ? (
                  <tr>
                    <td className="bg-base-100 p-0" colSpan={COLUMNS}>
                      <FundingEditor
                        fundOptions={fundOptions}
                        includeOutside={includeOutside}
                        mode={mode}
                        onChange={onChange}
                        onOpenEmployee={onOpenEmployee}
                        position={position}
                        state={state}
                      />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
