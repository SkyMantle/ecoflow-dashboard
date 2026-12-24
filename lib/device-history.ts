import type { DeviceKind, Quota } from './quota'

// A daily reading is separate from the 30-day power samples. Never compare
// readings from different sources, even if they are both percentages.
type RatedWh = 1612 | 2016 | 2048
export type ReadingSource = 'soh' | 'capacity' | 'manual' | 'motor' | `factory-${RatedWh}`

export interface DailyReading {
	day: string
	at: number
	source: ReadingSource
	value: number
	cycles: number | null
}

export interface ServiceEntry {
	at: number
	motorMinutes: number
	intervalHours: number | null
	note: string
}

const kyiv = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Kyiv' })

export function dayOf(at: number) {
	return kyiv.format(at)
}

function monthsBefore(day: string, months: number) {
	const date = new Date(day)
	const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - months + 1, 0))
	target.setUTCDate(Math.min(date.getUTCDate(), target.getUTCDate()))
	return target.toISOString().slice(0, 10)
}

export function kindFromSerial(sn: string): DeviceKind {
	if (sn.startsWith('HW52')) return 'socket'
	if (sn.startsWith('DG21') || sn.startsWith('DGEB')) return 'generator'
	return 'station'
}

function validCount(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function validSoh(value: unknown): value is number {
	return typeof value === 'number' && value > 0 && value <= 100
}

// EcoFlow specifications, built-in battery only:
// https://store.ecoflow.com/products/delta-max-portable-power-station
// https://us.ecoflow.com/products/delta-2-max-portable-power-station
// https://manuals.ecoflow.com/us/product/delta-3-max
export function batteryRating(sn: string, designMah?: unknown) {
	if (/^(R351|D3N1)/.test(sn)) return { wh: 2048, volts: 51.2 } as const
	// The original DELTA Max comes in two sizes. Only the design rating
	// distinguishes them; a worn 2000 must never be reclassified as a 1600.
	if (/^(DAEB|DAAB|DDEB)/.test(sn)) {
		if (designMah === 40000) return { wh: 2016, volts: 50.4 } as const
		if (designMah === 32000) return { wh: 1612, volts: 50.4 } as const
	}
	return null
}

export function ratedCapacityWh(sn: string, source?: ReadingSource) {
	if (source?.startsWith('factory-')) return Number(source.slice('factory-'.length))
	return batteryRating(sn)?.wh ?? null
}

export function dailyReading(sn: string, quota: Quota, at: number): DailyReading | null {
	const kind = kindFromSerial(sn)
	const base = { day: dayOf(at), at, cycles: null }
	if (kind === 'generator') {
		const value = quota['pd.motorUseTime']
		return validCount(value) ? { ...base, source: 'motor', value } : null
	}
	if (kind !== 'station') return null

	const cycles = [quota['bms_bmsStatus.cycles'], quota['bmsMaster.cycles'],
		quota['bms_bmsInfo.bsmCycles'], quota.bmsCycles].find(validCount) ?? null
	for (const prefix of ['bms_bmsStatus', 'bmsMaster']) {
		const rating = batteryRating(sn, quota[`${prefix}.designCap`])
		const fullMah = quota[`${prefix}.fullCap`]
		if (!rating || !validCount(fullMah) || fullMah === 0) continue
		// fullCap is in mAh, not Wh or the remaining charge (remainCap).
		const fullWh = fullMah * rating.volts / 1000
		if (fullWh > rating.wh * 1.1) continue
		return {
			...base,
			source: `factory-${rating.wh}`,
			value: Math.min(100, fullWh / rating.wh * 100),
			cycles,
		}
	}
	const soh = [quota['bms_bmsStatus.soh'], quota['bmsMaster.soh'],
		quota['bms_bmsInfo.soh'], quota.bmsSoh, quota.cmsBattSoh].find(validSoh)
	if (soh !== undefined) return { ...base, source: 'soh', value: soh, cycles }

	for (const prefix of ['bms_bmsStatus', 'bmsMaster']) {
		const full = quota[`${prefix}.fullCap`]
		const design = quota[`${prefix}.designCap`]
		if (validCount(full) && validCount(design) && full > 0 && design >= full) {
			return { ...base, source: 'capacity', value: 100 * full / design, cycles }
		}
	}
	return null
}

export function summarizeHistory(readings: DailyReading[]) {
	// Rows are newest first; an automatic measurement wins over manual on the same day.
	const latest = readings[0] ?? null
	if (!latest) return null
	const days = [
		new Date(Date.parse(latest.day) - 7 * 86400000).toISOString().slice(0, 10),
		monthsBefore(latest.day, 1),
		monthsBefore(latest.day, 6),
	]
	const comparable = readings.filter(row => row.source === latest.source)
	const periods = days.map(day => {
		const start = comparable.find(row => row.day === day)
		if (!start) return null
		if (latest.source !== 'motor') {
			return Math.round((start.value - latest.value) * 100) / 100
		}
		// A reset of the engine counter invalidates the whole affected interval.
		const reset = comparable.some((row, i) =>
			row.day >= day && i > 0 && row.value > comparable[i - 1].value,
		)
		return reset ? null : latest.value - start.value
	})
	return { latest, periods }
}

export function serviceProgress(minutes: number | null, last?: ServiceEntry) {
	if (minutes === null || !last || minutes < last.motorMinutes) return null
	const elapsed = minutes - last.motorMinutes
	const remaining = last.intervalHours === null ? null : last.intervalHours * 60 - elapsed
	return { elapsed, remaining }
}
