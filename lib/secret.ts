import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'
import { HttpError } from '@/lib/http-error'

function encryptionKey() {
	const secret = process.env.AUTH_SECRET?.trim()
	if (!secret) {
		throw new HttpError('Не задано AUTH_SECRET', 500)
	}
	return createHash('sha256').update(secret).digest()
}

export function encryptSecret(plain: string) {
	const iv = randomBytes(12)
	const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
	const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
	const tag = cipher.getAuthTag()
	return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`
}

export function decryptSecret(payload: string) {
	const [ivHex, tagHex, dataHex] = payload.split(':')
	if (!ivHex || !tagHex || !dataHex) {
		throw new HttpError('Збережений ключ пошкоджено', 500)
	}
	const decipher = createDecipheriv(
		'aes-256-gcm',
		encryptionKey(),
		Buffer.from(ivHex, 'hex'),
	)
	decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
	return Buffer.concat([
		decipher.update(Buffer.from(dataHex, 'hex')),
		decipher.final(),
	]).toString('utf8')
}
