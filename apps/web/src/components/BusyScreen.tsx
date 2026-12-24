'use client';

import { ErrorScreen } from './ErrorScreen';

/** v2 P12a — the profile could not be loaded (server busy or restarting). A layout has no error page of its own to fall into. */
export function BusyScreen(): React.ReactNode {
  return <ErrorScreen reset={() => location.reload()} home="/" />;
}
