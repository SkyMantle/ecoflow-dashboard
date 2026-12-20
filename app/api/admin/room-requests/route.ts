import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import {
	createRoom,
	listPendingRoomRequests,
	pendingRoomRequest,
	recordAudit,
	roomNameTaken,
	setRoomRequestStatus,
} from '@/lib/db'
import { HttpError } from '@/lib/http-error'

export const dynamic = 'force-dynamic'

export async function GET() {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		return NextResponse.json({ requests: await listPendingRoomRequests() })
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function POST(request: Request) {
	try {
		const admin = await requireUser()
		if (admin.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const body = await readDecision(request)
		const pending = await pendingRoomRequest(body.id)
		if (!pending) throw new HttpError('Запит уже оброблено', 404)
		if (body.status === 'approved') {
			if (await roomNameTaken(pending.name)) {
				throw new HttpError('Кімната з такою назвою вже є', 409)
			}
			await createRoom(pending.name)
		}
		await setRoomRequestStatus(body.id, body.status)
		await recordAudit({
			userId: admin.id,
			email: admin.email,
			action: body.status === 'approved' ? 'approve_room' : 'reject_room',
			detail: pending.name,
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
	if (!id || (record.status !== 'approved' && record.status !== 'rejected')) {
		throw new HttpError('Некоректне рішення', 400)
	}
	return { id, status: record.status as 'approved' | 'rejected' }
}
