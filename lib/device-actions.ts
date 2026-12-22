import type {
	CodeQuotaCommand,
	DeviceCommand,
	LegacyQuotaCommand,
} from '@/lib/ecoflow'
import { HttpError } from '@/lib/http-error'
import { parseSerial } from '@/lib/serial'

interface ActionSpec {
	min: number
	max: number
	build: (sn: string, value: number) => DeviceCommand
}

function binary(
	build: (sn: string, enabled: 0 | 1) => DeviceCommand,
): ActionSpec {
	return {
		min: 0,
		max: 1,
		build: (sn, value) => build(sn, value as 0 | 1),
	}
}

function legacy(
	sn: string,
	moduleType: number,
	operateType: string,
	params: Record<string, unknown>,
): LegacyQuotaCommand {
	return { protocol: 'legacy', sn, moduleType, operateType, params }
}

function stream(
	sn: string,
	params: Record<string, unknown>,
	needAck = true,
): DeviceCommand {
	return { protocol: 'stream', sn, needAck, params }
}

function code(
	sn: string,
	cmdCode: string,
	params: Record<string, unknown>,
): CodeQuotaCommand {
	return { protocol: 'code', sn, cmdCode, params }
}

/** Команди Delta 2 / Delta 2 Max. moduleType 1 — інвертор, 5 — MPPT. */
const LEGACY_ACTIONS: Record<string, ActionSpec> = {
	ac: binary((sn, enabled) =>
		legacy(sn, 1, 'acOutCfg', {
			out_voltage: 4294967295,
			out_freq: 1,
			xboost: 1,
			enabled,
			out_power: 0,
		}),
	),
	dc: binary((sn, enabled) =>
		legacy(sn, 5, 'mpptCar', { enabled }),
	),
	usb: binary((sn, enabled) =>
		legacy(sn, 1, 'dcOutCfg', { enabled }),
	),
	beeper: binary((sn, enabled) =>
		legacy(sn, 1, 'quietMode', { enabled }),
	),
	maxCharge: {
		min: 50,
		max: 100,
		build: (sn, maxChgSoc) =>
			legacy(sn, 1, 'upsConfig', { maxChgSoc }),
	},
	minDischarge: {
		min: 0,
		max: 30,
		build: (sn, minDsgSoc) => legacy(sn, 1, 'dsgCfg', { minDsgSoc }),
	},
	acChargeWatts: {
		min: 200,
		max: 1200,
		build: (sn, chgWatts) =>
			legacy(sn, 5, 'acChgCfg', { chgWatts, chgPauseFlag: 0 }),
	},
	standbyTime: {
		min: 0,
		max: 1440,
		build: (sn, standbyMin) =>
			legacy(sn, 1, 'standbyTime', { standbyMin }),
	},
	lcdTimeout: {
		min: 0,
		max: 3600,
		build: (sn, lcdTime) =>
			legacy(sn, 1, 'lcdCfg', { lcdTime, brightness: 100 }),
	},
}

/**
 * Команди DELTA 3 Max / MAX PLUS.
 * Конверт cmdId 17, cmdFunc 254 — з документації Open API.
 */
const DELTA3_ACTIONS: Record<string, ActionSpec> = {
	ac: binary((sn, enabled) =>
		stream(sn, { cfgAcOutOpen: enabled === 1 }),
	),
	ac2: binary((sn, enabled) =>
		stream(sn, { cfgAc2OutOpen: enabled === 1 }),
	),
	dc: binary((sn, enabled) =>
		stream(sn, { cfgDc12vOutOpen: enabled === 1 }),
	),
	xboost: binary((sn, enabled) =>
		stream(sn, { cfgXboostEn: enabled === 1 }),
	),
	beeper: binary((sn, enabled) => stream(sn, { cfgBeepEn: enabled === 1 })),
	energyBackup: binary((sn, enabled) =>
		stream(sn, { cfgEnergyBackup: { energyBackupEn: enabled === 1 } }),
	),
	bypass: binary((sn, enabled) =>
		stream(sn, { cfgBypassOutDisable: enabled === 1 }),
	),
	maxCharge: {
		min: 50,
		max: 100,
		build: (sn, cfgMaxChgSoc) => stream(sn, { cfgMaxChgSoc }),
	},
	minDischarge: {
		min: 0,
		max: 30,
		build: (sn, cfgMinDsgSoc) => stream(sn, { cfgMinDsgSoc }, false),
	},
	backupSoc: {
		min: 0,
		max: 50,
		build: (sn, cfgBackupReverseSoc) => stream(sn, { cfgBackupReverseSoc }),
	},
}

/** Smart Plug WN511. Яскравість індикатора в API — 0–1023. */
const PLUG_ACTIONS: Record<string, ActionSpec> = {
	socket: binary((sn, enabled) =>
		code(sn, 'WN511_SOCKET_SET_PLUG_SWITCH_MESSAGE', {
			plugSwitch: enabled,
		}),
	),
	brightness: {
		min: 0,
		max: 100,
		build: (sn, percent) =>
			code(sn, 'WN511_SOCKET_SET_BRIGHTNESS_PACK', {
				brightness: Math.round((percent * 1023) / 100),
			}),
	},
}

const GENERATOR_ACTIONS: Record<string, ActionSpec> = {
	motor: binary((sn, enabled) =>
		legacy(sn, 2, 'motorCtrl', { enable: enabled }),
	),
	ac: binary((sn, enabled) => legacy(sn, 2, 'acCtrl', { enable: enabled })),
}

const DELTA3_SERIAL = /^(D3N|D3M)/
const PLUG_SERIAL = /^HW52/
const GENERATOR_SERIAL = /^(DG21|DGEB)/

function actionsFor(sn: string): Record<string, ActionSpec> {
	if (DELTA3_SERIAL.test(sn)) return DELTA3_ACTIONS
	if (PLUG_SERIAL.test(sn)) return PLUG_ACTIONS
	if (GENERATOR_SERIAL.test(sn)) return GENERATOR_ACTIONS
	return LEGACY_ACTIONS
}

export function buildDeviceCommand(
	sn: string,
	action: unknown,
	value: unknown,
): DeviceCommand {
	if (!parseSerial(sn)) {
		throw new HttpError('Некоректний серійний номер', 400)
	}
	const actions = actionsFor(sn)
	if (typeof action !== 'string' || !Object.hasOwn(actions, action)) {
		throw new HttpError('Невідома дія', 400)
	}

	const spec = actions[action]
	if (
		typeof value !== 'number' ||
		!Number.isInteger(value) ||
		value < spec.min ||
		value > spec.max
	) {
		throw new HttpError(
			`Значення має бути цілим числом від ${spec.min} до ${spec.max}`,
			400,
		)
	}

	return spec.build(sn, value)
}
