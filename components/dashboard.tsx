'use client'

import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { AccountBar } from '@/components/account-bar'
import { usageSummary } from '@/components/collapsible-section'
import { DeviceImage } from '@/components/device-image'
import { GuideTour } from '@/components/guide-tour'
import { OutletSwitch } from '@/components/outlet-switch'
import {
	Metric,
	Notice,
	PageFrame,
	Status,
	primaryButtonClass,
	secondaryButtonClass,
	textLinkClass,
} from '@/components/ui'
import type { SessionUser } from '@/lib/auth'
import type { RoomRecord } from '@/lib/db'
import type { PlacedDevice } from '@/lib/rooms'
import {
	formatNumber,
	readSnapshot,
	type Quota,
} from '@/lib/quota'
import { requestJson } from '@/lib/request-json'

interface QuotaState {
	data?: Quota
	error?: string
}

const POLL_MS = 30_000

export function Dashboard({ viewer }: { viewer: SessionUser }) {
	const [devices, setDevices] = useState<PlacedDevice[] | null>(null)
	const [rooms, setRooms] = useState<RoomRecord[]>([])
	const [warnings, setWarnings] = useState<string[]>([])
	const [error, setError] = useState<string | null>(null)
	const [quotas, setQuotas] = useState<Record<string, QuotaState>>({})
	const [roomOpen, setRoomOpen] = useState(false)
	const [roomName, setRoomName] = useState('')
	const [roomBusy, setRoomBusy] = useState(false)
	const [roomNotice, setRoomNotice] = useState<string | null>(null)
	const [guideOpen, setGuideOpen] = useState(false)
	const [guideHidden, setGuideHidden] = useState(false)
	const [canCreateRooms, setCanCreateRooms] = useState(viewer.role === 'admin')

	useEffect(() => {
		let cancelled = false
		const loadList = () => {
			requestJson<{
				devices: PlacedDevice[]
				rooms?: RoomRecord[]
				warnings?: string[]
				canCreateRooms?: boolean
			}>('/api/devices')
				.then(data => {
					if (!cancelled) {
						setDevices(data.devices)
						setRooms(data.rooms ?? [])
						setWarnings(data.warnings ?? [])
						setCanCreateRooms(Boolean(data.canCreateRooms))
					}
				})
				.catch(reason => {
					if (!cancelled) setError(errorMessage(reason))
				})
		}
		loadList()
		const id = window.setInterval(loadList, 60_000)
		return () => {
			cancelled = true
			window.clearInterval(id)
		}
	}, [])

	function refreshSerial(sn: string) {
		requestJson<{ quota: Quota }>(`/api/devices/${encodeURIComponent(sn)}`)
			.then(data => {
				setQuotas(prev => ({ ...prev, [sn]: { data: data.quota } }))
			})
			.catch(reason => {
				setQuotas(prev => ({
					...prev,
					[sn]: { error: errorMessage(reason), data: prev[sn]?.data },
				}))
			})
	}

	const onlineKey =
		devices
			?.filter(device => device.online === 1)
			.map(device => device.sn)
			.join('|') ?? ''

	useEffect(() => {
		if (!onlineKey) return
		const serials = onlineKey.split('|')
		let cancelled = false

		const load = () => {
			for (const sn of serials) {
				requestJson<{ quota: Quota }>(`/api/devices/${encodeURIComponent(sn)}`)
					.then(data => {
						if (cancelled) return
						setQuotas(prev => ({ ...prev, [sn]: { data: data.quota } }))
					})
					.catch(reason => {
						if (cancelled) return
						setQuotas(prev => ({
							...prev,
							[sn]: {
								error: errorMessage(reason),
								data: prev[sn]?.data,
							},
						}))
					})
			}
		}

		load()
		const id = window.setInterval(load, POLL_MS)
		return () => {
			cancelled = true
			window.clearInterval(id)
		}
	}, [onlineKey])

	const listReady = devices !== null

	useEffect(() => {
		if (!listReady) return
		let cancelled = false
		const forced = new URLSearchParams(window.location.search).get('guide') === '1'
		requestJson<{ hidden: boolean }>('/api/guide')
			.then(data => {
				if (cancelled) return
				setGuideHidden(data.hidden)
				if (forced || !data.hidden) setGuideOpen(true)
			})
			.catch(() => {
				if (!cancelled && forced) setGuideOpen(true)
			})
		return () => {
			cancelled = true
		}
	}, [listReady])

	return (
		<PageFrame>
			<AccountBar viewer={viewer} />
			<header className='mb-8'>
				<h1 className='text-xl font-semibold tracking-tight text-foreground'>
					Станції
				</h1>
				<div className='mt-2 flex flex-col items-start'>
					<button
						type='button'
						onClick={() => {
							setRoomNotice(null)
							setRoomOpen(true)
						}}
						className={textLinkClass}
						data-guide='add-room'
					>
						Додати кімнату
					</button>
					<button
						type='button'
						onClick={() => setGuideOpen(true)}
						className={textLinkClass}
					>
						Посібник
					</button>
				</div>
			</header>

			<div className='space-y-6'>
				{error ? <Notice tone='danger'>{error}</Notice> : null}
				{roomNotice ? <Notice tone='success'>{roomNotice}</Notice> : null}
				{roomOpen ? (
					<RoomDialog
						name={roomName}
						busy={roomBusy}
						onName={setRoomName}
						onClose={() => setRoomOpen(false)}
						admin={canCreateRooms}
						onSubmit={async event => {
							event.preventDefault()
							setRoomBusy(true)
							setError(null)
							try {
								const result = await requestJson<{ created?: boolean }>('/api/rooms', {
									method: 'POST',
									headers: { 'Content-Type': 'application/json' },
									body: JSON.stringify({ name: roomName }),
								})
								setRoomOpen(false)
								setRoomName('')
								setRoomNotice(
									result.created
										? 'Кімнату створено.'
										: 'Запит надіслано на підтвердження.',
								)
								if (result.created) {
									const data = await requestJson<{
										devices: PlacedDevice[]
										rooms?: RoomRecord[]
									}>('/api/devices')
									setDevices(data.devices)
									setRooms(data.rooms ?? [])
								}
							} catch (reason) {
								setError(errorMessage(reason))
							} finally {
								setRoomBusy(false)
							}
						}}
					/>
				) : null}
				{warnings.map(warning => (
					<Notice key={warning} tone='warning'>
						{warning}
					</Notice>
				))}
				{!devices && !error ? (
					<p className='text-sm text-muted'>Завантаження списку</p>
				) : null}
				{devices?.length === 0 ? (
					<p className='text-sm leading-6 text-muted'>
						Підключених пристроїв немає.
					</p>
				) : null}

				{devices && devices.length > 0
					? groupDevices(devices, rooms).map(group =>
							group.name ? (
								<RoomBlock
									key={group.id}
									name={group.name}
									kind={group.id === 'none' ? 'loose' : 'room'}
									devices={group.devices}
									quotas={quotas}
									onOutletChanged={refreshSerial}
									guide={
										group.name === 'Неактивні'
											? 'inactive'
											: group.id === rooms[0]?.id
												? 'room'
												: undefined
									}
								/>
							) : (
								<ul key={group.id} className='grid gap-4 md:grid-cols-2'>
									{group.devices.map(device => (
										<li key={device.sn}>
											<DeviceCard
												device={device}
												quota={quotas[device.sn]}
												onOutletChanged={() => refreshSerial(device.sn)}
											/>
										</li>
									))}
								</ul>
							),
						)
					: null}
			</div>
			<GuideTour
				open={guideOpen}
				hidden={guideHidden}
				onClose={hide => {
					setGuideOpen(false)
					setGuideHidden(hide)
					void requestJson('/api/guide', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ hidden: hide }),
					})
					if (window.location.search.includes('guide=1')) {
						window.history.replaceState(null, '', '/')
					}
				}}
			/>
		</PageFrame>
	)
}

