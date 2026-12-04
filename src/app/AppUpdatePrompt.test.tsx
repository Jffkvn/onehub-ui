import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '@/App'

let authStatus: 'unauthenticated' | 'authenticated'
const fetchVersion = vi.fn<typeof fetch>()

vi.mock('@/modules/auth/AuthProvider', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({ status: authStatus }),
}))

vi.mock('@/app/router', () => ({ AppRouter: () => <main>OneHub</main> }))

beforeEach(() => {
  authStatus = 'unauthenticated'
  fetchVersion.mockReset()
  vi.stubEnv('PROD', true)
  vi.stubGlobal('__ONEHUB_BUILD_VERSION__', 'build-a')
  vi.stubGlobal('fetch', fetchVersion)
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('checks on launch and announces a new live build when the app returns to the foreground', async () => {
  fetchVersion.mockResolvedValueOnce(Response.json({ version: 'build-a' }))
  await act(() => Promise.resolve(render(<App />)))
  expect(fetchVersion).toHaveBeenCalledWith('/app-version.json', expect.objectContaining({ cache: 'no-store' }))
  expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull()

  fetchVersion.mockResolvedValueOnce(Response.json({ version: 'build-b' }))
  fireEvent(document, new Event('visibilitychange'))

  expect(await screen.findByRole('status')).toHaveTextContent('A new version of OneHub is ready.')
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeVisible()
})

it('checks again after sign-in', async () => {
  fetchVersion.mockResolvedValueOnce(Response.json({ version: 'build-a' }))
  const app = render(<App />)
  await waitFor(() => expect(fetchVersion).toHaveBeenCalledTimes(1))

  fetchVersion.mockResolvedValueOnce(Response.json({ version: 'build-b' }))
  authStatus = 'authenticated'
  app.rerender(<App />)

  expect(await screen.findByRole('button', { name: 'Refresh' })).toBeVisible()
})

it('ignores an unavailable endpoint or a hosting fallback page', async () => {
  fetchVersion.mockRejectedValueOnce(new TypeError('Offline'))
  await act(() => Promise.resolve(render(<App />)))
  fetchVersion.mockResolvedValueOnce(new Response('<html>OneHub</html>'))
  await act(() => Promise.resolve(fireEvent.online(window)))

  expect(fetchVersion).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull()
})
