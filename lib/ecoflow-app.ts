import { randomUUID } from 'crypto'
import mqtt, { type MqttClient } from 'mqtt'
import { listEcoflowAppAccounts } from '@/lib/db'
import { HttpError } from '@/lib/http-error'
import { decryptSecret } from '@/lib/secret'

const BASE_URL = process.env.ECOFLOW_BASE_URL ?? 'https://api-e.ecoflow.com'
const GENERATOR_SERIAL = /^(DG21|DGEB)/

interface AppSession {
	token: string
	userId: string
	mqttUrl: string
	mqttPort: number
	mqttUser: string
	mqttPassword: string
	expiresAt: number
}

interface CachedQuota {
	quota: Record<string, unknown>
	at: number
}

const sessions = new Map<string, AppSession>()
const quotas = new Map<string, CachedQuota>()
const owners = new Map<string, string>()

export function isGeneratorSerial(sn: string) {
	return GENERATOR_SERIAL.test(sn)
}

export async function probeEcoflowAppLogin(email: string, password: string) {
	await login(email, password)
}

export async function getAppDeviceQuota(sn: string) {
	const cached = quotas.get(sn)
	if (cached && Date.now() - cached.at < 15_000) return cached.quota

	const accounts = await listEcoflowAppAccounts()
	if (accounts.length === 0) {
		throw new HttpError(
			'Додайте логін застосунку EcoFlow в адмінці, щоб читати генератор',
			502,
		)
	}

	const ordered = orderAccounts(sn, accounts)
	let lastError: Error | null = null
	for (const account of ordered) {
		try {
			const session = await sessionFor(account)
			const quota = await readQuota(session, sn)
			owners.set(sn, account.id)
			quotas.set(sn, { quota, at: Date.now() })
			return quota
		} catch (error) {
			lastError = error instanceof Error ? error : new Error('Помилка застосунку EcoFlow')
		}
	}
	throw new HttpError(
		lastError?.message || 'Генератор не відповів через вхід застосунку',
		502,
	)
}

export async function setAppDeviceCommand(
	sn: string,
	operateType: string,
	params: Record<string, unknown>,
) {
	const accounts = await listEcoflowAppAccounts()
	if (accounts.length === 0) {
		throw new HttpError(
			'Додайте логін застосунку EcoFlow в адмінці, щоб керувати генератором',
			502,
		)
	}
	const ordered = orderAccounts(sn, accounts)
	let lastError: Error | null = null
	for (const account of ordered) {
		try {
			const session = await sessionFor(account)
			await sendCommand(session, sn, operateType, params)
			owners.set(sn, account.id)
			quotas.delete(sn)
			return { ok: true }
		} catch (error) {
			lastError = error instanceof Error ? error : new Error('Помилка застосунку EcoFlow')
		}
	}
	throw new HttpError(
		lastError?.message || 'Команду генератору не надіслано',
		502,
	)
}

function orderAccounts(
	sn: string,
	accounts: { id: string; email: string; passwordEnc: string }[],
) {
	const owner = owners.get(sn)
	if (!owner) return accounts
	return [...accounts].sort((left, right) => {
		if (left.id === owner) return -1
		if (right.id === owner) return 1
		return 0
	})
}

async function sessionFor(account: {
	id: string
	email: string
	passwordEnc: string
}) {
	const cached = sessions.get(account.id)
	if (cached && cached.expiresAt > Date.now()) return cached
	const session = await login(account.email, decryptSecret(account.passwordEnc))
	sessions.set(account.id, session)
	return session
}

async function login(email: string, password: string): Promise<AppSession> {
	const loginRes = await fetch(`${BASE_URL}/auth/login`, {
		method: 'POST',
		headers: {
			lang: 'en_US',
			'content-type': 'application/json',
		},
		body: JSON.stringify({
			email,
			password: Buffer.from(password, 'utf8').toString('base64'),
			scene: 'IOT_APP',
			userType: 'ECOFLOW',
		}),
		cache: 'no-store',
	})
	const loginJson = (await loginRes.json()) as {
		code?: string | number
		message?: string
		data?: { token?: string; user?: { userId?: string | number } }
	}
	if (String(loginJson.code ?? '') !== '0' || !loginJson.data?.token) {
		throw new HttpError(
			loginJson.message || 'Невірний логін або пароль застосунку EcoFlow',
			502,
		)
	}
	const token = loginJson.data.token
	const userId = String(loginJson.data.user?.userId ?? '')
	if (!userId) {
		throw new HttpError('EcoFlow не повернув ідентифікатор користувача', 502)
	}

	const certUrl = new URL(`${BASE_URL}/iot-auth/app/certification`)
	certUrl.searchParams.set('userId', userId)
	const certRes = await fetch(certUrl, {
		headers: {
			lang: 'en_US',
			authorization: `Bearer ${token}`,
		},
		cache: 'no-store',
	})
	const certJson = (await certRes.json()) as {
		code?: string | number
		message?: string
		data?: {
			url?: string
			port?: string | number
			certificateAccount?: string
			certificatePassword?: string
		}
	}
	if (
		String(certJson.code ?? '') !== '0' ||
		!certJson.data?.url ||
		!certJson.data.certificateAccount ||
		!certJson.data.certificatePassword
	) {
		throw new HttpError(
			certJson.message || 'Не вдалося отримати доступ застосунку EcoFlow',
			502,
		)
	}

	return {
		token,
		userId,
		mqttUrl: certJson.data.url,
		mqttPort: Number(certJson.data.port ?? 8883),
		mqttUser: certJson.data.certificateAccount,
		mqttPassword: certJson.data.certificatePassword,
		expiresAt: Date.now() + 25 * 60_000,
	}
}

