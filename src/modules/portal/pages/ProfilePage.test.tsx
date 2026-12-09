import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '@/components/ui/Toast'
import { ProfilePage } from './ProfilePage'

const mockUseAuth = vi.fn()
const mockSetPreferenceMutate = vi.fn()
const mockUsePhoneNotifications = vi.fn()

vi.mock('@/modules/auth/AuthProvider', () => ({
  useAuth: () => mockUseAuth() as unknown,
}))

vi.mock('@/modules/notifications/pushNotifications', () => ({
  usePhoneNotifications: () => mockUsePhoneNotifications() as unknown,
  registerPushServiceWorker: vi.fn(),
  stopPhoneNotificationsBeforeSignOut: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/modules/notifications/api/notifications', () => ({
  NOTIFICATION_CATEGORIES: ['service_urgent', 'attendance'],
  NOTIFICATION_CATEGORY_META: {
    service_urgent: {
      label: 'Urgent Field Service Alerts',
      description: 'Mandatory alerts.',
      lockedOn: true,
    },
    attendance: {
      label: 'Attendance & Corrections',
      description: 'Clock reminders.',
    },
  },
  useNotificationPreferences: () => ({
    data: [{ profile_id: 'p1', category: 'attendance', email_enabled: true }],
    isError: false,
    refetch: vi.fn(),
  }),
  useSetNotificationEmailPreference: () => ({
    mutateAsync: mockSetPreferenceMutate,
    isPending: false,
  }),
}))

describe('ProfilePage', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.classList.remove('dark')
    mockSetPreferenceMutate.mockReset()
    mockUsePhoneNotifications.mockReturnValue({
      state: 'off',
      busy: false,
      error: null,
      enable: vi.fn().mockResolvedValue('on'),
      disable: vi.fn().mockResolvedValue(undefined),
      refresh: vi.fn().mockResolvedValue(undefined),
    })
  })

  it('shows identity, Settings (appearance & notifications), and Sign out', () => {
    const signOut = vi.fn().mockResolvedValue(undefined)
    mockUseAuth.mockReturnValue({
      status: 'authenticated',
      devPreviewRole: null,
      session: { userId: 'tech-1', email: 'isaac@egypro.co.ug' },
      access: {
        profile: { id: 'tech-1', displayName: 'Isaac Ssemanda', status: 'active' },
        roleKeys: ['service_technician'],
        permissionKeys: ['service_visits.read_assigned', 'service_visits.work_assigned', 'training.read_self'],
      },
      signOut,
    })

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/profile']}>
            <ProfilePage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    )

    expect(screen.getByRole('heading', { level: 1, name: 'More' })).toBeInTheDocument()
    expect(screen.getByText('Isaac Ssemanda')).toBeInTheDocument()
    expect(screen.getByText('Service Technician')).toBeInTheDocument()
    const tools = screen.getByRole('region', { name: 'Field & work tools' })
    expect(tools).toContainElement(screen.getByRole('link', { name: 'Bike' }))
    expect(screen.getByRole('link', { name: 'Bike' })).toHaveAttribute('href', '/inventory/motorbikes')
    const hr = screen.getByText('My HR').closest('details')
    expect(hr).toContainElement(screen.getByText('Employee details & HR record'))
    expect(screen.getByText('Employee details & HR record')).toHaveAttribute('href', '/my/profile')
    expect(hr).toContainElement(screen.getByText('My Pay'))
    expect(hr).toContainElement(screen.getByText('My Training'))
    expect(screen.queryByText('My Performance')).not.toBeInTheDocument()

    // Theme switching works in Settings
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(window.localStorage.getItem('onehub-theme')).toBe('dark')

    // Notification preferences expandable
    fireEvent.click(screen.getByRole('button', { name: /Notification alerts/i }))
    expect(screen.getByText('Urgent Field Service Alerts')).toBeInTheDocument()
    expect(screen.getByText('Attendance & Corrections')).toBeInTheDocument()

    // Sign out works
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('triggers Enable phone notifications tap handler in More -> Settings', () => {
    const enable = vi.fn().mockResolvedValue('on')
    mockUsePhoneNotifications.mockReturnValue({
      state: 'off',
      busy: false,
      error: null,
      enable,
      disable: vi.fn().mockResolvedValue(undefined),
      refresh: vi.fn().mockResolvedValue(undefined),
    })
    mockUseAuth.mockReturnValue({
      status: 'authenticated',
      devPreviewRole: null,
      session: { userId: 'tech-1', email: 'isaac@egypro.co.ug' },
      access: {
        profile: { id: 'tech-1', displayName: 'Isaac Ssemanda', status: 'active' },
        roleKeys: ['service_technician'],
        permissionKeys: ['service_visits.read_assigned'],
      },
      signOut: vi.fn().mockResolvedValue(undefined),
    })

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/profile']}>
            <ProfilePage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Enable phone notifications' }))
    expect(enable).toHaveBeenCalledTimes(1)
  })

  it('shows a clear error toast and keeps user signed in when sign-out fails to disconnect phone push', async () => {
    const signOut = vi
      .fn()
      .mockRejectedValueOnce(
        new Error(
          'Could not disconnect phone notifications on this device. Check your connection and try signing out again.',
        ),
      )
    mockUseAuth.mockReturnValue({
      status: 'authenticated',
      devPreviewRole: null,
      session: { userId: 'tech-1', email: 'isaac@egypro.co.ug' },
      access: {
        profile: { id: 'tech-1', displayName: 'Isaac Ssemanda', status: 'active' },
        roleKeys: ['service_technician'],
        permissionKeys: ['service_visits.read_assigned'],
      },
      signOut,
    })

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/profile']}>
            <ProfilePage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    )

    const signOutButton = screen.getByRole('button', { name: 'Sign out' })
    fireEvent.click(signOutButton)

    expect(
      await screen.findByText(/Could not disconnect phone notifications on this device/i),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(signOutButton).not.toBeDisabled()
    })
  })
})
