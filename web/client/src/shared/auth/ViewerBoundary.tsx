import {
  createContext,
  type ReactNode,
  Suspense,
  useContext,
  useState,
} from 'react';
import { PageLoading } from '@/components/states/PageLoading.tsx';
import { UserContext, useUser } from '@/shared/auth/UserContext.tsx';

const ViewerVisible = createContext(true);

export const useViewerVisible = () => useContext(ViewerVisible);

/** Hide open dialogs and tables during a check, retaining local state for the same viewer. */
export function ViewerBoundary({
  authorized,
  children,
  message,
}: {
  authorized: boolean;
  children: ReactNode;
  message: string;
}) {
  const user = useUser();
  const [admitted, setAdmitted] = useState(authorized ? user : null);
  if (authorized && user !== admitted) {
    setAdmitted(user);
  }

  return (
    <>
      {!authorized && <PageLoading message={message} />}
      {admitted && (
        <div hidden={!authorized} inert={!authorized}>
          <UserContext value={admitted}>
            <ViewerVisible value={authorized}>
              <Suspense fallback={<PageLoading message={message} />}>
                {children}
              </Suspense>
            </ViewerVisible>
          </UserContext>
        </div>
      )}
    </>
  );
}
