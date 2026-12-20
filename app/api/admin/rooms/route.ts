import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import {
	assignDeviceRoom,
	createRoom,
	deleteRoom,
	listRooms,
	recordAudit,
	renameRoom,
	roomNameTaken,
} from '@/lib/db'
import { HttpError } from '@/lib/http-error'
import { isInactiveRoom } from '@/lib/presence'
import { parseSerial } from '@/lib/serial'

export const dynamic = 'force-dynamic'

export async function GET() {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		return NextResponse.json({ rooms: await listRooms() })
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function POST(request: Request) {
	try {
		const admin = await requireAdmin()
		const body = await readJson(request)
		if (body.sn !== undefined) {
			const sn = parseSerial(String(body.sn ?? ''))
			const roomId = body.roomId === null || body.roomId === '' ? null : String(body.roomId)
			if (!sn) throw new HttpError('Некоректний серійний номер', 400)
			try {
				await assignDeviceRoom(sn, roomId)
			} catch {
				throw new HttpError('Кімнату не знайдено', 404)
			}
			await recordAudit({
				userId: admin.id,
				email: admin.email,
				action: 'assign_device',
				sn,
				detail: roomId ?? 'без кімнати',
				ok: true,
			})
			return NextResponse.json({ ok: true })
		}

		const name = readName(body.name)
		if (await roomNameTaken(name)) throw new HttpError('Кімната з такою назвою вже є', 409)
		const room = await createRoom(name)
		await recordAudit({
			userId: admin.id,
			email: admin.email,
			action: 'create_room',
			detail: name,
			ok: true,
		})
		return NextResponse.json({ room })
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function PATCH(request: Request) {
	try {
		const admin = await requireAdmin()
		const body = await readJson(request)
		const id = String(body.id ?? '')
		const name = readName(body.name)
		if (!id) throw new HttpError('Некоректна кімната', 400)
		if (await roomNameTaken(name, id)) {
			throw new HttpError('Кімната з такою назвою вже є', 409)
		}
		const updated = await renameRoom(id, name)
		if (!updated) throw new HttpError('Кімнату не знайдено', 404)
		await recordAudit({
			userId: admin.id,
			email: admin.email,
			action: 'rename_room',
			detail: name,
			ok: true,
		})
		return NextResponse.json({ ok: true })
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function DELETE(request: Request) {
	try {
		const admin = await requireAdmin()
		const body = await readJson(request)
		const id = String(body.id ?? '')
		if (!id) throw new HttpError('Некоректна кімната', 400)
		if (await isInactiveRoom(id)) {
			throw new HttpError('Кімнату «Неактивні» не можна видалити', 400)
		}
		const removed = await deleteRoom(id)
		if (!removed) throw new HttpError('Кімнату не знайдено', 404)
		await recordAudit({
			userId: admin.id,
			email: admin.email,
			action: 'delete_room',
			detail: id,
			ok: true,
		})
		return NextResponse.json({ ok: true })
	} catch (error) {
		return toErrorResponse(error)
	}
}

async function requireAdmin() {
	const user = await requireUser()
	if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
	return user
}

async function readJson(request: Request) {
	let body: unknown
	try {
		body = await request.json()
	} catch {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	return body as { id?: unknown; name?: unknown; sn?: unknown; roomId?: unknown }
}

function readName(value: unknown) {
	const name = String(value ?? '').trim()
	if (!name || name.length > 40) {
		throw new HttpError('Вкажіть назву кімнати до 40 символів', 400)
	}
	return name
}
