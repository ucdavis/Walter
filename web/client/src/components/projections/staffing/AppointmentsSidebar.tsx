import { useState } from 'react';
import {
  ChevronDoubleLeftIcon,
  ChevronDoubleRightIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import type { ProjectionAppointment } from '@/queries/projections.ts';

export function AppointmentsSidebar({
  onAdd,
  onSelect,
  people,
  selectedId,
}: {
  onAdd: () => void;
  onSelect: (id: number) => void;
  people: {
    item: ProjectionAppointment;
    label: string | null;
    name: string;
    warning: boolean;
  }[];
  selectedId?: number;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const filtered = people.filter(({ item, name }) =>
    [name, item.title, item.positionNumber]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(query)
  );
  return (
    <aside
      aria-label="Appointments"
      className={
        'min-w-0 shrink-0 border-b border-main-border bg-base-200 transition-[width] duration-200 @3xl:border-r @3xl:border-b-0 ' +
        (collapsed ? '@3xl:w-24' : '@3xl:w-68')
      }
    >
      <div className="flex max-h-[calc(100dvh-13.5rem)] min-h-0 flex-col @3xl:sticky @3xl:top-24 @3xl:max-h-[calc(100dvh-8rem)]">
        <div className="shrink-0">
          <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
            <h3
              className={
                'text-sm font-semibold ' + (collapsed ? '@3xl:sr-only' : '')
              }
            >
              Appointments
            </h3>
            <button
              aria-label={
                collapsed
                  ? 'Expand appointment list'
                  : 'Collapse appointment list'
              }
              className="btn btn-ghost btn-sm btn-square hidden @3xl:inline-flex"
              onClick={() => {
                setCollapsed(!collapsed);
                setSearch('');
              }}
              type="button"
            >
              {collapsed ? (
                <ChevronDoubleRightIcon aria-hidden="true" className="size-4" />
              ) : (
                <ChevronDoubleLeftIcon aria-hidden="true" className="size-4" />
              )}
            </button>
          </div>
          {!collapsed && (
            <div className="px-3 pb-2">
              <div className="relative rounded-md border border-main-border bg-base-100">
                <MagnifyingGlassIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-base-content/70"
                />
                <input
                  aria-label="Search appointments"
                  className="h-9 w-full pr-9 pl-8"
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search..."
                  type="text"
                  value={search}
                />
                {search && (
                  <button
                    aria-label="Clear appointment search"
                    className="btn btn-ghost btn-sm btn-circle absolute top-1/2 right-0 -translate-y-1/2"
                    onClick={() => setSearch('')}
                    type="button"
                  >
                    <XMarkIcon aria-hidden="true" className="size-4" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        <div
          aria-label="Choose appointment"
          className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2"
          role="group"
        >
          {filtered.map((person) => (
            <button
              aria-pressed={selectedId === person.item.id}
              className={
                'flex w-full items-center justify-between gap-2 rounded-md border px-3 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ' +
                (selectedId === person.item.id
                  ? 'border-primary/40 bg-base-100 shadow-sm'
                  : 'border-transparent hover:bg-primary/5')
              }
              key={person.item.id}
              onClick={() => onSelect(person.item.id)}
              type="button"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {person.name}
                </span>
                {!collapsed && (
                  <>
                    {person.item.title && (
                      <span className="mt-1 block text-sm text-base-content/85">
                        {person.item.title}
                      </span>
                    )}
                    {person.label && (
                      <span
                        className={
                          'mt-2 ' +
                          (person.warning
                            ? 'badge badge-warning badge-soft h-auto py-0.5 text-base-content'
                            : 'block text-sm text-base-content/70')
                        }
                      >
                        {person.label}
                      </span>
                    )}
                  </>
                )}
              </span>
              {!collapsed && selectedId === person.item.id && (
                <ChevronRightIcon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-primary"
                />
              )}
            </button>
          ))}
          {!filtered.length && (
            <p className="px-3 py-4 text-sm text-base-content/70">
              {query ? 'No matching appointments.' : 'No appointments yet.'}
            </p>
          )}
        </div>
        <div className="shrink-0 p-3">
          <button
            aria-haspopup="dialog"
            aria-label="Add appointment"
            className="btn w-full"
            id="add-hypothetical-hire"
            onClick={onAdd}
            type="button"
          >
            <PlusIcon aria-hidden="true" className="size-5 shrink-0" />
            <span className={collapsed ? '@3xl:sr-only' : ''}>
              Add appointment
            </span>
          </button>
        </div>
      </div>
    </aside>
  );
}
