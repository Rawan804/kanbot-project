/**
 * Accounts that exist in the mock backend. Shown on the login page while the
 * mock is active so whoever opens the demo knows which credentials to use.
 */
export interface DemoAccount {
  id: string;
  name: string;
  email: string;
  password: string;
  /** What the person will see after logging in with this account. */
  description: string;
}

export const DEMO_PASSWORD = 'Demo1234!';

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    id: 'u_demo',
    name: 'Sara Khalil',
    email: 'demo@kanbot.dev',
    password: DEMO_PASSWORD,
    description: '3 projects, an active sprint, a full backlog and AI suggestions',
  },
  {
    id: 'u_empty',
    name: 'Omar Nasser',
    email: 'empty@kanbot.dev',
    password: DEMO_PASSWORD,
    description: 'Brand-new account with no projects (empty states)',
  },
];
