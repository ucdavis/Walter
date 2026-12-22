import { useId } from 'react';

/** Shown in the refresh preview, and again after it, so the user can work through it. */
export function RefreshReview({ items }: { items: string[] }) {
  const id = useId();
  if (!items.length) {
    return null;
  }
  return (
    <section className="rounded-lg border border-warning p-4">
      <h3 className="font-semibold" id={id}>
        Needs review
      </h3>
      <ul
        aria-labelledby={id}
        className="mt-2 list-disc space-y-1 pl-5 text-sm"
      >
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </section>
  );
}
