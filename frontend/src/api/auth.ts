import { z } from 'zod'
import { core, paginated, RequestError, unpack } from './client'
import { userId } from './types'
import type { components } from './generated/oj-core'
import { useSessionStore } from '../stores/session'

export type Credentials = components['schemas']['Credentials']
export const sessionUserSchema = z
  .object({
    id: userId,
    userName: z.string(),
    userRole: z.enum(['user', 'admin']),
  })
  .transform(({ id, userName, userRole }) => ({ userId: id, userName, role: userRole }))
export type SessionUser = z.output<typeof sessionUserSchema>
type UserRegistration = components['schemas']['Registration']
type ProfileUpdate = components['schemas']['ProfileUpdate']
const publicFields = z.object({
  id: userId,
  userName: z.string(),
  userAvatar: z.string().nullable(),
  userProfile: z.string().nullable(),
})
const userProfile = publicFields.transform(({ id, ...fields }) => ({ userId: id, ...fields }))
const privateProfile = publicFields
  .extend({
    userAccount: z.string(),
    userRole: z.enum(['user', 'admin']),
  })
  .transform(({ id, userRole, ...fields }) => ({ userId: id, role: userRole, ...fields }))

const sessionPayloadSchema = z.object({ token: z.string().min(1), user: sessionUserSchema })

export async function register(body: UserRegistration) {
  return unpack(
    await core.POST('/api/user/register', {
      body,
      parseAs: 'text',
      signal: AbortSignal.timeout(10000),
    }),
    z.union([sessionPayloadSchema, z.null()]),
  )
}

export async function login(credentials: Credentials) {
  return unpack(
    await core.POST('/api/user/login', {
      body: credentials,
      parseAs: 'text',
      signal: AbortSignal.timeout(10000),
    }),
    sessionPayloadSchema,
  )
}

export async function revokeSession(token: string) {
  unpack(
    await core.POST('/api/user/logout', {
      headers: { Authorization: 'Bearer ' + token },
      parseAs: 'text',
      signal: AbortSignal.timeout(10000),
    }),
    z.null(),
  )
}

export async function fetchSessionProfile(signal: AbortSignal): Promise<SessionUser> {
  const session = useSessionStore()
  const profile = unpack(
    await session.read(signal, (opts) =>
      core.GET('/api/user/current', { ...opts, cache: 'no-store' }),
    ),
    privateProfile,
  )
  return {
    userId: profile.userId,
    userName: profile.userName,
    role: profile.role,
  }
}

export async function getCurrentUser(signal: AbortSignal) {
  const session = useSessionStore()
  const expected = session.user?.userId
  return unpack(
    await session.read(signal, (opts) =>
      core.GET('/api/user/current', { ...opts, cache: 'no-store' }),
    ),
    privateProfile.refine((user) => !expected || user.userId === expected),
  )
}

export async function getUser(id: string, signal: AbortSignal) {
  const requested = userId.safeParse(id)
  if (!requested.success) throw new RequestError('用户编号无效', 400)
  return unpack(
    await useSessionStore().read(signal, (opts) =>
      core.GET('/api/user/{id}', { ...opts, params: { path: { id: requested.data } } }),
    ),
    userProfile.refine((user) => user.userId === requested.data),
  )
}

export async function updateProfile(body: ProfileUpdate, signal: AbortSignal) {
  const session = useSessionStore()
  const expected = session.user?.userId
  return unpack(
    await session.read(signal, (opts) => core.PUT('/api/user/profile', { ...opts, body })),
    userProfile.refine((user) => !expected || user.userId === expected),
  )
}

export async function listUsers(current: number, signal: AbortSignal) {
  return unpack(
    await useSessionStore().read(signal, (opts) =>
      core.GET('/api/user/list', {
        ...opts,
        cache: 'no-store',
        params: { query: { current, pageSize: 20 } },
      }),
    ),
    paginated(privateProfile),
  )
}
