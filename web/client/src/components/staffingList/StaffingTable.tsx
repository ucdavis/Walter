import { Fragment, useState } from 'react';
import { ChevronRightIcon } from '@heroicons/react/20/solid';
import { formatCurrency } from '@/lib/currency.ts';
import {
  isPositionEdited,
  type LineFilters,
  type StaffingPosition,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import { plural, positionFunds } from '@/lib/staffingListView.ts';
import {
  FundingEditor,
  formatPercent,
} from '@/components/staffingList/FundingEditor.tsx';
import type { FundOption } from '@/components/staffingList/WhatIfControls.tsx';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';

export type StaffingMode = 'departments' | 'employees';

interface StaffingTableProps {
  filters: LineFilters;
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
  filters,
  includeOutside,
  position,
  state,
}: {
  filters: LineFilters;
  includeOutside: boolean;
  position: StaffingPosition;
  state: WhatIfState;
}) {
  const funds = positionFunds(position, state, includeOutside, filters);
  const extra = funds.length - SHOWN_FUNDS;
  return (
    <td>
      <div>
        {funds.slice(0, SHOWN_FUNDS).join(', ')}
        {extra > 0 ? ` +${extra}` : ''}
      </div>
      <div className="text-sm text-base-content/70">
        {plural(funds.length, 'fund')}
      </div>
    </td>
  );
}

export function StaffingTable({
  filters,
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
    <div className="max-h-[75vh] overflow-auto">
      <table className="table walter-table staffing-list-table">
        <caption className="sr-only">Staffing list positions</caption>
        <colgroup>
          <col className="w-[30%]" />
          <col className="w-[14%]" />
          <col className="w-[6%]" />
          <col className="w-[12%]" />
          <col className="w-[13%]" />
          <col className="w-[12%]" />
          <col className="w-[13%]" />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-base-100">
          <tr>
            <th scope="col">Employee &amp; position</th>
            <th scope="col">Funds</th>
            <th className="text-right" scope="col">
              <TooltipLabel
                label="FTE"
                placement="bottom"
                tooltip={tooltipDefinitions.fte}
              />
            </th>
            <th className="text-right" scope="col">
              <TooltipLabel
                label="Monthly"
                placement="bottom"
                tooltip={tooltipDefinitions.staffingMonthlyRate}
              />
            </th>
            <th className="text-right" scope="col">
              Annual salary
            </th>
            <th className="text-right" scope="col">
              <TooltipLabel
                label="CBR"
                placement="bottom"
                tooltip={tooltipDefinitions.staffingAnnualCbr}
              />
            </th>
            <th className="text-right" scope="col">
              Total cost
            </th>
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
                        className="btn btn-ghost btn-sm btn-square shrink-0"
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
                            <span className="badge badge-info badge-sm">
                              Edited
                            </span>
                          ) : null}
                          {mode === 'departments' &&
                          position.hasOutsideLines ? (
                            <span className="badge badge-outline badge-sm">
                              Also funded elsewhere
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 text-sm text-base-content/70">
                          {title}
                        </div>
                      </div>
                    </div>
                  </td>
                  <FundsCell
                    filters={filters}
                    includeOutside={includeOutside}
                    position={position}
                    state={state}
                  />
                  <td className="text-right tabular-nums">
                    {position.fte.toFixed(2)}
                  </td>
                  <td className="text-right tabular-nums">
                    <span className="text-base-content/85">
                      {formatCurrency(position.monthlyRate)}
                    </span>
                  </td>
                  <td className="text-right tabular-nums">
                    {formatCurrency(position.annualSalary)}
                  </td>
                  <td className="text-right tabular-nums">
                    <span className="text-base-content/85">
                      {position.annualBenefits === null
                        ? 'Rate missing'
                        : formatCurrency(position.annualBenefits)}
                    </span>
                    {position.cbr === null ? null : (
                      <div className="mt-1 text-sm text-base-content/70">
                        {formatPercent(position.cbr * 100)}
                      </div>
                    )}
                  </td>
                  <td className="text-right font-semibold tabular-nums">
                    {formatCurrency(position.totalCost)}
                  </td>
                </tr>
                {open ? (
                  <tr>
                    <td className="staffing-funding-cell" colSpan={COLUMNS}>
                      <FundingEditor
                        filters={filters}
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
