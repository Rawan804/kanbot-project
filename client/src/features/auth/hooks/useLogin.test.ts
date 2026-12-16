import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEMO_ACCOUNTS } from '../../../mock/accounts';
import { USE_MOCK } from '../../../mock/config';
import { useLogin } from './useLogin';

describe('useLogin', () => {
  it('prefills the demo account when the mock backend is enabled', () => {
    const { result } = renderHook(() => useLogin());

    expect(result.current.values).toEqual(
      USE_MOCK
        ? { email: DEMO_ACCOUNTS[0].email, password: DEMO_ACCOUNTS[0].password }
        : { email: '', password: '' },
    );
  });
});
