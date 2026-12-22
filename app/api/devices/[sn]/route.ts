import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { assertDeviceVisible, requireUser } from '@/lib/auth'
import { noteLowCharge } from '@/lib/charge-alert'
import { getDeviceQuota } from '@/lib/ecoflow'
import { recordSample } from '@/lib/stats'
import { HttpError } from '@/lib/http-error'
import { parseSerial } from '@/lib/serial'

export const dynamic = 'force-dynamic'
export const maxDuration = 20

export async function GET(
	_req: Request,
	{ params }: { params: Promise<{ sn: string }> },
) {
	try {
		const { sn } = await params
		if (!parseSerial(sn)) {
			throw new HttpError('Некоректний серійний номер', 400)
		}
		const user = await requireUser()
		await assertDeviceVisible(user, sn)
		const quota = await getDeviceQuota(sn)
		await recordSample(sn, quota)
		await noteLowCharge(user, sn, quota)
		return NextResponse.json({ sn, quota })
	} catch (error) {
		return toErrorResponse(error)
	}
}
