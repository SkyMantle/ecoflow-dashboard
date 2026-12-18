import nodemailer from 'nodemailer'

export async function notifyPendingUser(user: { name: string; email: string }) {
	const to = process.env.NOTIFY_EMAIL?.trim()
	const host = process.env.SMTP_HOST?.trim()
	if (!to || !host) return false

	const port = Number(process.env.SMTP_PORT ?? 587)
	const userName = process.env.SMTP_USER?.trim()
	const transport = nodemailer.createTransport({
		host,
		port,
		secure: process.env.SMTP_SECURE === 'true' || port === 465,
		auth: userName
			? { user: userName, pass: process.env.SMTP_PASS ?? '' }
			: undefined,
	})

	await transport.sendMail({
		from: process.env.SMTP_FROM?.trim() || userName,
		to,
		subject: 'EcoFlow: потрібне підтвердження користувача',
		text: [
			`${user.name} (${user.email}) зареєструвався і чекає підтвердження.`,
			'Відкрийте сторінку адміністрування і підтвердьте або відхиліть доступ.',
		].join('\n'),
	})
	return true
}
