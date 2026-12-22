import {
	deviceNameOverrides,
	readMeta,
	recordAudit,
	writeMeta,
} from '@/lib/db'
import { getDeviceList } from '@/lib/ecoflow'
import { isLowStationCharge, readSnapshot, type Quota } from '@/lib/quota'

export async function noteLowCharge(
	user: { id: string; email: string },
	sn: string,
	quota: Quota,
) {
	const snapshot = readSnapshot(quota)
	const key = `low_charge:${sn}`
	const active = await readMeta(key)

	if (!isLowStationCharge(snapshot) || snapshot.soc === null) {
		if (active) await writeMeta(key, '')
		return
	}
	if (active === '1') return

	await writeMeta(key, '1')
	const name = await stationName(sn)
	await recordAudit({
		userId: user.id,
		email: user.email,
		action: 'low_charge',
		sn,
		detail: `${name} — ${Math.round(snapshot.soc)}%`,
		ok: true,
	})
}

async function stationName(sn: string) {
	const names = await deviceNameOverrides()
	const custom = names.get(sn)?.trim()
	if (custom) return custom
	try {
		const listed = await getDeviceList()
		const device = listed.devices.find(item => item.sn === sn)
		return (device?.deviceName || device?.productName || sn).trim()
	} catch {
		return sn
	}
}
