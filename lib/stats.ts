import {
	insertPowerSample,
	latestSampleAt,
	listPowerSamples,
	prunePowerSamples,
	type PowerSampleRow,
} from '@/lib/db'
import { deviceKind, readSnapshot, type DeviceKind, type Quota } from '@/lib/quota'

const SAMPLE_GAP_MS = 55_000
const MAX_INTEGRATE_MS = 3 * 60_000
const RETAIN_MS = 30 * 24 * 60 * 60 * 1000

export interface ChargeSession {
	startedAt: number
	endedAt: number
	minutes: number
	energyWh: number
}

export interface DeviceStats {
	kind: DeviceKind
	sampleCount: number
	from: number | null
	to: number | null
	consumedWh: number
	chargedWh: number
	activeMinutes: number
	chargeSessions: ChargeSession[]
	averageCapacityWh: number | null
	capacitySamples: number
}

export async function recordSample(sn: string, quota: Quota) {
	const now = Date.now()
	const last = await latestSampleAt(sn)
	if (last !== null && now - last < SAMPLE_GAP_MS) return

	const snapshot = readSnapshot(quota)
	await prunePowerSamples(now - RETAIN_MS)
	await insertPowerSample({
		sn,
		at: now,
		kind: deviceKind(quota),
		soc: snapshot.soc,
		wattsIn: snapshot.wattsIn,
		wattsOut: snapshot.wattsOut,
		charging: snapshot.charging,
	})
}

export async function readDeviceStats(sn: string): Promise<DeviceStats> {
	return summarize(await listPowerSamples(sn), kindFromSerial(sn))
}

function kindFromSerial(sn: string): DeviceKind {
	if (sn.startsWith('HW52')) return 'socket'
	if (sn.startsWith('DG21') || sn.startsWith('DGEB')) return 'generator'
	return 'station'
}

function summarize(rows: PowerSampleRow[], kind: DeviceKind): DeviceStats {
	let consumedWh = 0
	let chargedWh = 0
	let activeMs = 0
	const sessions: ChargeSession[] = []
	let open: ChargeSession | null = null
	const capacities: number[] = []
	let segmentStart: PowerSampleRow | null = null
	let segmentNetWh = 0

	for (let index = 1; index < rows.length; index += 1) {
		const previous = rows[index - 1]
		const current = rows[index]
		const elapsed = current.at - previous.at
		if (elapsed <= 0 || elapsed > MAX_INTEGRATE_MS) {
			if (open) sessions.push(open)
			open = null
			segmentStart = current
			segmentNetWh = 0
			continue
		}

		const hours = elapsed / 3_600_000
		const wattsOut = previous.watts_out ?? 0
		const wattsIn = previous.watts_in ?? 0
		consumedWh += wattsOut * hours
		if (wattsOut > 5) activeMs += elapsed

		if (previous.charging === 1) {
			const added = wattsIn * hours
			chargedWh += added
			if (!open) {
				open = {
					startedAt: previous.at,
					endedAt: current.at,
					minutes: 0,
					energyWh: 0,
				}
			}
			open.endedAt = current.at
			open.minutes = (open.endedAt - open.startedAt) / 60_000
			open.energyWh += added
		} else if (open) {
			sessions.push(open)
			open = null
		}

		if (previous.soc !== null && current.soc !== null) {
			if (!segmentStart || segmentStart.soc === null) {
				segmentStart = previous
				segmentNetWh = 0
			}
			segmentNetWh += (wattsIn - wattsOut) * hours
			const delta = current.soc - (segmentStart.soc ?? current.soc)
			if (Math.abs(delta) >= 1) {
				const capacity = segmentNetWh / (delta / 100)
				if (capacity >= 50 && capacity <= 20_000) capacities.push(capacity)
				segmentStart = current
				segmentNetWh = 0
			}
		}
	}
	if (open) sessions.push(open)

	const average =
		capacities.length === 0
			? null
			: capacities.reduce((sum, value) => sum + value, 0) / capacities.length

	return {
		kind,
		sampleCount: rows.length,
		from: rows[0]?.at ?? null,
		to: rows.at(-1)?.at ?? null,
		consumedWh,
		chargedWh,
		activeMinutes: activeMs / 60_000,
		chargeSessions: sessions.slice(-8).reverse(),
		averageCapacityWh: average,
		capacitySamples: capacities.length,
	}
}
