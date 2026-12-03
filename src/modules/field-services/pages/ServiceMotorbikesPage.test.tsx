import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ServiceMotorbikesPage } from './ServiceMotorbikesPage'
import { ToastProvider } from '@/components/ui/Toast'

const { rpc, permissions } = vi.hoisted(() => ({ rpc: vi.fn(), permissions: ['service_requests.read', 'service_requests.dispatch'] }))
vi.mock('@/lib/supabase/client', () => ({ getSupabaseClient: () => ({ rpc }) }))
vi.mock('@/modules/auth/AuthProvider', () => ({
  useAuth: () => ({
    status: 'authenticated', authEpoch: 1, session: { userId: 'dispatcher' },
    access: { profile: { id: 'dispatcher' }, permissionKeys: permissions },
  }),
  useHasPermission: (key: string) => permissions.includes(key),
}))

it('registers a bike with the plate as the only required setup field', async () => {
  rpc.mockImplementation((fn: string) => Promise.resolve({
    error: null,
    data: fn === 'rpc_service_save_motorbike'
      ? { request_id: 'a1111111-1111-4111-8111-111111111111', replayed: false, operation_type: 'service_save_motorbike', result: {} }
      : [],
  }))
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><ServiceMotorbikesPage /></ToastProvider></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Add motorbike' }))
  fireEvent.change(screen.getByLabelText(/number plate/i), { target: { value: 'UAB 123C' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save motorbike' }))
  await waitFor(() => {
    const call = rpc.mock.calls.find(([name]) => name === 'rpc_service_save_motorbike')
    expect(call?.[1]).toMatchObject({
      p_details: { number_plate: 'UAB 123C', holder_profile_id: null, condition: 'unassessed' },
    })
  })
  expect(await screen.findByText('Motorbike saved')).toBeInTheDocument()
})


it('shows dispatch the current holder, workplace and unavailable status on a read-only register', async () => {
  const dispatchPermission = permissions.pop()
  try {
    rpc.mockImplementation((fn: string) => Promise.resolve({ error: null, data: fn === 'rpc_service_list_motorbikes' ? [{
      id: 'a1111111-1111-4111-8111-111111111111', number_plate: 'UAB 123C',
      make_model: 'Honda 125', chassis_number: null, holder_profile_id: 'a2222222-2222-4222-8222-222222222222',
      holder_name: 'Technician Example', parking: 'workplace', parking_site: 'Kampala depot', condition: 'out_of_service',
      condition_note: 'Awaiting repair', availability: 'unavailable', version: 2,
    }] : [] }))
    render(<QueryClientProvider client={new QueryClient()}><ToastProvider><ServiceMotorbikesPage /></ToastProvider></QueryClientProvider>)
    expect(await screen.findByRole('heading', { name: 'UAB 123C' })).toBeInTheDocument()
    expect(screen.getByText('Technician Example')).toBeInTheDocument()
    expect(screen.getByText('Kampala depot')).toBeInTheDocument()
    expect(screen.getByText('Unavailable')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add motorbike' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit UAB 123C' })).not.toBeInTheDocument()
  } finally {
    if (dispatchPermission) permissions.push(dispatchPermission)
  }
})
