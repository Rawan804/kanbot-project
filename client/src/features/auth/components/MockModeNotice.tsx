import { DEMO_ACCOUNTS } from '../../../mock/accounts';
import { USE_MOCK } from '../../../mock/config';

interface Props {
  /** Fill the login form with the chosen account. */
  onPick: (email: string, password: string) => void;
}

/**
 * Shown on the login page only while the mock backend is active. It tells the
 * visitor the server is offline and which accounts they can use.
 * Renders nothing when VITE_USE_MOCK is not "true".
 */
export function MockModeNotice({ onPick }: Props) {
  if (!USE_MOCK) return null;

  return (
    <div
      role="note"
      className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <p className="font-semibold">Demo mode</p>
      <p className="mt-0.5 leading-relaxed">
        The server is offline, so Kanbot is running on sample data stored in your browser. Pick an
        account to try it, or create a new one.
      </p>

      <ul className="mt-3 space-y-2">
        {DEMO_ACCOUNTS.map((account) => (
          <li
            key={account.id}
            className="flex items-center justify-between gap-3 rounded-lg bg-white/70 px-3 py-2 dark:bg-black/20"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{account.email}</p>
              <p className="truncate text-xs opacity-80">
                Password: <code>{account.password}</code>
              </p>
              <p className="text-xs opacity-80">{account.description}</p>
            </div>
            <button
              type="button"
              onClick={() => onPick(account.email, account.password)}
              className="shrink-0 rounded-lg border border-amber-300 px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-kanbot-primary dark:border-amber-800 dark:hover:bg-amber-900/40"
            >
              Use
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
