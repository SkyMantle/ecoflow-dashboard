import { randomUUID } from 'crypto'
import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import {
	deleteEcoflowAppAccount,
	insertEcoflowAppAccount,
	listEcoflowAppAccounts,
	recordAudit,
	savedEcoflowAppEmails,
} from '@/lib/db'
import { probeEcoflowAppLogin } from '@/lib/ecoflow-app'
import { HttpError } from '@/lib/http-error'
import { encryptSecret } from '@/lib/secret'

export const dynamic = 'force-dynamic'
export const maxDuration = 20

export async function GET() {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const accounts = await listEcoflowAppAccounts()
		return NextResponse.json({
			accounts: accounts.map(account => ({
				id: account.id,
				label: account.label,
				email: account.email,
			})),
		})
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function POST(request: Request) {
	try {
		const admin = await requireUser()
		if (admin.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const body = await readAccount(request)
		const saved = await savedEcoflowAppEmails()
		if (saved.has(body.email)) {
			throw new HttpError('Цей логін застосунку вже додано', 409)
		}
		await probeEcoflowAppLogin(body.email, body.password)
		await insertEcoflowAppAccount({
			id: randomUUID(),
			label: body.label,
			email: body.email,
			passwordEnc: encryptSecret(body.password),
		})
		await recordAudit({
			userId: admin.id,
			email: admin.email,
			action: 'add_ecoflow_app_account',
			detail: body.label,
			ok: true,
		})
		return NextResponse.json({ ok: true })
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function DELETE(request: Request) {
	try {
		const admin = await requireUser()
		if (admin.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const id = await readId(request)
		const removed = await deleteEcoflowAppAccount(id)
		if (!removed) throw new HttpError('Акаунт не знайдено', 404)
		await recordAudit({
			userId: admin.id,
			email: admin.email,
			action: 'remove_ecoflow_app_account',
			detail: id,
			ok: true,
		})
		return NextResponse.json({ ok: true })
	} catch (error) {
		return toErrorResponse(error)
	}
}

async function readAccount(request: Request) {
	let body: unknown
	try {
		body = await request.json()
	} catch {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	if (!body || typeof body !== 'object') {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	const record = body as { label?: unknown; email?: unknown; password?: unknown }
	const label = String(record.label ?? '').trim()
	const email = String(record.email ?? '').trim().toLowerCase()
	const password = String(record.password ?? '')
	if (!label || label.length > 40) {
		throw new HttpError('Вкажіть назву акаунта до 40 символів', 400)
	}
	if (!email || !email.includes('@') || email.length > 120) {
		throw new HttpError('Вкажіть пошту застосунку EcoFlow', 400)
	}
	if (password.length < 6 || password.length > 128) {
		throw new HttpError('Вкажіть пароль застосунку EcoFlow', 400)
	}
	return { label, email, password }
}

async function readId(request: Request) {
	let body: unknown
	try {
		body = await request.json()
	} catch {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	if (!body || typeof body !== 'object') {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	const id = String((body as { id?: unknown }).id ?? '')
	if (!id || id.length > 80) throw new HttpError('Некоректний акаунт', 400)
	return id
}
