import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ServiceMotorbikesPage } from './ServiceMotorbikesPage'
import { ToastProvider } from '@/components/ui/Toast'

const { rpc, upload, permissions, acting } = vi.hoisted(() => ({
  rpc: vi.fn(), upload: vi.fn(), permissions: ['inventory.read', 'inventory.issue'], acting: { id: 'warehouse' },
}))
vi.mock('@/lib/supabase/client', () => ({ getSupabaseClient: () => ({ rpc, storage: { from: () => ({ upload }) } }) }))
vi.mock('@/modules/auth/AuthProvider', () => ({
  useAuth: () => ({
    status: 'authenticated', authEpoch: 1, session: { userId: acting.id },
    access: { profile: { id: acting.id }, permissionKeys: permissions },
  }),
  useHasPermission: (key: string) => permissions.includes(key),
}))

const captureId = 'a5555555-5555-4555-8555-555555555555'
const stop = vi.fn()
const camera = vi.fn()

beforeEach(() => {
  rpc.mockClear()
  upload.mockReset().mockResolvedValue({ error: null })
  stop.mockClear()
  camera.mockReset().mockResolvedValue({ getTracks: () => [{ stop }] })
  vi.stubGlobal('navigator', Object.create(navigator, { mediaDevices: { value: { getUserMedia: camera } } }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(new Blob(['photo'], { type: 'image/jpeg' })))
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:https://test.invalid/photo' }
    static revokeObjectURL() {}
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function captureFourPhotos() {
  fireEvent.click(screen.getByRole('button', { name: 'Open camera' }))
  const video = await screen.findByLabelText('Live camera preview')
  expect(camera).toHaveBeenCalledWith({ audio: false, video: { facingMode: { ideal: 'environment' } } })
  Object.defineProperties(video, { videoWidth: { value: 800 }, videoHeight: { value: 600 } })
  fireEvent.playing(video)
  for (const angle of ['front', 'right', 'rear', 'left']) {
    fireEvent.click(await screen.findByRole('button', { name: `Take ${angle} photo` }))
  }
  expect(await screen.findByText('4 of 4 captured')).toBeInTheDocument()
  expect(stop).toHaveBeenCalledTimes(1)
}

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
  const issuePermission = permissions.pop()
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
    if (issuePermission) permissions.push(issuePermission)
  }
})

it('lets dispatch send a pool bike to a named recipient for confirmation', async () => {
  const bikeId = 'a3333333-3333-4333-8333-333333333333'
  const technician = 'a2222222-2222-4222-8222-222222222222'
  rpc.mockImplementation((fn: string) => Promise.resolve({
    error: null,
    data: fn === 'rpc_service_list_motorbike_requests' ? [] : fn === 'rpc_service_list_motorbikes' ? [{
      id: bikeId, number_plate: 'UAB 456C', make_model: null, chassis_number: null, holder_profile_id: null,
      holder_name: null, parking: 'workplace', parking_site: 'Kampala depot', condition: 'good',
      condition_note: null, availability: 'available', version: 1,
    }] : fn === 'rpc_service_begin_motorbike_capture' ? captureId : fn === 'rpc_service_motorbike_recipients' ? [{ id: technician, name: 'Pilot technician' }] :
      { request_id: 'a1111111-1111-4111-8111-111111111111', replayed: false, operation_type: 'service_motorbike_action', result: {} },
  }))
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><ServiceMotorbikesPage /></ToastProvider></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Hand over UAB 456C' }))
  const recipient = await screen.findByRole('option', { name: 'Pilot technician' })
  expect(recipient).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText(/recipient/i), { target: { value: technician } })
  expect(screen.getByRole('button', { name: 'Send handover' })).toBeDisabled()
  expect(document.querySelector('input[type=file]')).toBeNull()
  await captureFourPhotos()
  fireEvent.click(screen.getByRole('button', { name: 'Send handover' }))
  await waitFor(() => expect(rpc.mock.calls.find(([name]) => name === 'rpc_service_motorbike_action')?.[1]).toMatchObject({
    p_bike_id: bikeId, p_action: 'offer', p_details: { to_profile_id: technician, condition_capture_id: captureId, condition: 'good' },
  }))
  expect(upload.mock.calls.map(([path]) => String(path).split('/').at(-1))).toEqual([
    'front.jpg', 'right.jpg', 'rear.jpg', 'left.jpg',
  ])
})


