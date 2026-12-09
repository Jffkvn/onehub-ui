import { z } from 'zod'

export const motorbikeParkingSchema = z.enum(['unconfirmed', 'workplace', 'overnight', 'in_field'])
export const motorbikeConditionSchema = z.enum(['unassessed', 'good', 'needs_attention', 'out_of_service'])

export const motorbikeDetailsSchema = z.object({
  number_plate: z.string(),
  make_model: z.string().nullable(),
  chassis_number: z.string().nullable(),
  holder_profile_id: z.string().uuid().nullable(),
  parking: motorbikeParkingSchema,
  parking_site: z.string().nullable(),
  condition: motorbikeConditionSchema,
  condition_note: z.string().nullable(),
})

export const motorbikePhotoAngles = ['front', 'right', 'rear', 'left'] as const

export const motorbikeCaptureSchema = z.object({
  id: z.string().uuid(),
  recorded_at: z.string(),
  parking: z.enum(['workplace', 'overnight']).nullable(),
  condition: motorbikeConditionSchema,
  condition_note: z.string().nullable(),
  photo_prefix: z.string(),
})
export type MotorbikeCapture = z.infer<typeof motorbikeCaptureSchema>

export const motorbikeKit = ['keys', 'helmet', 'lock', 'carrier'] as const

export const motorbikeHandoverSchema = z.object({
  id: z.string().uuid(),
  from_profile_id: z.string().uuid().nullable(),
  to_profile_id: z.string().uuid().nullable(),
  requested_by: z.string().uuid(),
  from_name: z.string().nullable(),
  to_name: z.string().nullable(),
  status: z.enum(['pending', 'accepted', 'declined', 'cancelled']),
  requested_at: z.string(),
  responded_at: z.string().nullable(),
  odometer_km: z.number().int().nullable(),
  odometer_note: z.string().nullable(),
  condition: motorbikeConditionSchema.nullable(),
  condition_note: z.string().nullable(),
  missing_kit: z.array(z.enum(motorbikeKit)).nullable(),
  photo_path: z.string().nullable(),
  condition_capture: motorbikeCaptureSchema.nullish(),
})

export const motorbikeRecipientsSchema = z.array(z.object({ id: z.string().uuid(), name: z.string() }))

export const motorbikeSchema = motorbikeDetailsSchema.extend({
  id: z.string().uuid(),
  version: z.number().int().positive(),
  holder_name: z.string().nullable(),
  odometer_km: z.number().int().nullish(),
  missing_kit: z.array(z.enum(motorbikeKit)).default([]),
  pending_handover: motorbikeHandoverSchema.nullish(),
  handover_history: z.array(motorbikeHandoverSchema).default([]),
  parking_condition_history: z.array(motorbikeCaptureSchema).default([]),
  availability: z.enum(['unavailable', 'check_condition', 'assigned', 'available', 'check_location']),
})

export const motorbikeListSchema = motorbikeSchema.array()
export type Motorbike = z.infer<typeof motorbikeSchema>
export type MotorbikeDetails = z.infer<typeof motorbikeDetailsSchema>

export const motorbikeRequestSchema = z.object({
  id: z.string().uuid(),
  technician_id: z.string().uuid(),
  technician_name: z.string(),
  note: z.string().nullable(),
  status: z.enum(['requested', 'fulfilled', 'declined', 'cancelled']),
  requested_at: z.string(),
  resolved_at: z.string().nullable(),
  resolved_by_name: z.string().nullable(),
  decision_note: z.string().nullable(),
  bike_id: z.string().uuid().nullable(),
  bike_plate: z.string().nullable(),
  handover_id: z.string().uuid().nullable(),
})

export const motorbikeRequestListSchema = motorbikeRequestSchema.array()
export type MotorbikeRequest = z.infer<typeof motorbikeRequestSchema>

