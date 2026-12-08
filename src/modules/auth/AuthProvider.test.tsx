import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from './AuthProvider'
import type { AccessContext, AuthGateway, AuthSession, FactorState } from './AuthGateway'

const { mockStopPushBeforeSignOut } = vi.hoisted(() => ({
  mockStopPushBeforeSignOut: vi.fn<() => Promise<void>>(),
}))

vi.mock('@/modules/notifications/pushNotifications', () => ({
  stopPhoneNotificationsBeforeSignOut: () => mockStopPushBeforeSignOut(),
}))

class FakeAuthGateway implements AuthGateway {
  session: AuthSession | null = null
  access: AccessContext = {
    profile: {
      id: '00000000-0000-0000-0000-000000000001',
      displayName: 'Test User',
      status: 'active',
    },
    isActive: true,
    roleKeys: ['hr_admin'],
    permissionKeys: ['employees.read', 'leave.manage'],
    enabledModules: ['home', 'hr'],
    mfaPolicy: { method: 'totp', enforcedRoles: ['super_admin'], optionalForOtherRoles: true },
    mfaRequired: false,
  }
  factors: FactorState = { verifiedTotp: [], unverifiedTotp: [] }
  aal: 'aal1' | 'aal2' = 'aal1'

  getSession(): Promise<AuthSession | null> {
    return Promise.resolve(this.session)
  }
  subscribe(listener: (event: string, session: AuthSession | null) => void) {
    listener('INITIAL', this.session)
    return () => undefined
  }
  signIn(): Promise<AuthSession> {
    this.session = { userId: 'usr_1', email: 'test@egypro.co.ug' }
    return Promise.resolve(this.session)
  }
  acceptInvite(): Promise<AuthSession> {
    this.session = { userId: 'usr_1', email: 'test@egypro.co.ug' }
    return Promise.resolve(this.session)
  }
  setInitialPassword(): Promise<void> {
    return Promise.resolve()
  }
  signOut(): Promise<void> {
    this.session = null
    return Promise.resolve()
  }
  loadAccessContext(): Promise<AccessContext> {
    return Promise.resolve(this.access)
  }
  listFactors(): Promise<FactorState> {
    return Promise.resolve(this.factors)
  }
  enrollTotp() {
    return Promise.resolve({ factorId: 'f_1', qrCode: 'data:image/png;base64,fake', secret: 'SECRET' })
  }
  verifyTotp(): Promise<void> {
    return Promise.resolve()
  }
  getAal(): Promise<'aal1' | 'aal2'> {
    return Promise.resolve(this.aal)
  }
}

function Consumer() {
  const auth = useAuth()
  const [signOutError, setSignOutError] = useState<string | null>(null)
  return (
    <div>
      <span data-testid="status">{auth.status}</span>
      <span data-testid="user">{auth.access?.profile?.displayName ?? 'None'}</span>
      {signOutError && <span data-testid="signout-error">{signOutError}</span>}
      <button
        type="button"
        onClick={() => {
          setSignOutError(null)
          void auth.signOut().catch((err: unknown) => {
            setSignOutError(err instanceof Error ? err.message : 'Sign out failed')
          })
        }}
      >
        Sign Out
      </button>
    </div>
  )
}

