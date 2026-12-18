import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import { listPendingUsers, recordAudit, setUserStatus } from '@/lib/db'
import { HttpError } from '@/lib/http-error'

export const dynamic = 'force-dynamic'

export async function GET() {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		return NextResponse.json({ users: await listPendingUsers() })
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function POST(request: Request) {
	try {
		const admin = await requireUser()
		if (admin.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const body = await readDecision(request)
		const updated = await setUserStatus(body.id, body.status)
		if (!updated) throw new HttpError('Запит уже оброблено', 404)
		await recordAudit({
			userId: admin.id,
			email: admin.email,
			action: body.status === 'active' ? 'approve_user' : 'reject_user',
			detail: body.id,
			ok: true,
		})
		return NextResponse.json({ ok: true })
	} catch (error) {
		return toErrorResponse(error)
	}
}

async function readDecision(request: Request) {
	let body: unknown
	try {
		body = await request.json()
	} catch {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	if (!body || typeof body !== 'object') {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	const record = body as { id?: unknown; status?: unknown }
	const id = String(record.id ?? '')
	if (!id || (record.status !== 'active' && record.status !== 'rejected')) {
		throw new HttpError('Некоректне рішення', 400)
	}
	return { id, status: record.status as 'active' | 'rejected' }
}
