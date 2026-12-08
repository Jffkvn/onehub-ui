import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TotpChallengePage } from './TotpChallengePage'
import { TotpEnrollmentPage } from './TotpEnrollmentPage'

const mockUseAuth = vi.fn()

vi.mock('./AuthProvider', () => ({
  useAuth: () => mockUseAuth() as unknown,
}))

describe('TOTP sign-out error surfacing', () => {
  beforeEach(() => {
    mockUseAuth.mockReset()
  })

  it('shows a visible error message on TotpChallengePage when sign-out fails', async () => {
    const signOut = vi
      .fn()
      .mockRejectedValueOnce(
        new Error('Could not disconnect phone notifications on this device.'),
      )
    mockUseAuth.mockReturnValue({
      status: 'mfa_challenge_required',
      verifiedFactorId: 'factor-1',
      verifyTotp: vi.fn(),
      refreshSecurity: vi.fn(),
      signOut,
    })

    render(
      <MemoryRouter>
        <TotpChallengePage />
      </MemoryRouter>,
    )

    const button = screen.getByRole('button', { name: 'Sign out' })
    fireEvent.click(button)

    const matches = await screen.findAllByText(
      /Could not disconnect phone notifications on this device/i,
    )
    expect(matches.length).toBeGreaterThan(0)
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })
  })

  it('shows a visible error message on TotpEnrollmentPage when sign-out fails', async () => {
    const signOut = vi
      .fn()
      .mockRejectedValueOnce(
        new Error('Could not disconnect phone notifications on this device.'),
      )
    mockUseAuth.mockReturnValue({
      status: 'mfa_enrollment_required',
      enrollTotp: vi.fn().mockResolvedValue({
        factorId: 'factor-2',
        qrCode: 'data:image/png;base64,fake',
        secret: 'SECRET123',
      }),
      verifyTotp: vi.fn(),
      refreshSecurity: vi.fn(),
      signOut,
    })

    render(
      <MemoryRouter>
        <TotpEnrollmentPage />
      </MemoryRouter>,
    )

    const button = await screen.findByRole('button', { name: 'Sign out' })
    fireEvent.click(button)

    const matches = await screen.findAllByText(
      /Could not disconnect phone notifications on this device/i,
    )
    expect(matches.length).toBeGreaterThan(0)
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })
  })
})