function RoomDialog({
	name,
	busy,
	onName,
	onClose,
	onSubmit,
	admin,
}: {
	name: string
	busy: boolean
	onName: (value: string) => void
	onClose: () => void
	onSubmit: (event: FormEvent) => void
	admin: boolean
}) {
	return (
		<div className='fixed inset-0 z-20 flex items-center justify-center bg-black/40 px-6'>
			<form
				role='dialog'
				aria-modal='true'
				aria-labelledby='room-dialog-title'
				onSubmit={onSubmit}
				className='w-full max-w-md rounded-xl border border-line bg-surface px-6 py-6'
			>
				<h2 id='room-dialog-title' className='text-base font-semibold text-foreground'>
					Додати кімнату
				</h2>
				<p className='mt-2 text-sm leading-6 text-muted'>
					{admin
						? 'Кімната з’явиться на сторінці пристроїв одразу.'
						: 'Кімната з’явиться після підтвердження.'}
				</p>
				<label className='mt-5 block text-sm font-medium text-foreground'>
					Назва кімнати
					<input
						value={name}
						onChange={event => onName(event.target.value)}
						required
						maxLength={40}
						autoFocus
						className='mt-2 h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
					/>
				</label>
				<div className='mt-5 flex flex-wrap gap-3'>
					<button type='submit' disabled={busy} className={primaryButtonClass}>
						{busy ? 'Зберігаю' : admin ? 'Створити' : 'Надіслати запит'}
					</button>
					<button type='button' onClick={onClose} className={secondaryButtonClass}>
						Скасувати
					</button>
				</div>
			</form>
		</div>
	)
}

