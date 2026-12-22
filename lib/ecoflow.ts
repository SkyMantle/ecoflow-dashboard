import crypto from 'crypto'
import {
	accountIdForSerial,
	listSavedEcoflowAccounts,
	replaceAccountDevices,
} from '@/lib/db'
import {
	getAppDeviceQuota,
	isGeneratorSerial,
	setAppDeviceCommand,
} from '@/lib/ecoflow-app'
import { HttpError } from '@/lib/http-error'
import { decryptSecret } from '@/lib/secret'

const BASE_URL = process.env.ECOFLOW_BASE_URL ?? 'https://api-e.ecoflow.com'

export interface EcoflowAccount {
	id: string
	label: string
	accessKey: string
	secretKey: string
	source: 'env' | 'saved'
}

export interface DeviceListResult {
	devices: EcoflowDevice[]
	warnings: string[]
}

function envAccount(): EcoflowAccount | null {
	const accessKey = process.env.ECOFLOW_ACCESS_KEY?.trim()
	const secretKey = process.env.ECOFLOW_SECRET_KEY?.trim()
	if (!accessKey && !secretKey) return null
	if (!accessKey || !secretKey) {
		throw new HttpError(
			'Не задано ECOFLOW_ACCESS_KEY або ECOFLOW_SECRET_KEY у .env.local',
			500,
		)
	}
	return {
		id: 'env',
		label: process.env.ECOFLOW_ACCOUNT_NAME?.trim() || 'Основний',
		accessKey,
		secretKey,
		source: 'env',
	}
}

export async function listEcoflowAccounts(): Promise<{
	accounts: EcoflowAccount[]
	warnings: string[]
}> {
	const accounts: EcoflowAccount[] = []
	const warnings: string[] = []
	const primary = envAccount()
	if (primary) accounts.push(primary)

	for (const saved of await listSavedEcoflowAccounts()) {
		try {
			accounts.push({
				id: saved.id,
				label: saved.label,
				accessKey: saved.accessKey,
				secretKey: decryptSecret(saved.secretEnc),
				source: 'saved',
			})
		} catch {
			warnings.push(`${saved.label}: збережений ключ не вдалося прочитати`)
		}
	}

	if (accounts.length === 0) {
		throw new HttpError(
			'Не задано ECOFLOW_ACCESS_KEY або ECOFLOW_SECRET_KEY у .env.local',
			500,
		)
	}
	return { accounts, warnings }
}

export function maskAccessKey(accessKey: string) {
	if (accessKey.length < 8) return '••••'
	return `${accessKey.slice(0, 4)}…${accessKey.slice(-4)}`
}

function flatten(
	obj: Record<string, unknown>,
	prefix = '',
): [string, string][] {
	const out: [string, string][] = []
	for (const key of Object.keys(obj)) {
		const value = obj[key]
		const path = prefix ? `${prefix}.${key}` : key
		if (value === null || value === undefined) continue
		if (Array.isArray(value)) {
			value.forEach((item, index) => {
				if (typeof item === 'object' && item !== null) {
					out.push(
						...flatten(item as Record<string, unknown>, `${path}[${index}]`),
					)
				} else {
					out.push([`${path}[${index}]`, String(item)])
				}
			})
		} else if (typeof value === 'object') {
			out.push(...flatten(value as Record<string, unknown>, path))
		} else {
			out.push([path, String(value)])
		}
	}
	return out
}

function buildHeaders(
	account: EcoflowAccount,
	params: Record<string, unknown> = {},
) {
	const { accessKey, secretKey } = account
	const nonce = String(Math.floor(Math.random() * 900000) + 100000)
	const timestamp = String(Date.now())

	const flat = flatten(params).sort(([a], [b]) =>
		a < b ? -1 : a > b ? 1 : 0,
	)
	const head = flat.map(([key, value]) => `${key}=${value}`).join('&')
	const suffix = `accessKey=${accessKey}&nonce=${nonce}&timestamp=${timestamp}`
	// accessKey, nonce і timestamp завжди в кінці. Якщо вплести їх у сортування, EU API відповідає 8521.
	const signStr = head ? `${head}&${suffix}` : suffix
	const sign = crypto
		.createHmac('sha256', secretKey)
		.update(signStr)
		.digest('hex')

	return {
		accessKey,
		nonce,
		timestamp,
		sign,
		'Content-Type': 'application/json;charset=UTF-8',
	}
}

export interface EcoflowDevice {
	sn: string
	online: number
	productName?: string
	deviceName?: string
	accountLabel?: string
}

export interface EcoflowResponse<T> {
	code: string
	message: string
	data: T
}

export interface LegacyQuotaCommand {
	protocol: 'legacy'
	sn: string
	moduleType: number
	operateType: string
	params: Record<string, unknown>
}

export interface StreamQuotaCommand {
	protocol: 'stream'
	sn: string
	needAck: boolean
	params: Record<string, unknown>
}

export interface CodeQuotaCommand {
	protocol: 'code'
	sn: string
	cmdCode: string
	params: Record<string, unknown>
}

