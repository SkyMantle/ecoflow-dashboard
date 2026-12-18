import { randomBytes } from 'crypto'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { HttpError } from '@/lib/http-error'
import {
	createSession,
	deleteSession,
	isDeviceHidden,
	userForToken,
	type UserRecord,
} from '@/lib/db'

export const SESSION_COOKIE = 'ef_session'

export type SessionUser = Pick<UserRecord, 'id' | 'email' | 'name' | 'role'>

function toSessionUser(user: UserRecord): SessionUser {
	return { id: user.id, email: user.email, name: user.name, role: user.role }
}

export async function getCurrentUser(): Promise<SessionUser | null> {
	const jar = await cookies()
	const token = jar.get(SESSION_COOKIE)?.value
	if (!token) return null
	const user = await userForToken(token)
	return user ? toSessionUser(user) : null
}

export async function startSession(user: UserRecord) {
	const token = randomBytes(32).toString('hex')
	await createSession(user.id, token)
	const jar = await cookies()
	jar.set(SESSION_COOKIE, token, {
		httpOnly: true,
		sameSite: 'lax',
		secure: process.env.NODE_ENV === 'production',
		path: '/',
		maxAge: 14 * 24 * 60 * 60,
	})
}

export async function clearSession() {
	const jar = await cookies()
	const token = jar.get(SESSION_COOKIE)?.value
	if (token) await deleteSession(token)
	jar.delete(SESSION_COOKIE)
}

export async function requireUser() {
	const user = await getCurrentUser()
	if (!user) throw new HttpError('Потрібен вхід', 401)
	return user
}

export async function requirePageUser() {
	const user = await getCurrentUser()
	if (!user) redirect('/login')
	return user
}

export async function requirePageAdmin() {
	const user = await requirePageUser()
	if (user.role !== 'admin') redirect('/')
	return user
}

export async function assertDeviceVisible(user: SessionUser, sn: string) {
	if (user.role !== 'admin' && (await isDeviceHidden(sn))) {
		throw new HttpError('Пристрій приховано', 404)
	}
}

export function safeNextPath(value: string | null) {
	if (!value || !value.startsWith('/') || value.startsWith('//')) return '/'
	return value
}