function RoomBlock({
	name,
	kind,
	devices,
	quotas,
	onOutletChanged,
	guide,
}: {
	name: string
	kind: 'room' | 'loose'
	devices: PlacedDevice[]
	quotas: Record<string, QuotaState>
	onOutletChanged: (sn: string) => void
	guide?: 'room' | 'inactive'
}) {
	const [open, setOpen] = useState(true)
	const online = devices.filter(device => device.online === 1).length
	const summary =
		devices.length === 0
			? 'Порожньо'
			: `${devices.length} ${deviceWord(devices.length)} · ${online} онлайн`

	return (
		<section
			data-guide={guide}
			className='rounded-xl border border-line bg-surface px-4 py-5 md:px-6'
		>
			<button
				type='button'
				aria-expanded={open}
				onClick={() => setOpen(value => !value)}
				className='flex w-full items-start justify-between gap-4 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
			>
				<span className='min-w-0'>
					<span className='block text-xs font-medium text-muted'>
						{kind === 'room' ? 'Кімната' : 'Поза кімнатами'}
					</span>
					<h2 className='mt-1 truncate text-lg font-semibold tracking-tight text-foreground'>
						{name}
					</h2>
					<span className='mt-2 block text-sm text-muted'>{summary}</span>
				</span>
				<span className='shrink-0 pt-1 text-sm font-semibold text-accent'>
					{open ? 'Згорнути' : 'Розгорнути'}
				</span>
			</button>
			{open ? (
				<div className='mt-5'>
					{devices.length === 0 ? (
						<p className='text-sm leading-6 text-muted'>
							У цій кімнаті ще немає пристроїв.
						</p>
					) : (
						<ul className='grid gap-4 md:grid-cols-2'>
							{devices.map(device => (
								<li key={device.sn}>
									<DeviceCard
										device={device}
										quota={quotas[device.sn]}
										onOutletChanged={() => onOutletChanged(device.sn)}
										inset
										guide={device.sn === devices[0]?.sn && guide === 'room'}
									/>
								</li>
							))}
						</ul>
					)}
				</div>
			) : null}
		</section>
	)
}

function deviceWord(count: number) {
	const mod10 = count % 10
	const mod100 = count % 100
	if (mod10 === 1 && mod100 !== 11) return 'пристрій'
	if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'пристрої'
	return 'пристроїв'
}

