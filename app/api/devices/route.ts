import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import { hiddenSerials } from '@/lib/db'
import { getDeviceList } from '@/lib/ecoflow'

export const dynamic = 'force-dynamic'

export async function GET() {
	try {
		await requireUser()
		const hidden = await hiddenSerials()
		const devices = (await getDeviceList()).filter(device => !hidden.has(device.sn))
		return NextResponse.json({ devices })
	} catch (error) {
		return toErrorResponse(error)
	}
}
