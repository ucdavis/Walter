import { useId, useState, type ReactNode } from 'react';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
} from '@heroicons/react/24/outline';

export function ExpandableAlert({
  children,
  label,
  title,
  tone = 'error',
}: {
  children: ReactNode;
  label: string;
  title: ReactNode;
  tone?: 'error' | 'info' | 'warning';
}) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const Caret = expanded ? ChevronUpIcon : ChevronDownIcon;
  const Icon =
    tone === 'info' ? InformationCircleIcon : ExclamationTriangleIcon;
  return (
    <section
      aria-label={label}
      className={
        'alert alert-soft flex flex-col items-stretch gap-0 text-left text-sm text-base-content ' +
        { error: 'alert-error', info: 'alert-info', warning: 'alert-warning' }[
          tone
        ]
      }
    >
      <div className="flex min-w-0 items-center gap-3">
        <Icon
          aria-hidden="true"
          className={
            'size-5 shrink-0 ' +
            { error: 'text-error', info: 'text-info', warning: 'text-warning' }[
              tone
            ]
          }
        />
        <div className="min-w-0 flex-1 truncate font-semibold">{title}</div>
        <button
          aria-controls={detailsId}
          aria-expanded={expanded}
          aria-label={
            expanded
              ? `Close ${label.toLowerCase()}`
              : `More about ${label.toLowerCase()}`
          }
          className="btn btn-ghost btn-sm shrink-0"
          onClick={() => setExpanded(!expanded)}
          type="button"
        >
          {expanded ? 'Close' : 'More'}
          <Caret aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div
        className="mt-3 min-w-0 space-y-2 pl-8"
        hidden={!expanded}
        id={detailsId}
      >
        {children}
      </div>
    </section>
  );
}
