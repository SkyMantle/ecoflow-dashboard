export type Quota = Record<string, unknown>

export type DeviceFamily = 'legacy' | 'delta3' | 'plug' | 'generator' | 'unknown'
export type DeviceKind = 'station' | 'generator' | 'socket'

export interface PowerSnapshot {
	family: DeviceFamily
	kind: DeviceKind
	soc: number | null
	wattsIn: number | null
	wattsOut: number | null
	acInputWatts: number | null
	acOutputWatts: number | null
	pvWatts: number | null
	usbWatts: number | null
	temperature: number | null
	remainMinutes: number | null
	controllable: boolean
	acOn: boolean | null
	ac2On: boolean | null
	dcOn: boolean | null
	usbOn: boolean | null
	beepOn: boolean | null
	xboostOn: boolean | null
	energyBackupOn: boolean | null
	bypassDisabled: boolean | null
	maxChargeSoc: number | null
	minDischargeSoc: number | null
	backupSoc: number | null
	plugOn: boolean | null
	motorOn: boolean | null
	charging: boolean | null
	volts: number | null
	amps: number | null
	acInVolts: number | null
	acOutVolts: number | null
	brightness: number | null
}

const FIELDS = {
	soc: ['pd.soc', 'bms_bmsStatus.soc', 'bms_emsStatus.f32LcdShowSoc', 'cmsBattSoc'],
	wattsIn: ['pd.wattsInSum', 'powInSumW'],
	wattsOut: ['pd.wattsOutSum', 'powOutSumW'],
	acInputWatts: ['inv.inputWatts', 'powGetAcIn'],
	acOutputWatts: ['inv.outputWatts', 'powGetAcOut'],
	pvWatts: ['powGetPv'],
	temperature: ['bms_bmsStatus.temp', 'inv.outTemp'],
	remainMinutes: ['pd.remainTime', 'cmsDsgRemTime'],
	acEnabled: ['inv.cfgAcEnabled'],
	dcEnabled: ['mppt.carOutSwitch', 'pd.dcOutState'],
	usbEnabled: ['pd.dcOutState'],
	beeperEnabled: ['pd.beepState'],
	maxChargeSoc: ['pd.maxChgSoc', 'bms_emsStatus.maxChargeSoc', 'cmsMaxChgSoc'],
	minDischargeSoc: ['pd.minDsgSoc', 'bms_emsStatus.minDsgSoc', 'cmsMinDsgSoc'],
	backupSoc: ['backupReverseSoc'],
	usbWatts: [
		'powGetTypec1',
		'powGetTypec2',
		'powGetTypec3',
		'powGetQcusb1',
		'powGetQcusb2',
	],
} as const

export function pickNumber(quota: Quota, keys: readonly string[]): number | null {
	for (const key of keys) {
		const value = quota[key]
		if (typeof value === 'number' && Number.isFinite(value)) return value
	}
	return null
}

function pickBoolean(quota: Quota, keys: readonly string[]): boolean | null {
	for (const key of keys) {
		const value = quota[key]
		if (typeof value === 'boolean') return value
		if (value === 0 || value === 1) return value === 1
	}
	return null
}

function flowOn(quota: Quota, key: string): boolean | null {
	const value = quota[key]
	if (typeof value !== 'number' || !Number.isFinite(value)) return null
	return value !== 4
}

function sumNumbers(quota: Quota, keys: readonly string[]): number | null {
	let total = 0
	let found = false
	for (const key of keys) {
		const value = quota[key]
		if (typeof value === 'number' && Number.isFinite(value)) {
			total += value
			found = true
		}
	}
	return found ? total : null
}

function familyOf(quota: Quota): DeviceFamily {
	const keys = Object.keys(quota)
	if (
		'pd.oilVal' in quota ||
		'pd.motorState' in quota ||
		'pd.oilMaxOutPower' in quota
	) {
		return 'generator'
	}
	if (
		keys.some(
			key =>
				key.startsWith('pd.') ||
				key.startsWith('inv.') ||
				key.startsWith('mppt.'),
		)
	) {
		return 'legacy'
	}
	if ('cmsBattSoc' in quota || 'flowInfoAcOut' in quota) return 'delta3'
	if ('2_1.switchSta' in quota) return 'plug'
	return 'unknown'
}

function scaled(quota: Quota, key: string, divisor: number): number | null {
	const value = pickNumber(quota, [key])
	return value === null ? null : value / divisor
}

