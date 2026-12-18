import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import { hiddenSerials, recordAudit, setDeviceHidden } from '@/lib/db'
import { getDeviceList } from '@/lib/ecoflow'
import { HttpError } from '@/lib/http-error'
import { parseSerial } from '@/lib/serial'

export const dynamic = 'force-dynamic'

export async function GET() {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const hidden = await hiddenSerials()
		const devices = await getDeviceList()
		return NextResponse.json({
			devices: devices.map(device => ({
				...device,
				hidden: hidden.has(device.sn),
			})),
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
