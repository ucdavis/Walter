import { ArrowRightIcon } from '@heroicons/react/24/outline';
import { createFileRoute } from '@tanstack/react-router';
import { PageLoading } from '@/components/states/PageLoading.tsx';
import {
  loginOptionsQueryOptions,
  type LoginChoice,
  type LoginChooserOptions,
} from '@/queries/login.ts';
import WalterLogo from '@/shared/WalterLogo.tsx';

/* eslint-disable perfectionist/sort-objects -- TanStack infers search and loader types in this order. */
export const Route = createFileRoute('/local-login')({
  validateSearch: (search: Record<string, unknown>) => ({
    error: typeof search.error === 'string' ? search.error : undefined,
    returnUrl: typeof search.returnUrl === 'string' ? search.returnUrl : '/',
  }),
  loaderDeps: ({ search }) => ({ returnUrl: search.returnUrl }),
  loader: ({ context, deps }): Promise<LoginChooserOptions> =>
    context.queryClient.fetchQuery(loginOptionsQueryOptions(deps.returnUrl)),
  pendingComponent: () => <PageLoading message="Loading login choices…" />,
  component: LocalLogin,
});
/* eslint-enable perfectionist/sort-objects */

const choiceClassName =
  'group my-1 flex min-h-18 w-full items-center justify-between gap-4 rounded-sm p-3 text-start text-base-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

function ChoiceLabel({ choice }: { choice: LoginChoice }) {
  return (
    <>
      <span className="min-w-0">
        <span className="block font-semibold wrap-anywhere group-hover:underline group-hover:underline-offset-4">
          {choice.title}
        </span>{' '}
        <span className="mt-0.5 block text-sm text-base-content/70 wrap-anywhere">
          {choice.detail}
        </span>
      </span>
      <ArrowRightIcon
        aria-hidden="true"
        className="size-5 shrink-0 text-primary"
      />
    </>
  );
}

function LocalLogin() {
  const options: LoginChooserOptions = Route.useLoaderData();
  const { error } = Route.useSearch();
  const loginHref = (option: string) =>
    `/login?${new URLSearchParams({ as: option, returnUrl: options.returnUrl })}`;
  const choicesClassName =
    'mt-3 divide-y divide-main-border rounded-md border border-main-border bg-base-200 px-3 py-1';

  return (
    <>
      <title>Local login | Walter</title>
      <header className="border-b border-main-border bg-light-bg-200 py-5">
        <div className="container flex flex-wrap items-center justify-between gap-6">
          <div className="flex min-w-0 items-center gap-3">
            <WalterLogo aria-hidden="true" className="size-14 shrink-0" />
            <div>
              <p className="text-3xl font-normal">Walter</p>
              <p className="text-sm text-base-content/70">
                Warehouse Analytics &amp; Ledger Tools
              </p>
            </div>
          </div>
          <img alt="UC Davis" className="h-auto w-29" src="/ucdavis.svg" />
        </div>
      </header>

      <div className="container py-8 md:py-12">
        <h1 className="mb-2 text-3xl font-semibold">Local login</h1>
        <p className="text-base-content/70">
          Choose an account to use in Walter.
        </p>

        {error && (
          <div className="alert alert-error mt-6" role="alert">
            {error}
          </div>
        )}

        {options.signedInAs && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-md border border-main-border bg-base-200 p-5">
            <p className="min-w-0 wrap-anywhere">
              <span className="block text-base-content/70">
                Currently signed in as
              </span>
              <span className="font-semibold">{options.signedInAs}</span>
            </p>
            <a className="btn btn-primary" href={options.returnUrl}>
              Continue
            </a>
          </div>
        )}

        <div
          className={`mt-6 grid items-start gap-8 ${options.developmentAccounts.length > 0 && options.demoAccounts.length > 0 ? 'lg:grid-cols-2' : ''}`}
        >
          {options.developmentAccounts.length > 0 && (
            <section aria-labelledby="development-heading" className="min-w-0">
              <h2 className="text-lg font-semibold" id="development-heading">
                Development accounts
              </h2>
              <p className="text-base-content/70">
                Use an account from your local database.
              </p>
              <ul className={choicesClassName}>
                {options.developmentAccounts.map((choice) => (
                  <li key={choice.option}>
                    <a
                      className={choiceClassName}
                      href={loginHref(choice.option)}
                    >
                      <ChoiceLabel choice={choice} />
                    </a>
                  </li>
                ))}
              </ul>
              <a className="btn mt-4 w-full" href={loginHref('self')}>
                Sign in as yourself
              </a>
              <p className="mt-2 text-center text-sm text-base-content/70">
                Use your UC Davis account through Entra.
              </p>
            </section>
          )}

          {options.demoAccounts.length > 0 &&
            options.antiforgeryFieldName &&
            options.antiforgeryToken && (
              <section aria-labelledby="demo-heading" className="min-w-0">
                <h2 className="text-lg font-semibold" id="demo-heading">
                  Demo accounts
                </h2>
                <p className="text-base-content/70">
                  Explore sample data with a fictional account.
                </p>
                <form action="/login" method="post">
                  <input
                    name={options.antiforgeryFieldName}
                    type="hidden"
                    value={options.antiforgeryToken}
                  />
                  <input
                    name="returnUrl"
                    type="hidden"
                    value={options.returnUrl}
                  />
                  <ul className={choicesClassName}>
                    {options.demoAccounts.map((choice) => (
                      <li key={choice.option}>
                        <button
                          className={`${choiceClassName} cursor-pointer`}
                          name="as"
                          type="submit"
                          value={choice.option}
                        >
                          <ChoiceLabel choice={choice} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </form>
              </section>
            )}
        </div>
      </div>
    </>
  );
}
