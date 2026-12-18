export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
	const response = await fetch(url, init)
	let payload: unknown = null
	try {
		payload = await response.json()
	} catch {
		payload = null
	}

	const message =
		payload &&
		typeof payload === 'object' &&
		'error' in payload &&
		typeof payload.error === 'string'
			? payload.error
			: null

	if (response.status === 401 && typeof window !== 'undefined') {
		window.location.assign('/login')
	}

	if (!response.ok || message) {
		throw new Error(message ?? 'Не вдалося отримати дані')
	}

	return payload as T
}
