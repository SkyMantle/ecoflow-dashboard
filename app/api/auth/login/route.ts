import { NextResponse } from 'next/server'
import { startSession } from '@/lib/auth'
import { getUserByEmail, recordAudit, verifyPassword } from '@/lib/db'
import { HttpError } from '@/lib/http-error'
import { toErrorResponse } from '@/lib/api-error'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
	return NextResponse.redirect(new URL('/login', request.url))
}

export async function POST(request: Request) {
	try {
		const body = await readCredentials(request)
		const user = await getUserByEmail(body.email)
		if (!user?.passwordHash || !verifyPassword(body.password, user.passwordHash)) {
			await recordAudit({
				email: body.email,
				action: 'login_failed',
				ok: false,
			})
			throw new HttpError('Невірна пошта або пароль', 401)
		}
		if (user.status !== 'active') {
			await recordAudit({
				userId: user.id,
				email: user.email,
				action: 'login_failed',
				detail: user.status,
				ok: false,
			})
			throw new HttpError(
				user.status === 'pending'
					? 'Обліковий запис очікує підтвердження адміністратора'
					: 'Доступ відхилено',
				403,
			)
		}
		await startSession(user)
		await recordAudit({
			userId: user.id,
			email: user.email,
			action: 'login',
			ok: true,
		})
		return NextResponse.json({ ok: true })
	} catch (error) {
		return toErrorResponse(error)
	}
}

async function readCredentials(request: Request) {
	let body: unknown
	try {
		body = await request.json()
	} catch {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	if (!body || typeof body !== 'object') {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	const email = String((body as { email?: unknown }).email ?? '')
		.trim()
		.toLowerCase()
	const password = String((body as { password?: unknown }).password ?? '')
	if (!email.includes('@') || !password) {
		throw new HttpError('Вкажіть пошту і пароль', 400)
	}
	return { email, password }
}
