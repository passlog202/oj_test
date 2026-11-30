import { z } from 'zod'

export const id = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => value.length < 19 || value <= '9223372036854775807')
export const questionId = id.brand<'QuestionId'>()
export const submitId = id.brand<'SubmitId'>()
export const revisionId = id.brand<'RevisionId'>()
export const userId = id.brand<'UserId'>()
export type SubmitId = z.output<typeof submitId>
