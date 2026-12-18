const SERIAL_PATTERN = /^[A-Za-z0-9]{4,32}$/

export function parseSerial(value: string): string | null {
	const serial = value.trim()
	return SERIAL_PATTERN.test(serial) ? serial : null
}