function DeviceCard({
	device,
	quota,
	onOutletChanged,
	inset = false,
	guide = false,
}: {
	device: PlacedDevice
	quota?: QuotaState
	onOutletChanged: () => void
	inset?: boolean
	guide?: boolean
}) {
	const online = device.online === 1
	const snapshot = quota?.data ? readSnapshot(quota.data) : null
	const title = (device.deviceName || device.productName || 'Станція EcoFlow').trim()
	const canOpen = online && snapshot !== null
	const [open, setOpen] = useState(true)
	const keepSwitch = snapshot?.kind === 'socket' || snapshot?.kind === 'generator'

	const body = (
		<>
			<div className='flex items-start justify-between gap-4'>
				<div className='flex min-w-0 items-start gap-3'>
				<DeviceImage productName={device.productName} name={title} />
				<div className='min-w-0'>
					{canOpen ? (
						<Link
							href={`/device/${encodeURIComponent(device.sn)}`}
							className='block truncate rounded-md text-base font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
						>
							{title}
						</Link>
					) : (
						<h2 className='truncate text-base font-semibold text-foreground'>{title}</h2>
					)}
					{open && device.productName ? (
						<p className='mt-1 text-sm text-muted'>{device.productName}</p>
					) : null}
					{open ? (
						<p className='mt-1 font-mono text-xs text-muted'>{device.sn}</p>
					) : null}
					{device.fromRoomName ? (
						<p className='mt-1 text-sm text-muted'>Раніше: {device.fromRoomName}</p>
					) : null}
					{!open && snapshot ? (
						<p className='mt-2 text-sm font-medium text-foreground'>
							{usageSummary(snapshot)}
						</p>
					) : null}
				</div>
				</div>
				<div className='flex shrink-0 items-center gap-3'>
					<Status tone={online ? 'success' : 'neutral'}>
						{online ? 'Онлайн' : 'Офлайн'}
					</Status>
					<button
						type='button'
						aria-expanded={open}
						onClick={() => setOpen(value => !value)}
						className='text-sm font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-md'
					>
						{open ? 'Згорнути' : 'Розгорнути'}
					</button>
				</div>
			</div>

			{open ? (
			<div className='mt-6'>
				{!online ? (
					<p className='text-sm leading-6 text-muted'>
						Пристрій вимкнено або не на зв’язку.
					</p>
				) : null}

				{online && quota?.error ? (
					<Notice tone='danger'>{quota.error}</Notice>
				) : null}

				{online && !quota ? (
					<p className='text-sm text-muted'>Завантаження показників</p>
				) : null}

				{snapshot?.family === 'plug' ? (
					<div>
						<Metric
							label='Потужність'
							value={metricValue(snapshot.wattsOut)}
							unit={snapshot.wattsOut !== null ? 'Вт' : undefined}
						/>
						<div className='mt-6 grid grid-cols-2 gap-4'>
							<Metric
								label='Напруга'
								value={metricValue(snapshot.volts)}
								unit={snapshot.volts !== null ? 'В' : undefined}
							/>
							<Metric
								label='Розетка'
								value={snapshot.plugOn ? 'Увімкнено' : 'Вимкнено'}
							/>
						</div>
					</div>
				) : null}
				{snapshot && snapshot.family !== 'plug' ? (
					<div>
						{snapshot.soc !== null ? (
							<div>
								<Metric
									label='Заряд'
									value={formatNumber(snapshot.soc)}
									unit='%'
								/>
								<div
									className='mt-3 h-1 overflow-hidden rounded-full bg-background'
									aria-hidden='true'
								>
									<div
										className='h-full rounded-full bg-accent'
										style={{
											width: `${Math.min(100, Math.max(0, snapshot.soc))}%`,
										}}
									/>
								</div>
							</div>
						) : (
							<p className='text-sm text-muted'>Заряд недоступний</p>
						)}
						<div className='mt-6 grid grid-cols-2 gap-4'>
							<Metric
								label='Вхід'
								value={metricValue(snapshot.wattsIn)}
								unit={snapshot.wattsIn !== null ? 'Вт' : undefined}
							/>
							<Metric
								label='Вихід'
								value={metricValue(snapshot.wattsOut)}
								unit={snapshot.wattsOut !== null ? 'Вт' : undefined}
							/>
						</div>
					</div>
				) : null}
				{canOpen ? (
					<p className='mt-6'>
						<Link
							href={`/device/${encodeURIComponent(device.sn)}`}
							className='text-sm font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-md'
						>
							{snapshot.controllable ? 'Керування' : 'Стан'}
						</Link>
					</p>
				) : null}
			</div>
			) : null}
		</>
	)

	const outlet = outletFor(snapshot)

	return (
		<article
			data-guide={guide ? 'device' : undefined}
			className={`flex h-full flex-col rounded-xl border border-line p-6 ${
				inset ? 'bg-background' : 'bg-surface'
			}`}
		>
			{body}
			{online && outlet && (open || keepSwitch) ? (
				<div className='mt-6 border-t border-line pt-4' data-guide={guide ? 'switch' : undefined}>
					<OutletSwitch
						sn={device.sn}
						action={outlet.action}
						enabled={outlet.enabled}
						label={outlet.label}
						onChanged={onOutletChanged}
					/>
				</div>
			) : null}
		</article>
	)
}

function groupDevices(devices: PlacedDevice[], rooms: RoomRecord[]) {
	if (rooms.length === 0) {
		return [{ id: 'all', name: null as string | null, devices }]
	}
	const groups = rooms.map(room => ({
		id: room.id,
		name: room.name,
		devices: devices.filter(device => device.roomId === room.id),
	}))
	const loose = devices.filter(device => !device.roomId)
	if (loose.length > 0) {
		groups.push({ id: 'none', name: 'Без кімнати', devices: loose })
	}
	return groups
}

function outletFor(snapshot: ReturnType<typeof readSnapshot> | null) {
	if (!snapshot) return null
	if (snapshot.family === 'plug' && snapshot.plugOn !== null) {
		return { action: 'socket', enabled: snapshot.plugOn, label: 'Розетка' }
	}
	if (
		(snapshot.family === 'legacy' || snapshot.family === 'delta3') &&
		snapshot.acOn !== null
	) {
		return { action: 'ac', enabled: snapshot.acOn, label: 'Розетки' }
	}
	return null
}

function metricValue(value: number | null): string {
	return value === null ? '—' : formatNumber(value)
}

function errorMessage(reason: unknown): string {
	return reason instanceof Error ? reason.message : 'Невідома помилка'
}
