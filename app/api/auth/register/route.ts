import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { createUser, getUserByEmail, recordAudit } from '@/lib/db'
import { HttpError } from '@/lib/http-error'
import { notifyPendingUser } from '@/lib/mail'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
	try {
		const body = await readRegistration(request)
		if (await getUserByEmail(body.email)) {
			throw new HttpError('Ця пошта вже зареєстрована', 409)
		}
		const user = await createUser({
			email: body.email,
			name: body.name,
			password: body.password,
		})
		let mailed = false
		if (user.status === 'pending') {
			try {
				mailed = await notifyPendingUser(user)
			} catch {
				mailed = false
			}
		}
		await recordAudit({
			userId: user.id,
			email: user.email,
			action: 'register',
			detail: user.status === 'pending' ? (mailed ? 'лист надіслано' : 'без листа') : null,
			ok: true,
		})
		return NextResponse.json({ ok: true, pending: user.status === 'pending' })
	} catch (error) {
		return toErrorResponse(error)
	}
}

async function readRegistration(request: Request) {
	let body: unknown
	try {
		body = await request.json()
	} catch {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	if (!body || typeof body !== 'object') {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	const record = body as { email?: unknown; password?: unknown; name?: unknown }
	const email = String(record.email ?? '').trim().toLowerCase()
	const password = String(record.password ?? '')
	const name = String(record.name ?? '').trim().slice(0, 80)
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
		throw new HttpError('Вкажіть коректну пошту', 400)
	}
	if (password.length < 8) {
		throw new HttpError('Пароль має містити щонайменше 8 символів', 400)
	}
	return { email, password, name: name || email }
}