export function readSnapshot(quota: Quota): PowerSnapshot {
	const family = familyOf(quota)
	const legacyOn = (keys: readonly string[]) => {
		const value = pickNumber(quota, keys)
		return value === null ? null : value === 1
	}
	const generator = family === 'generator'
	return {
		family,
		kind: deviceKind(quota),
		soc: generator ? pickNumber(quota, ['pd.oilVal']) : pickNumber(quota, FIELDS.soc),
		wattsIn: generator ? null : pickNumber(quota, FIELDS.wattsIn),
		wattsOut: generator
			? pickNumber(quota, ['pd.totalPower', 'pd.acPower'])
			: family === 'plug'
				? plugWatts(quota)
				: pickNumber(quota, FIELDS.wattsOut),
		acInputWatts: generator ? null : pickNumber(quota, FIELDS.acInputWatts),
		acOutputWatts: generator
			? pickNumber(quota, ['pd.acPower'])
			: pickNumber(quota, FIELDS.acOutputWatts),
		pvWatts: generator ? null : pickNumber(quota, FIELDS.pvWatts),
		usbWatts: generator ? null : sumNumbers(quota, FIELDS.usbWatts),
		temperature: generator
			? pickNumber(quota, ['pd.temp'])
			: family === 'plug'
				? pickNumber(quota, ['2_1.temp'])
				: pickNumber(quota, FIELDS.temperature),
		remainMinutes: generator
			? pickNumber(quota, ['pd.remainTime'])
			: pickNumber(quota, FIELDS.remainMinutes),
		controllable: family !== 'unknown',
		acOn: generator
			? pickBoolean(quota, ['pd.acState'])
			: family === 'delta3'
				? flowOn(quota, 'flowInfoAcOut')
				: legacyOn(FIELDS.acEnabled),
		ac2On: flowOn(quota, 'flowInfoAc2Out'),
		dcOn: family === 'delta3' ? flowOn(quota, 'flowInfo12v') : legacyOn(FIELDS.dcEnabled),
		usbOn: legacyOn(FIELDS.usbEnabled),
		beepOn:
			family === 'delta3'
				? pickBoolean(quota, ['enBeep'])
				: legacyOn(FIELDS.beeperEnabled),
		xboostOn: pickBoolean(quota, ['xboostEn']),
		energyBackupOn: pickBoolean(quota, ['energyBackupEn']),
		bypassDisabled: pickBoolean(quota, ['bypassOutDisable']),
		maxChargeSoc: pickNumber(quota, FIELDS.maxChargeSoc),
		minDischargeSoc: pickNumber(quota, FIELDS.minDischargeSoc),
		backupSoc: pickNumber(quota, FIELDS.backupSoc),
		plugOn: pickBoolean(quota, ['2_1.switchSta']),
		motorOn: pickBoolean(quota, ['pd.motorState']),
		charging: chargeState(quota, family),
		volts: generator
			? millivolts(quota, 'pd.acVol')
			: pickNumber(quota, ['2_1.volt']),
		amps: generator ? scaled(quota, 'pd.acCur', 1000) : scaled(quota, '2_1.current', 1000),
		acInVolts: generator ? null : stationVolts(quota, ['inv.acInVol']),
		acOutVolts: generator ? null : stationVolts(quota, ['inv.invOutVol', 'inv.outVol']),
		brightness: brightnessPercent(pickNumber(quota, ['2_1.brightness'])),
	}
}

function millivolts(quota: Quota, key: string) {
	const value = pickNumber(quota, [key])
	if (value === null) return null
	return value > 1000 ? Math.round(value / 100) / 10 : value
}

function stationVolts(quota: Quota, keys: readonly string[]) {
	const value = pickNumber(quota, keys)
	if (value === null) return null
	return value > 1000 ? Math.round(value / 100) / 10 : value
}

export function deviceKind(quota: Quota): DeviceKind {
	if (familyOf(quota) === 'plug') return 'socket'
	if (familyOf(quota) === 'generator') return 'generator'
	return 'station'
}

function chargeState(quota: Quota, family: DeviceFamily): boolean | null {
	if (family === 'plug') return null
	const state = pickNumber(quota, [
		'cmsChgDsgState',
		'pd.chgDsgState',
		'bms_emsStatus.chgDsgState',
	])
	if (state !== null) return state === 2
	const wattsIn = pickNumber(quota, FIELDS.wattsIn)
	if (wattsIn !== null && wattsIn >= 20) return true
	if (wattsIn === 0) return false
	return null
}

function plugWatts(quota: Quota): number | null {
	const reported = scaled(quota, '2_1.watts', 10)
	if (reported !== null && reported > 0) return reported
	const on = pickBoolean(quota, ['2_1.switchSta'])
	const volts = pickNumber(quota, ['2_1.volt'])
	const milliAmps = pickNumber(quota, ['2_1.current'])
	if (on && volts !== null && milliAmps !== null && milliAmps > 0) {
		return Math.round((volts * milliAmps) / 100) / 10
	}
	return reported
}

function brightnessPercent(raw: number | null): number | null {
	if (raw === null) return null
	return Math.round((raw * 100) / 1023)
}

export const LOW_CHARGE_PERCENT = 30

export function isLowStationCharge(snapshot: PowerSnapshot | null) {
	return (
		snapshot?.kind === 'station' &&
		snapshot.soc !== null &&
		snapshot.soc < LOW_CHARGE_PERCENT
	)
}

export function formatNumber(value: number): string {
	return new Intl.NumberFormat('uk-UA').format(value)
}

export function formatMinutes(minutes: number): string {
	if (minutes < 60) return `${formatNumber(minutes)} хв`
	const hours = Math.floor(minutes / 60)
	const rest = minutes % 60
	if (rest === 0) return `${formatNumber(hours)} год`
	return `${formatNumber(hours)} год ${formatNumber(rest)} хв`
}
