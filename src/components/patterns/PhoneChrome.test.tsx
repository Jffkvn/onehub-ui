import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Briefcase, Home, User } from 'lucide-react'
import { PhoneTabBar, PhoneTopbar } from './PhoneChrome'

vi.mock('./DevRoleSwitcher', () => ({ DevRoleSwitcher: () => null }))

describe('PhoneChrome', () => {
  it('shows app title and alerts slot on tab root screens', () => {
    render(
      <PhoneTopbar
        title="OneHub"
        isTabRoot
        onBack={vi.fn()}
        notificationSlot={<button type="button">Alerts</button>}
      />,
    )

    expect(screen.getByText('OneHub')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Alerts' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
  })

  it('shows Back top-left and alerts top-right on detail screens without repeating the title', () => {
    const onBack = vi.fn()
    render(
      <PhoneTopbar
        title="Ticket Details"
        isTabRoot={false}
        onBack={onBack}
        notificationSlot={<button type="button">Alerts</button>}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Ticket Details')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Alerts' })).toBeInTheDocument()
  })

  it('shows Sign out on the top bar when monitor-only onSignOut is provided', () => {
    const onSignOut = vi.fn()
    render(
      <PhoneTopbar
        title="Operations Monitor"
        isTabRoot
        onBack={vi.fn()}
        onSignOut={onSignOut}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(onSignOut).toHaveBeenCalledTimes(1)
  })

  it('renders labeled bottom tabs with active state and calls onNavigate', () => {
    const onNavigate = vi.fn()
    render(
      <PhoneTabBar
        tabs={[
          { key: 'home', label: 'Home', path: '/dashboard', icon: Home },
          { key: 'jobs', label: 'Jobs', path: '/services/my-jobs', icon: Briefcase },
          { key: 'profile', label: 'Profile', path: '/profile', icon: User },
        ]}
        activeTabPath="/services/my-jobs"
        onNavigate={onNavigate}
      />,
    )

    expect(screen.getByRole('button', { name: 'Home' })).not.toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Jobs' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Profile' })).not.toHaveAttribute('aria-current', 'page')

    fireEvent.click(screen.getByRole('button', { name: 'Profile' }))
    expect(onNavigate).toHaveBeenCalledWith('/profile')
  })
})
