import { type ReactElement, useState } from 'react';

import { BottomNav, type MainTab } from './components/organisms/BottomNav';
import { AccountsPage } from './features/accounts/AccountsPage';
import { DebtPage } from './features/debt/DebtPage';
import { HomePage } from './features/home/HomePage';
import { RecurringPage } from './features/recurring/RecurringPage';
import { SetupPage } from './features/setup/SetupPage';
import { useApiKey } from './hooks/useApiKey';

export function App(): ReactElement | null {
  const apiKey = useApiKey();
  const [tab, setTab] = useState<MainTab>('movements');

  if (apiKey === undefined) return null;
  if (apiKey === null) return <SetupPage />;

  const nav = <BottomNav active={tab} onNavigate={setTab} />;
  if (tab === 'movements') return <HomePage nav={nav} />;
  if (tab === 'recurring') return <RecurringPage nav={nav} />;
  if (tab === 'debt') return <DebtPage nav={nav} />;
  return <AccountsPage nav={nav} />;
}