async function readQuota(session: AppSession, sn: string) {
	const client = await connectMqtt(session)
	const getTopic = `/app/${session.userId}/${sn}/thing/property/get`
	const replyTopic = `/app/${session.userId}/${sn}/thing/property/get_reply`
	const dataTopic = `/app/device/property/${sn}`
	try {
		await subscribe(client, [replyTopic, dataTopic])
		const payload = {
			from: 'ecoflow-dashboard',
			id: String(Date.now()),
			version: '1.1',
			moduleType: 0,
			operateType: 'latestQuotas',
			params: {},
		}
		const message = await waitForQuota(client, sn, 8000, () =>
			publish(client, getTopic, payload),
		)
		return message
	} finally {
		client.end(true)
	}
}

async function sendCommand(
	session: AppSession,
	sn: string,
	operateType: string,
	params: Record<string, unknown>,
) {
	const client = await connectMqtt(session)
	const setTopic = `/app/${session.userId}/${sn}/thing/property/set`
	const replyTopic = `/app/${session.userId}/${sn}/thing/property/set_reply`
	try {
		await subscribe(client, [replyTopic])
		await publish(client, setTopic, {
			from: 'ecoflow-dashboard',
			id: String(Date.now()),
			version: '1.0',
			moduleType: 2,
			operateType,
			params,
		})
		await waitForReply(client, 4000)
	} finally {
		client.end(true)
	}
}

function connectMqtt(session: AppSession) {
	return new Promise<MqttClient>((resolve, reject) => {
		const client = mqtt.connect(`mqtts://${session.mqttUrl}:${session.mqttPort}`, {
			username: session.mqttUser,
			password: session.mqttPassword,
			clientId: `ANDROID_${randomUUID().replaceAll('-', '').toUpperCase()}_${session.userId}`,
			protocolVersion: 4,
			connectTimeout: 8000,
			reconnectPeriod: 0,
		})
		const timer = setTimeout(() => {
			client.end(true)
			reject(new HttpError('Немає зв’язку з хмарою EcoFlow', 502))
		}, 9000)
		client.once('connect', () => {
			clearTimeout(timer)
			resolve(client)
		})
		client.once('error', () => {
			clearTimeout(timer)
			client.end(true)
			reject(new HttpError('Хмара EcoFlow відхилила вхід застосунку', 502))
		})
	})
}

function subscribe(client: MqttClient, topics: string[]) {
	return new Promise<void>((resolve, reject) => {
		client.subscribe(topics, error => {
			if (error) reject(new HttpError('Не вдалося підписатися на дані генератора', 502))
			else resolve()
		})
	})
}

function publish(client: MqttClient, topic: string, payload: Record<string, unknown>) {
	return new Promise<void>((resolve, reject) => {
		client.publish(topic, JSON.stringify(payload), error => {
			if (error) reject(new HttpError('Не вдалося надіслати запит генератору', 502))
			else resolve()
		})
	})
}

function waitForQuota(
	client: MqttClient,
	sn: string,
	timeoutMs: number,
	request: () => Promise<void>,
) {
	return new Promise<Record<string, unknown>>((resolve, reject) => {
		const timer = setTimeout(() => {
			client.removeListener('message', onMessage)
			reject(new HttpError('Генератор не надіслав показники', 502))
		}, timeoutMs)

		function onMessage(_topic: string, payload: Buffer) {
			const quota = extractQuota(payload)
			if (!quota) return
			clearTimeout(timer)
			client.removeListener('message', onMessage)
			resolve(quota)
		}

		client.on('message', onMessage)
		void request().catch(error => {
			clearTimeout(timer)
			client.removeListener('message', onMessage)
			reject(error)
		})
	})
}

function waitForReply(client: MqttClient, timeoutMs: number) {
	return new Promise<void>(resolve => {
		const timer = setTimeout(() => {
			client.removeListener('message', onMessage)
			resolve()
		}, timeoutMs)
		function onMessage() {
			clearTimeout(timer)
			client.removeListener('message', onMessage)
			resolve()
		}
		client.on('message', onMessage)
	})
}

function extractQuota(payload: Buffer) {
	try {
		const json = JSON.parse(payload.toString('utf8')) as Record<string, unknown>
		if (json.operateType === 'latestQuotas' && json.data && typeof json.data === 'object') {
			const data = json.data as { quotaMap?: unknown; online?: unknown }
			if (data.quotaMap && typeof data.quotaMap === 'object') {
				return flattenQuota(data.quotaMap as Record<string, unknown>)
			}
		}
		if (json.params && typeof json.params === 'object') {
			const flat = flattenQuota(json.params as Record<string, unknown>)
			if (Object.keys(flat).some(key => key.startsWith('pd.'))) return flat
		}
		const flat = flattenQuota(json)
		if (Object.keys(flat).some(key => key.startsWith('pd.'))) return flat
		return null
	} catch {
		return null
	}
}

function flattenQuota(
	value: Record<string, unknown>,
	prefix = '',
): Record<string, unknown> {
	const out: Record<string, unknown> = {}
	for (const [key, item] of Object.entries(value)) {
		const path = prefix ? `${prefix}.${key}` : key
		if (item && typeof item === 'object' && !Array.isArray(item)) {
			Object.assign(out, flattenQuota(item as Record<string, unknown>, path))
		} else if (item !== undefined) {
			out[path] = item
		}
	}
	return out
}
