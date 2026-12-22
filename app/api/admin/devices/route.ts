import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import { hiddenSerials, recordAudit, setDeviceHidden, setDeviceName } from '@/lib/db'
import { getDeviceList } from '@/lib/ecoflow'
import { placeDevices } from '@/lib/rooms'
import { HttpError } from '@/lib/http-error'
import { parseSerial } from '@/lib/serial'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function GET() {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const hidden = await hiddenSerials()
		const listed = await getDeviceList()
		const placed = await placeDevices(listed.devices)
		return NextResponse.json({
			devices: placed.devices.map(device => ({
				...device,
				hidden: hidden.has(device.sn),
			})),
			rooms: placed.rooms,
			warnings: listed.warnings,
		})
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function POST(request: Request) {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const body = await readVisibility(request)
		await setDeviceHidden(body.sn, body.hidden, user.id)
		await recordAudit({
			userId: user.id,
			email: user.email,
			action: body.hidden ? 'hide_device' : 'show_device',
			sn: body.sn,
			ok: true,
		})
		return NextResponse.json({ ok: true })
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function PATCH(request: Request) {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const body = await readName(request)
		await setDeviceName(body.sn, body.name)
		await recordAudit({
			userId: user.id,
			email: user.email,
			action: 'rename_device',
			sn: body.sn,
			detail: body.name ?? 'назва EcoFlow',
			ok: true,
		})
		return NextResponse.json({ ok: true })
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
	const record = body as { sn?: unknown; name?: unknown }
	const sn = String(record.sn ?? '')
	if (!parseSerial(sn)) throw new HttpError('Некоректний серійний номер', 400)
	const raw = String(record.name ?? '').trim()
	if (raw.length > 40) throw new HttpError('Назва до 40 символів', 400)
	return { sn, name: raw || null }
}

async function readVisibility(request: Request) {
	let body: unknown
	try {
		body = await request.json()
	} catch {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	if (!body || typeof body !== 'object') {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	const record = body as { sn?: unknown; hidden?: unknown }
	const sn = String(record.sn ?? '')
	if (!parseSerial(sn) || typeof record.hidden !== 'boolean') {
		throw new HttpError('Некоректні дані пристрою', 400)
	}
	return { sn, hidden: record.hidden }
}
