import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import { canCreateRooms, hiddenSerials } from '@/lib/db'
import { getDeviceList } from '@/lib/ecoflow'
import { placeDevices } from '@/lib/rooms'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function GET() {
	try {
		const user = await requireUser()
		const hidden = await hiddenSerials()
		const listed = await getDeviceList()
		const placed = await placeDevices(
			listed.devices.filter(device => !hidden.has(device.sn)),
		)
		return NextResponse.json({
			devices: placed.devices,
			rooms: placed.rooms,
			warnings: listed.warnings,
			canCreateRooms: user.role === 'admin' || (await canCreateRooms(user.id)),
		})
	} catch (error) {
		return toErrorResponse(error)
	}
}
