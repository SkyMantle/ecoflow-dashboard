import crypto from 'crypto'
import { HttpError } from '@/lib/http-error'

const BASE_URL = process.env.ECOFLOW_BASE_URL ?? 'https://api-e.ecoflow.com'

function getKeys() {
	const accessKey = process.env.ECOFLOW_ACCESS_KEY
	const secretKey = process.env.ECOFLOW_SECRET_KEY
	if (!accessKey || !secretKey) {
		throw new HttpError(
			'Не задано ECOFLOW_ACCESS_KEY або ECOFLOW_SECRET_KEY у .env.local',
			500,
		)
	}
	return { accessKey, secretKey }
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

function buildHeaders(params: Record<string, unknown> = {}) {
	const { accessKey, secretKey } = getKeys()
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

export async function getDeviceList(): Promise<EcoflowDevice[]> {
	const headers = buildHeaders({})
	const res = await fetch(`${BASE_URL}/iot-open/sign/device/list`, {
		headers,
		cache: 'no-store',
	})
	const json = await readResponse<EcoflowDevice[]>(res)
	return json.data ?? []
}

export async function getDeviceQuota(
	sn: string,
): Promise<Record<string, unknown>> {
	// GET підписується лише accessKey, nonce і timestamp.
	// Серійний номер лишається в query: якщо додати його в підпис, EU API відповідає 8521.
	const headers = buildHeaders({})
	const url = new URL(`${BASE_URL}/iot-open/sign/device/quota/all`)
	url.searchParams.set('sn', sn)
	const res = await fetch(url.toString(), { headers, cache: 'no-store' })
	const json = await readResponse<Record<string, unknown>>(res)
	return json.data ?? {}
}

export async function setDeviceQuota(command: DeviceCommand): Promise<unknown> {
	const fullBody = commandBody(command)
	const headers = buildHeaders(fullBody)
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
