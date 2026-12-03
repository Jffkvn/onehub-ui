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

export const motorbikeSchema = motorbikeDetailsSchema.extend({
  id: z.string().uuid(),
  version: z.number().int().positive(),
  holder_name: z.string().nullable(),
  availability: z.enum(['unavailable', 'check_condition', 'assigned', 'available', 'check_location']),
})

export const motorbikeListSchema = motorbikeSchema.array()
export type Motorbike = z.infer<typeof motorbikeSchema>
export type MotorbikeDetails = z.infer<typeof motorbikeDetailsSchema>
