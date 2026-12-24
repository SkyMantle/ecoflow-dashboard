import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { assertDeviceVisible, requireUser } from '@/lib/auth'
import { listDailyReadings, recordAudit, sampleStatus, saveDailyReading, saveService } from '@/lib/db'
import { dayOf, kindFromSerial, validSoh } from '@/lib/device-history'
import { HttpError } from '@/lib/http-error'
import { parseSerial } from '@/lib/serial'
import { readDeviceStats } from '@/lib/stats'

export const dynamic = 'force-dynamic'

export async function GET(
	_req: Request,
	{ params }: { params: Promise<{ sn: string }> },
) {
	try {
		const { sn } = await params
		if (!parseSerial(sn)) {
			throw new HttpError('Некоректний серійний номер', 400)
		}
		const user = await requireUser()
		await assertDeviceVisible(user, sn)
		return NextResponse.json(await readDeviceStats(sn))
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function POST(
	request: Request,
	{ params }: { params: Promise<{ sn: string }> },
) {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const { sn } = await params
		if (parseSerial(sn) !== sn) throw new HttpError('Некоректний серійний номер', 400)
		await assertDeviceVisible(user, sn)
		const status = await sampleStatus(sn)
		if (!status.known) throw new HttpError('Пристрій не знайдено', 404)
		const body = await request.json().catch(() => null)
		if (!body || typeof body !== 'object' || Array.isArray(body)) {
			throw new HttpError('Некоректні дані', 400)
		}
		const now = Date.now()
		const kind = kindFromSerial(sn)
		const audit = { userId: user.id, email: user.email, sn, ok: true }
		if (kind === 'station' && body.action === 'soh') {
			const { day, value } = body
			if (!validSoh(value)) throw new HttpError('SOH має бути понад 0 і до 100%', 400)
			const at = Date.parse(`${day}T00:00:00Z`)
			if (typeof day !== 'string' || !Number.isFinite(at) || dayOf(at) !== day ||
				day > dayOf(now) || day < dayOf(now - 190 * 86400000)) {
				throw new HttpError('Вкажіть дату вимірювання за останні 190 днів', 400)
			}
			const rows = await listDailyReadings(sn)
			if (rows.some(row => row.day === day && row.source !== 'manual')) {
				throw new HttpError('За цей день уже є дані від станції', 409)
			}
			await saveDailyReading(sn, { at: Math.min(now, at), day, source: 'manual', value, cycles: null })
			await recordAudit({ ...audit, action: 'battery_soh', detail: `${day} · ${value}%` })
		} else if (kind === 'generator' && body.action === 'service') {
			const note = typeof body.note === 'string' ? body.note.trim() : ''
			const intervalHours = body.intervalHours ?? null
			if (!note || note.length > 250) throw new HttpError('Опишіть роботи до 250 символів', 400)
			if (intervalHours !== null && (!Number.isInteger(intervalHours) ||
				intervalHours < 1 || intervalHours > 10000)) {
				throw new HttpError('Вкажіть інтервал від 1 до 10 000 мотогодин', 400)
			}
			const [meter] = await listDailyReadings(sn)
			if (status.offline || meter?.source !== 'motor' || now - meter.at > 5 * 60000) {
				throw new HttpError('Немає свіжого показника мотогодин. Оновіть стан генератора.', 409)
			}
			await saveService(sn, user.id, { at: now, note, intervalHours, motorMinutes: meter.value })
			await recordAudit({ ...audit, action: 'generator_service', detail: note })
		} else {
			throw new HttpError('Дія недоступна для цього пристрою', 400)
		}
		return NextResponse.json({ ok: true })
	} catch (error) {
		return toErrorResponse(error)
	}
}
