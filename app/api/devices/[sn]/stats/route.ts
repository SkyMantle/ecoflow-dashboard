import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { assertDeviceVisible, requireUser } from '@/lib/auth'
import { HttpError } from '@/lib/http-error'
import { parseSerial } from '@/lib/serial'
import { readDeviceStats } from '@/lib/stats'

export const dynamic = 'force-dynamic'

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
		return NextResponse.json(await readDeviceStats(sn))
	} catch (error) {
		return toErrorResponse(error)
	}
}
