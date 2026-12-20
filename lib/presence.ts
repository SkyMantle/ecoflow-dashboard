import {
	assignDeviceRooms,
	createRoom,
	deviceNameOverrides,
	listPresence,
	listRooms,
	readMeta,
	roomAssignments,
	savePresenceMany,
	writeMeta,
} from '@/lib/db'
import type { EcoflowDevice } from '@/lib/ecoflow'

const INACTIVE_AFTER_MS = 60 * 60 * 1000
const INACTIVE_ROOM_NAME = 'Неактивні'

export async function prepareDevices(devices: EcoflowDevice[]) {
	await syncInactiveDevices(devices)
	const names = await deviceNameOverrides()
	return devices.map(device => ({
		...device,
		deviceName: names.get(device.sn) || device.deviceName,
	}))
}

async function syncInactiveDevices(devices: EcoflowDevice[]) {
	const inactiveId = await inactiveRoomId()
	const [assigned, presence, rooms] = await Promise.all([
		roomAssignments(),
		listPresence(),
		listRooms(),
	])
	const roomIds = new Set(rooms.map(room => room.id))
	const now = Date.now()
	const presenceWrites: {
		sn: string
		offlineSince: number | null
		previousRoomId: string | null
	}[] = []
	const roomWrites: { sn: string; roomId: string | null }[] = []

	for (const device of devices) {
		const current = presence.get(device.sn)
		const roomId = assigned.get(device.sn) ?? null
		if (device.online === 1) {
			if (roomId === inactiveId) {
				const previous = current?.previousRoomId
				const restore =
					previous && previous !== inactiveId && roomIds.has(previous)
						? previous
						: null
				roomWrites.push({ sn: device.sn, roomId: restore })
			}
			if (current && (current.offlineSince !== null || current.previousRoomId !== null)) {
				presenceWrites.push({ sn: device.sn, offlineSince: null, previousRoomId: null })
			}
			continue
		}

		const offlineSince = current?.offlineSince ?? now
		if (current?.offlineSince == null) {
			presenceWrites.push({
				sn: device.sn,
				offlineSince,
				previousRoomId: current?.previousRoomId ?? null,
			})
		}
		if (now - offlineSince < INACTIVE_AFTER_MS || roomId === inactiveId) continue
		presenceWrites.push({ sn: device.sn, offlineSince, previousRoomId: roomId })
		roomWrites.push({ sn: device.sn, roomId: inactiveId })
	}

	await savePresenceMany(presenceWrites)
	await assignDeviceRooms(roomWrites)
}

async function inactiveRoomId() {
	const saved = await readMeta('inactive_room_id')
	const rooms = await listRooms()
	if (saved && rooms.some(room => room.id === saved)) return saved
	const existing = rooms.find(
		room => room.name.toLocaleLowerCase('uk') === INACTIVE_ROOM_NAME.toLocaleLowerCase('uk'),
	)
	const room = existing ?? (await createRoom(INACTIVE_ROOM_NAME))
	await writeMeta('inactive_room_id', room.id)
	return room.id
}

export async function isInactiveRoom(id: string) {
	return (await inactiveRoomId()) === id
}
