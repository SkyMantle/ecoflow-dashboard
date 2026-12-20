import { randomUUID } from 'crypto'
import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import {
	deleteEcoflowAccount,
	insertEcoflowAccount,
	recordAudit,
	savedEcoflowAccessKeys,
} from '@/lib/db'
import {
	listEcoflowAccounts,
	maskAccessKey,
	probeEcoflowAccount,
} from '@/lib/ecoflow'
import { HttpError } from '@/lib/http-error'
import { encryptSecret } from '@/lib/secret'

export const dynamic = 'force-dynamic'

export async function GET() {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const { accounts, warnings } = await listEcoflowAccounts()
		return NextResponse.json({
			accounts: accounts.map(account => ({
				id: account.id,
				label: account.label,
				accessKey: maskAccessKey(account.accessKey),
				source: account.source,
			})),
			warnings,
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
		const envKey = process.env.ECOFLOW_ACCESS_KEY?.trim()
		const saved = await savedEcoflowAccessKeys()
		if (body.accessKey === envKey || saved.has(body.accessKey)) {
			throw new HttpError('Цей Access Key уже підключено', 409)
		}
		const deviceCount = await probeEcoflowAccount(body.accessKey, body.secretKey)
		await insertEcoflowAccount({
			id: randomUUID(),
			label: body.label,
			accessKey: body.accessKey,
			secretEnc: encryptSecret(body.secretKey),
		})
		await recordAudit({
			userId: admin.id,
			email: admin.email,
			action: 'add_ecoflow_account',
			detail: body.label,
			ok: true,
		})
		return NextResponse.json({ ok: true, deviceCount })
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function DELETE(request: Request) {
	try {
		const admin = await requireUser()
		if (admin.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const id = await readId(request)
		if (id === 'env') throw new HttpError('Основний акаунт прибирається лише зі змінних середовища', 400)
		const removed = await deleteEcoflowAccount(id)
		if (!removed) throw new HttpError('Акаунт не знайдено', 404)
		await recordAudit({
			userId: admin.id,
			email: admin.email,
			action: 'remove_ecoflow_account',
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
	const record = body as { label?: unknown; accessKey?: unknown; secretKey?: unknown }
	const label = String(record.label ?? '').trim()
	const accessKey = String(record.accessKey ?? '').trim()
	const secretKey = String(record.secretKey ?? '').trim()
	if (!label || label.length > 40) {
		throw new HttpError('Вкажіть назву акаунта до 40 символів', 400)
	}
	if (
		accessKey.length < 8 ||
		accessKey.length > 128 ||
		secretKey.length < 8 ||
		secretKey.length > 128 ||
		/\s/.test(accessKey) ||
		/\s/.test(secretKey)
	) {
		throw new HttpError('Ключі мають бути без пробілів', 400)
	}
	return { label, accessKey, secretKey }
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