it('lets the named technician accept the bike and keep it overnight', async () => {
  const original = permissions.slice()
  permissions.splice(0, permissions.length, 'service_visits.work_assigned')
  acting.id = 'a2222222-2222-4222-8222-222222222222'
  const bikeId = 'a3333333-3333-4333-8333-333333333333'
  const offer = 'a4444444-4444-4444-8444-444444444444'
  let accepted = false
  try {
    rpc.mockImplementation((fn: string) => {
      if (fn === 'rpc_service_begin_motorbike_capture') return Promise.resolve({ error: null, data: captureId })
      if (fn === 'rpc_service_list_motorbike_requests') return Promise.resolve({ error: null, data: [] })
      if (fn === 'rpc_service_motorbike_action') {
        accepted = true
        return Promise.resolve({ error: null, data: {
          request_id: 'a1111111-1111-4111-8111-111111111111', replayed: false, operation_type: 'service_motorbike_action', result: {},
        } })
      }
      return Promise.resolve({ error: null, data: [{
        id: bikeId, number_plate: 'UBA 500A', make_model: null, chassis_number: null,
        holder_profile_id: accepted ? acting.id : null, holder_name: accepted ? 'Pilot technician' : null,
        parking: 'workplace', parking_site: 'Kampala depot', condition: 'good', condition_note: null,
        availability: accepted ? 'assigned' : 'available', version: 1, odometer_km: 500,
        pending_handover: accepted ? null : {
          id: offer, from_profile_id: null, to_profile_id: acting.id, requested_by: 'a5555555-5555-4555-8555-555555555555',
          from_name: null, to_name: 'Pilot technician', status: 'pending', requested_at: '2026-12-01T10:00:00Z',
          responded_at: null, odometer_km: null, odometer_note: null, condition: null, condition_note: null, missing_kit: null, photo_path: null,
        },
      }] })
    })
    render(<QueryClientProvider client={new QueryClient()}><ToastProvider><ServiceMotorbikesPage /></ToastProvider></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Accept bike' }))
    expect(screen.getByText('Last reading: 500 km')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Odometer/), { target: { value: '530' } })
    fireEvent.click(screen.getByLabelText('I checked the bike and kit'))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm receipt' }))
    const park = await screen.findByRole('button', { name: 'Record parking' })
    expect(rpc.mock.calls.find(([name, args]) => name === 'rpc_service_motorbike_action' && (args as {p_action: string}).p_action === 'accept')?.[1]).toMatchObject({
      p_bike_id: bikeId, p_details: { handover_id: offer, odometer_km: 530, condition_checked: true },
    })
    fireEvent.click(park)
    fireEvent.change(screen.getByLabelText('Where will the bike stay?'), { target: { value: 'overnight' } })
    expect(screen.getByRole('button', { name: 'Save parking' })).toBeDisabled()
    await captureFourPhotos()
    upload.mockRejectedValueOnce(new Error('Upload response lost'))
      .mockResolvedValueOnce({ error: { status: 400, statusCode: 'Duplicate', message: 'The resource already exists' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save parking' }))
    expect(await screen.findByText('Upload response lost')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save parking' }))
    await waitFor(() => expect(rpc.mock.calls.find(([name, args]) => name === 'rpc_service_motorbike_action' && (args as {p_action: string}).p_action === 'park')?.[1]).toMatchObject({
      p_bike_id: bikeId, p_details: { parking: 'overnight', condition_capture_id: captureId },
    }))
  } finally {
    permissions.splice(0, permissions.length, ...original)
    acting.id = 'warehouse'
  }
})

it('lets a Fixed Internet technician submit and cancel a motorbike request', async () => {
  const original = permissions.slice()
  permissions.splice(0, permissions.length, 'service_visits.work_assigned')
  acting.id = 'a2222222-2222-4222-8222-222222222222'
  const reqId = 'a6666666-6666-4666-8666-666666666666'
  let openReq = false
  try {
    rpc.mockImplementation((fn: string) => {
      if (fn === 'rpc_service_request_motorbike') {
        openReq = true
        return Promise.resolve({
          error: null,
          data: { request_id: 'a1111111-1111-4111-8111-111111111111', replayed: false, operation_type: 'service_motorbike_request', result: { id: reqId } },
        })
      }
      if (fn === 'rpc_service_resolve_motorbike_request') {
        openReq = false
        return Promise.resolve({
          error: null,
          data: { request_id: 'a1111111-1111-4111-8111-111111111112', replayed: false, operation_type: 'service_motorbike_request_resolve', result: { id: reqId, status: 'cancelled' } },
        })
      }
      if (fn === 'rpc_service_list_motorbike_requests') {
        return Promise.resolve({
          error: null,
          data: openReq ? [{
            id: reqId, technician_id: acting.id, technician_name: 'Pilot technician',
            note: 'Kololo fiber visits', status: 'requested', requested_at: '2026-12-09T10:00:00Z',
            resolved_at: null, resolved_by_name: null, decision_note: null, bike_id: null, bike_plate: null, handover_id: null,
          }] : [],
        })
      }
      return Promise.resolve({ error: null, data: [] })
    })

    render(<QueryClientProvider client={new QueryClient()}><ToastProvider><ServiceMotorbikesPage /></ToastProvider></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Request motorbike' }))
    fireEvent.change(screen.getByLabelText(/Note for Warehouse/i), { target: { value: 'Kololo fiber visits' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }))

    await waitFor(() => expect(rpc.mock.calls.find(([n]) => n === 'rpc_service_request_motorbike')?.[1]).toMatchObject({
      p_note: 'Kololo fiber visits',
    }))
    expect(await screen.findByText('Pending Warehouse')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }))
    await waitFor(() => expect(rpc.mock.calls.find(([n]) => n === 'rpc_service_resolve_motorbike_request')?.[1]).toMatchObject({
      p_motorbike_request_id: reqId, p_action: 'cancel',
    }))
  } finally {
    permissions.splice(0, permissions.length, ...original)
    acting.id = 'warehouse'
  }
})

it('lets Warehouse fulfill a motorbike request with 4 photos or decline it', async () => {
  const bikeId = 'a3333333-3333-4333-8333-333333333333'
  const techId = 'a2222222-2222-4222-8222-222222222222'
  const reqId = 'a7777777-7777-4777-8777-777777777777'

  rpc.mockImplementation((fn: string) => {
    if (fn === 'rpc_service_list_motorbikes') {
      return Promise.resolve({
        error: null,
        data: [{
          id: bikeId, number_plate: 'UAB 789D', make_model: 'Bajaj Boxer', chassis_number: null,
          holder_profile_id: null, holder_name: null, parking: 'workplace', parking_site: 'HQ Warehouse',
          condition: 'good', condition_note: null, availability: 'available', version: 1,
        }],
      })
    }
    if (fn === 'rpc_service_list_motorbike_requests') {
      return Promise.resolve({
        error: null,
        data: [{
          id: reqId, technician_id: techId, technician_name: 'Isaac Tech',
          note: 'Urgent fault visits', status: 'requested', requested_at: '2026-12-09T10:05:00Z',
          resolved_at: null, resolved_by_name: null, decision_note: null, bike_id: null, bike_plate: null, handover_id: null,
        }],
      })
    }
    if (fn === 'rpc_service_begin_motorbike_capture') return Promise.resolve({ error: null, data: captureId })
    return Promise.resolve({
      error: null,
      data: { request_id: 'a1111111-1111-4111-8111-111111111113', replayed: false, operation_type: 'service_motorbike_action', result: {} },
    })
  })

  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><ServiceMotorbikesPage /></ToastProvider></QueryClientProvider>)
  expect(await screen.findByText('Isaac Tech')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Assign & hand over' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Continue to handover' }))
  await captureFourPhotos()
  fireEvent.click(screen.getByRole('button', { name: 'Send handover' }))

  await waitFor(() => expect(rpc.mock.calls.find(([n]) => n === 'rpc_service_motorbike_action')?.[1]).toMatchObject({
    p_bike_id: bikeId,
    p_action: 'offer',
    p_details: { to_profile_id: techId, request_id: reqId, condition_capture_id: captureId, condition: 'good' },
  }))
})
