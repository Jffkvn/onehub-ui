import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginPage } from './LoginPage'

const mockUseAuth = vi.fn()

vi.mock('./AuthProvider', () => ({
  useAuth: () => mockUseAuth() as unknown,
}))

describe('LoginPage (DEF-04)', () => {
  beforeEach(() => {
    mockUseAuth.mockReset()
  })

  it('starts at the role landing route after a fresh sign-in from Profile', () => {
    mockUseAuth.mockReturnValue({ status: 'authenticated' })
    render(
      <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: { pathname: '/profile' } } }]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<h1>Home</h1>} />
          <Route path="/profile" element={<h1>Profile</h1>} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('uses a phone-friendly size for both sign-in fields', () => {
    mockUseAuth.mockReturnValue({ status: 'unauthenticated' })
    render(<MemoryRouter><LoginPage /></MemoryRouter>)
    expect(screen.getByPlaceholderText('name@egypro.co.ug')).toHaveClass('text-base')
    expect(screen.getByPlaceholderText('••••••••••••')).toHaveClass('text-base')
  })

  it('displays clear inactive/unlinked account feedback when auth status is access_denied', () => {
    mockUseAuth.mockReturnValue({
      status: 'access_denied',
      signIn: vi.fn(),
    })

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      /inactive or unlinked and cannot access OneHub/i,
    )
  })

  it('displays access verification error when auth status is error', () => {
    mockUseAuth.mockReturnValue({
      status: 'error',
      signIn: vi.fn(),
    })

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(/unable to verify your workspace access/i)
  })
})
