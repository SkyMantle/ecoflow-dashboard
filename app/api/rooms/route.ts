import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import {
	canCreateRooms,
	createRoom,
	createRoomRequest,
	recordAudit,
	roomNameTaken,
} from '@/lib/db'
import { HttpError } from '@/lib/http-error'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
	try {
		const user = await requireUser()
		const name = await readName(request)
		if (await roomNameTaken(name)) {
			throw new HttpError('Кімната з такою назвою вже є', 409)
		}
		if (user.role === 'admin' || (await canCreateRooms(user.id))) {
			await createRoom(name)
			await recordAudit({
				userId: user.id,
				email: user.email,
				action: 'create_room',
				detail: name,
				ok: true,
			})
			return NextResponse.json({ ok: true, created: true })
		}
		await createRoomRequest({ name, userId: user.id, email: user.email })
		await recordAudit({
			userId: user.id,
			email: user.email,
			action: 'request_room',
			detail: name,
			ok: true,
		})
		return NextResponse.json({ ok: true, created: false })
	} catch (error) {
		return toErrorResponse(error)
	}
}

async function readName(request: Request) {
	let body: unknown
	try {
		body = await request.json()
	} catch {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	if (!body || typeof body !== 'object') {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	const name = String((body as { name?: unknown }).name ?? '').trim()
	if (!name || name.length > 40) {
		throw new HttpError('Вкажіть назву кімнати до 40 символів', 400)
	}
	return name
}