export type DeviceCommand =
	| LegacyQuotaCommand
	| StreamQuotaCommand
	| CodeQuotaCommand

export async function getDeviceList(): Promise<DeviceListResult> {
	const { accounts, warnings } = await listEcoflowAccounts()
	const devices: EcoflowDevice[] = []
	const seen = new Set<string>()

	const fetched = await Promise.all(
		accounts.map(async account => {
			try {
				return { account, listed: await listDevices(account), error: null }
			} catch (error) {
				return {
					account,
					listed: [] as EcoflowDevice[],
					error: error instanceof Error ? error.message : 'помилка списку',
				}
			}
		}),
	)
	for (const item of fetched) {
		if (item.error) {
			warnings.push(`${item.account.label}: ${item.error}`)
			continue
		}
		await replaceAccountDevices(
			item.account.id,
			item.listed.map(device => device.sn),
		)
		for (const device of item.listed) {
			if (seen.has(device.sn)) continue
			seen.add(device.sn)
			devices.push({ ...device, accountLabel: item.account.label })
		}
	}

	if (devices.length === 0 && warnings.length > 0) {
		throw new HttpError(warnings[0], 502)
	}
	return { devices, warnings }
}

export async function probeEcoflowAccount(accessKey: string, secretKey: string) {
	const devices = await listDevices({
		id: 'probe',
		label: 'probe',
		accessKey,
		secretKey,
		source: 'saved',
	})
	return devices.length
}

async function listDevices(account: EcoflowAccount) {
	const headers = buildHeaders(account)
	const res = await fetch(`${BASE_URL}/iot-open/sign/device/list`, {
		headers,
		cache: 'no-store',
	})
	const json = await readResponse<EcoflowDevice[]>(res)
	return json.data ?? []
}

async function accountForSerial(sn: string) {
	let accountId = await accountIdForSerial(sn)
	if (!accountId) {
		await getDeviceList()
		accountId = await accountIdForSerial(sn)
	}
	const { accounts } = await listEcoflowAccounts()
	const account = accounts.find(item => item.id === accountId)
	if (!account) {
		throw new HttpError('Пристрій не знайдено в підключених акаунтах EcoFlow', 404)
	}
	return account
}

export async function getDeviceQuota(
	sn: string,
): Promise<Record<string, unknown>> {
	if (isGeneratorSerial(sn)) {
		return getAppDeviceQuota(sn)
	}
	// GET підписується лише accessKey, nonce і timestamp.
	// Серійний номер лишається в query: якщо додати його в підпис, EU API відповідає 8521.
	try {
		const account = await accountForSerial(sn)
		const headers = buildHeaders(account)
		const url = new URL(`${BASE_URL}/iot-open/sign/device/quota/all`)
		url.searchParams.set('sn', sn)
		const res = await fetch(url.toString(), { headers, cache: 'no-store' })
		const json = await readResponse<Record<string, unknown>>(res)
		return json.data ?? {}
	} catch (error) {
		if (
			error instanceof HttpError &&
			error.message.includes('not allowed to get device info')
		) {
			return getAppDeviceQuota(sn)
		}
		throw error
	}
}

export async function setDeviceQuota(command: DeviceCommand): Promise<unknown> {
	if (isGeneratorSerial(command.sn) && command.protocol === 'legacy') {
		return setAppDeviceCommand(command.sn, command.operateType, command.params)
	}
	const account = await accountForSerial(command.sn)
	const fullBody = commandBody(command)
	const headers = buildHeaders(account, fullBody)
	const res = await fetch(`${BASE_URL}/iot-open/sign/device/quota`, {
		method: 'PUT',
		headers,
		body: JSON.stringify(fullBody),
		cache: 'no-store',
	})
	const json = await readResponse<unknown>(res)
	return json.data
}

function commandBody(command: DeviceCommand): Record<string, unknown> {
	if (command.protocol === 'legacy') {
		return {
			id: Date.now(),
			version: '1.0',
			sn: command.sn,
			moduleType: command.moduleType,
			operateType: command.operateType,
			params: command.params,
		}
	}
	if (command.protocol === 'code') {
		return {
			sn: command.sn,
			cmdCode: command.cmdCode,
			params: command.params,
		}
	}
	return {
		sn: command.sn,
		cmdId: 17,
		cmdFunc: 254,
		dest: 2,
		dirDest: 1,
		dirSrc: 1,
		needAck: command.needAck,
		params: command.params,
	}
}

async function readResponse<T>(res: Response): Promise<EcoflowResponse<T>> {
	if (!res.ok) {
		throw new HttpError(`EcoFlow API error: ${res.status}`, 502)
	}
	const json = (await res.json()) as EcoflowResponse<T>
	if (json.code !== '0') {
		const message = String(json.message ?? 'Помилка EcoFlow')
			.replace(/\s+/g, ' ')
			.slice(0, 300)
		throw new HttpError(`EcoFlow: ${message}`, 502)
	}
	return json
}
