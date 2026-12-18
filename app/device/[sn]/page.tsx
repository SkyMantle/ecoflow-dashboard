import { notFound } from 'next/navigation'
import { DevicePanel } from '@/components/device-panel'
import { requirePageUser } from '@/lib/auth'
import { isDeviceHidden } from '@/lib/db'
import { parseSerial } from '@/lib/serial'

export default async function DevicePage({
	params,
}: {
	params: Promise<{ sn: string }>
}) {
	const { sn } = await params
	if (!parseSerial(sn)) notFound()
	const viewer = await requirePageUser()
	if (viewer.role !== 'admin' && (await isDeviceHidden(sn))) notFound()
	return <DevicePanel sn={sn} viewer={viewer} />
}