describe('AuthProvider', () => {
  beforeEach(() => {
    mockStopPushBeforeSignOut.mockReset()
    mockStopPushBeforeSignOut.mockResolvedValue(undefined)
  })
  it('starts unauthenticated when no session exists', async () => {
    const gateway = new FakeAuthGateway()
    render(
      <AuthProvider gateway={gateway}>
        <Consumer />
      </AuthProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated')
    })
  })

  it('loads access context and transitions to authenticated when session exists', async () => {
    const gateway = new FakeAuthGateway()
    gateway.session = { userId: 'usr_1', email: 'test@egypro.co.ug' }

    render(
      <AuthProvider gateway={gateway}>
        <Consumer />
      </AuthProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('authenticated')
      expect(screen.getByTestId('user').textContent).toBe('Test User')
    })
  })

  it('detects access denied when profile is null or inactive', async () => {
    const gateway = new FakeAuthGateway()
    gateway.session = { userId: 'usr_1', email: 'test@egypro.co.ug' }
    gateway.access.isActive = false

    render(
      <AuthProvider gateway={gateway}>
        <Consumer />
      </AuthProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('access_denied')
    })
  })

  it('clears QueryClient protected caches on sign-out and session swaps', async () => {
    const gateway = new FakeAuthGateway()
    gateway.session = { userId: 'usr_1', email: 'test@egypro.co.ug' }
    const queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: 1000 * 60 * 5 } },
    })

    queryClient.setQueryData(['portal', 'self-service-profile', 'usr_1', 0], { id: 'emp-1' })
    queryClient.setQueryData(['hr', 'employees'], [{ id: 'emp-1' }])
    queryClient.setQueryData(['payroll', 'runs'], [{ id: 'run-1' }])

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider gateway={gateway}>
          <Consumer />
        </AuthProvider>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('authenticated')
    })

    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }))

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated')
      expect(screen.getByTestId('user').textContent).toBe('None')
    })

    expect(queryClient.getQueryData(['portal', 'self-service-profile', 'usr_1', 0])).toBeUndefined()
    expect(queryClient.getQueryData(['hr', 'employees'])).toBeUndefined()
    expect(queryClient.getQueryData(['payroll', 'runs'])).toBeUndefined()
  })

  it('aborts sign-out and keeps session when shared-phone push disconnect fails completely', async () => {
    const gateway = new FakeAuthGateway()
    gateway.session = { userId: 'usr_1', email: 'test@egypro.co.ug' }
    const gatewaySignOutSpy = vi.spyOn(gateway, 'signOut')
    mockStopPushBeforeSignOut.mockRejectedValueOnce(
      new Error('Could not disconnect phone notifications on this device.'),
    )

    render(
      <AuthProvider gateway={gateway}>
        <Consumer />
      </AuthProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('authenticated')
    })

    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }))

    await waitFor(() => {
      expect(screen.getByTestId('signout-error').textContent).toMatch(
        /Could not disconnect phone notifications on this device/i,
      )
    })
    expect(screen.getByTestId('status').textContent).toBe('authenticated')
    expect(gatewaySignOutSpy).not.toHaveBeenCalled()
  })

  it('deduplicates INITIAL_SESSION and getSession for the same user so access context loads only once', async () => {
    const gateway = new FakeAuthGateway()
    gateway.session = { userId: 'usr_1', email: 'test@egypro.co.ug' }
    const loadAccessSpy = vi.spyOn(gateway, 'loadAccessContext')

    render(
      <AuthProvider gateway={gateway}>
        <Consumer />
      </AuthProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('authenticated')
    })

    expect(loadAccessSpy).toHaveBeenCalledTimes(1)
  })

  it('ignores TOKEN_REFRESHED for the active user without flashing loading_access or reloading access context', async () => {
    const gateway = new FakeAuthGateway()
    gateway.session = { userId: 'usr_1', email: 'test@egypro.co.ug' }
    let listener: ((event: string, session: AuthSession | null) => void) | undefined
    gateway.subscribe = (fn) => {
      listener = fn
      fn('INITIAL_SESSION', gateway.session)
      return () => undefined
    }
    const loadAccessSpy = vi.spyOn(gateway, 'loadAccessContext')
    const seenStatuses: string[] = []

    function StatusRecorder() {
      const auth = useAuth()
      seenStatuses.push(auth.status)
      return <Consumer />
    }

    render(
      <AuthProvider gateway={gateway}>
        <StatusRecorder />
      </AuthProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('authenticated')
    })

    const countBeforeRefresh = seenStatuses.length
    await act(async () => {
      listener?.('TOKEN_REFRESHED', { userId: 'usr_1', email: 'test@egypro.co.ug' })
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('authenticated')
    })

    expect(seenStatuses.slice(countBeforeRefresh)).not.toContain('loading_access')
    expect(loadAccessSpy).toHaveBeenCalledTimes(1)
  })
})
