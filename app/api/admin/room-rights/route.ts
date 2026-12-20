import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import { listRoomRights, recordAudit, setCanCreateRooms } from '@/lib/db'
import { HttpError } from '@/lib/http-error'

export const dynamic = 'force-dynamic'

export async function GET() {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		return NextResponse.json({ users: await listRoomRights() })
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function POST(request: Request) {
	try {
		const admin = await requireUser()
		if (admin.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const body = await readBody(request)
		await setCanCreateRooms(body.id, body.allowed)
		await recordAudit({
			userId: admin.id,
			email: admin.email,
			action: body.allowed ? 'grant_room_right' : 'revoke_room_right',
			detail: body.id,
			ok: true,
		})
		return NextResponse.json({ ok: true })
	} catch (error) {
		return toErrorResponse(error)
	}
}

async function readBody(request: Request) {
	let body: unknown
	try {
		body = await request.json()
	} catch {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	if (!body || typeof body !== 'object') {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	const record = body as { id?: unknown; allowed?: unknown }
	const id = String(record.id ?? '')
	if (!id || typeof record.allowed !== 'boolean') {
		throw new HttpError('Некоректні дані', 400)
	}
	return { id, allowed: record.allowed }
}
