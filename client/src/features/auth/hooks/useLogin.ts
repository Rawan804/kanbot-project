import { login } from '../api/auth.api';
import { DEMO_ACCOUNTS } from '../../../mock/accounts';
import { USE_MOCK } from '../../../mock/config';
import { loginSchema } from '../schemas';
import { useAuthStore } from '../store';
import { useZodForm } from './useZodForm';

export function useLogin() {
  const setSession = useAuthStore((s) => s.setSession);
  const demoAccount = USE_MOCK ? DEMO_ACCOUNTS[0] : undefined;
  const form = useZodForm(loginSchema, {
    email: demoAccount?.email ?? '',
    password: demoAccount?.password ?? '',
  });
  // On success GuestRoute sees `authenticated` and redirects (?redirect= or /projects).
  const onSubmit = form.handleSubmit(async (values) => {
    setSession(await login(values));
  });
  return { ...form, onSubmit };
}
