import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { assertDeviceVisible, requireUser } from '@/lib/auth'
import { recordAudit } from '@/lib/db'
import { buildDeviceCommand } from '@/lib/device-actions'
import { setDeviceQuota } from '@/lib/ecoflow'
import { HttpError } from '@/lib/http-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 20

export async function POST(
	req: Request,
	{ params }: { params: Promise<{ sn: string }> },
) {
	try {
		const { sn } = await params
		const user = await requireUser()
		await assertDeviceVisible(user, sn)
		const body = await readBody(req)
		const command = buildDeviceCommand(sn, body.action, body.value)
		const result = await setDeviceQuota(command)
		await recordAudit({
			userId: user.id,
			email: user.email,
			action: 'control',
			sn,
			detail: `${String(body.action)}=${String(body.value)}`,
			ok: true,
		})
		return NextResponse.json({ ok: true, result })
	} catch (error) {
		const user = await requireUser().catch(() => null)
		if (user) {
			const { sn } = await params
			await recordAudit({
				userId: user.id,
				email: user.email,
				action: 'control',
				sn,
				detail: error instanceof Error ? error.message : 'Помилка',
				ok: false,
			})
		}
		return toErrorResponse(error)
	}
}

async function readBody(
	req: Request,
): Promise<{ action: unknown; value: unknown }> {
	let body: unknown
	try {
		body = await req.json()
	} catch {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		throw new HttpError('Некоректне тіло запиту', 400)
	}
	const record = body as { action?: unknown; value?: unknown }
	return { action: record.action, value: record.value }
}
