import { Link, useLocation } from 'react-router';
import { AuthLayout } from '../components/AuthLayout';
import { FormAlert } from '../components/FormAlert';
import { PasswordField } from '../components/PasswordField';
import { SubmitButton } from '../components/SubmitButton';
import { TextField } from '../components/TextField';
import { MockModeNotice } from '../components/MockModeNotice';
import { useLogin } from '../hooks/useLogin';
import { useAuthStore } from '../store';

export function LoginPage() {
  const { field, onSubmit, formError, isSubmitting, fill } = useLogin();
  const exitReason = useAuthStore((s) => s.exitReason);
  const { search } = useLocation(); 

  return (
    <AuthLayout
      title="Log in"
      subtitle="Pick up your sprint where you left it."
      footer={
        <>
          New to Kanbot?{' '}
          <Link
            to={`/register${search}`}
            className="font-semibold text-kanbot-primary hover:text-kanbot-primary-hover hover:underline transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-kanbot-primary rounded"
          >
            Create an account
          </Link>
        </>
      }
    >
      <MockModeNotice onPick={(email, password) => fill({ email, password })} />
      <form onSubmit={onSubmit} noValidate>
        {exitReason === 'expired' && (
          <FormAlert tone="info">Your session has expired. Please log in again.</FormAlert>
        )}
        <FormAlert>{formError}</FormAlert>

        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          autoFocus
          placeholder="name@company.com"
          {...field('email')}
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          placeholder="••••••••"
          {...field('password')}
        />

        <div className="mt-6">
          <SubmitButton loading={isSubmitting} loadingText="Logging in…">
            Log in
          </SubmitButton>
        </div>
      </form>
    </AuthLayout>
  );
}

