import { listPresence, listRooms, readMeta, roomAssignments } from '@/lib/db'
import type { EcoflowDevice } from '@/lib/ecoflow'
import { prepareDevices } from '@/lib/presence'

export interface PlacedDevice extends EcoflowDevice {
	roomId: string | null
	roomName: string | null
	fromRoomName: string | null
}

export async function placeDevices(devices: EcoflowDevice[]) {
	const prepared = await prepareDevices(devices)
	const [rooms, assigned, presence, inactiveId] = await Promise.all([
		listRooms(),
		roomAssignments(),
		listPresence(),
		readMeta('inactive_room_id'),
	])
	const byId = new Map(rooms.map(room => [room.id, room]))
	return {
		rooms,
		devices: prepared.map(device => {
			const room = byId.get(assigned.get(device.sn) ?? '')
			const previousId = presence.get(device.sn)?.previousRoomId
			const fromRoom =
				room?.id === inactiveId
					? previousId
						? (byId.get(previousId)?.name ?? 'Кімнату видалено')
						: 'Без кімнати'
					: null
			return {
				...device,
				roomId: room?.id ?? null,
				roomName: room?.name ?? null,
				fromRoomName: fromRoom,
			}
		}),
	}
}
