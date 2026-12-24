'use client'

import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { AccountBar } from '@/components/account-bar'
import { BoardMenu } from '@/components/board-menu'
import { BoardPosition, useBoardDisclosure, useBoardPosition } from '@/components/board-position'
import { CollapsePanel } from '@/components/collapse-panel'
import { usageSummary } from '@/components/collapsible-section'
import { DeviceGrid } from '@/components/device-grid'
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
} from '@/components/ui'
import type { SessionUser } from '@/lib/auth'
import type { RoomRecord } from '@/lib/db'
import type { PlacedDevice } from '@/lib/rooms'
import {
	formatNumber,
	isLowStationCharge,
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
	const [menuOpen, setMenuOpen] = useState(false)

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

	const lowStations =
		devices?.flatMap(device => {
			if (device.online !== 1) return []
			const quota = quotas[device.sn]?.data
			if (!quota) return []
			const snapshot = readSnapshot(quota)
			if (!isLowStationCharge(snapshot) || snapshot.soc === null) return []
			return [
				{
					sn: device.sn,
					name: (device.deviceName || device.productName || device.sn).trim(),
					soc: snapshot.soc,
				},
			]
		}) ?? []

	const listReady = devices !== null
	const position = useBoardPosition(viewer.id, listReady)
	const returning = position.returning

	useEffect(() => {
		if (!listReady) return
		let cancelled = false
		const forced = new URLSearchParams(window.location.search).get('guide') === '1'
		requestJson<{ hidden: boolean }>('/api/guide')
			.then(data => {
				if (cancelled) return
				setGuideHidden(data.hidden)
				if (forced || (!returning && !data.hidden)) setGuideOpen(true)
			})
			.catch(() => {
				if (!cancelled && forced) setGuideOpen(true)
			})
		return () => {
			cancelled = true
		}
	}, [listReady, returning])

	return (
		<PageFrame>
			<BoardMenu
				open={menuOpen}
				onOpen={() => setMenuOpen(true)}
				onClose={() => setMenuOpen(false)}
				onAddRoom={() => {
					setRoomNotice(null)
					setRoomOpen(true)
				}}
				onGuide={() => setGuideOpen(true)}
			/>
			<AccountBar viewer={viewer} />
			<header className='mb-8'>
				<h1 className='text-xl font-semibold tracking-tight text-foreground'>
					Станції
				</h1>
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
				{lowStations.length > 0 ? (
					<Notice tone='warning'>
						<p className='font-medium'>Низький заряд. Потрібно зарядити:</p>
						<ul className='mt-2 list-disc space-y-1 pl-5'>
							{lowStations.map(station => (
								<li key={station.sn}>
									{station.name} — {formatNumber(station.soc)}%
								</li>
							))}
						</ul>
					</Notice>
				) : null}
				{!devices && !error ? (
					<p className='text-sm text-muted'>Завантаження списку</p>
				) : null}
				{devices?.length === 0 ? (
					<p className='text-sm leading-6 text-muted'>
						Підключених пристроїв немає.
					</p>
				) : null}

				<BoardPosition.Provider value={position}>
				{devices && devices.length > 0
					? groupDevices(devices, rooms).map(group =>
							group.name ? (
								<RoomBlock
									key={group.id}
									id={group.id}
									name={group.name}
									kind={group.id === 'none' ? 'loose' : 'room'}
									devices={group.devices}
									quotas={quotas}
									onOutletChanged={refreshSerial}
									defaultOpen={group.name !== 'Неактивні'}
									guide={
										group.name === 'Неактивні'
											? 'inactive'
											: group.id === rooms.find(room => room.name !== 'Неактивні')?.id
												? 'room'
												: undefined
									}
								/>
							) : (
								<DeviceGrid
									key={group.id}
									items={group.devices.map(device => ({
										key: device.sn,
										node: (
											<DeviceCard
												device={device}
												quota={quotas[device.sn]}
												onOutletChanged={() => refreshSerial(device.sn)}
											/>
										),
									}))}
								/>
							),
						)
					: null}
				</BoardPosition.Provider>
			</div>
			<GuideTour
				open={guideOpen}
				hidden={guideHidden}
				onTarget={target => {
					if (target === 'add-room') setMenuOpen(true)
				}}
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
				className='w-full max-w-md min-w-0 rounded-xl border border-line bg-surface px-5 py-5 sm:px-6 sm:py-6'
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
	id,
	name,
	kind,
	devices,
	quotas,
	onOutletChanged,
	guide,
	defaultOpen = true,
}: {
	id: string
	name: string
	kind: 'room' | 'loose'
	devices: PlacedDevice[]
	quotas: Record<string, QuotaState>
	onOutletChanged: (sn: string) => void
	guide?: 'room' | 'inactive'
	defaultOpen?: boolean
}) {
	const { open, toggle } = useBoardDisclosure(`room:${id}`, defaultOpen)
	const online = devices.filter(device => device.online === 1).length
	const summary =
		devices.length === 0
			? 'Порожньо'
			: `${devices.length} ${deviceWord(devices.length)} · ${online} онлайн`

	return (
		<section
			data-guide={guide}
			className='min-w-0 rounded-xl border border-line bg-surface px-3 py-4 sm:px-4 sm:py-5 md:px-6'
		>
			<button
				type='button'
				aria-expanded={open}
				onClick={toggle}
				className='disclosure-header flex w-full items-start justify-between gap-4 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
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
				<span className='disclosure-toggle shrink-0 pt-1 text-sm font-semibold text-accent'>
					{open ? 'Згорнути' : 'Розгорнути'}
				</span>
			</button>
			<CollapsePanel open={open}>
				<div className='mt-5'>
					{devices.length === 0 ? (
						<p className='text-sm leading-6 text-muted'>
							У цій кімнаті ще немає пристроїв.
						</p>
					) : (
						<DeviceGrid
							items={devices.map(device => ({
								key: device.sn,
								node: (
									<DeviceCard
										device={device}
										quota={quotas[device.sn]}
										onOutletChanged={() => onOutletChanged(device.sn)}
										inset
										guide={device.sn === devices[0]?.sn && guide === 'room'}
									/>
								),
							}))}
						/>
					)}
				</div>
			</CollapsePanel>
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
	const { open, toggle, remember } = useBoardDisclosure(`device:${device.sn}`)
	const keepSwitch = snapshot?.kind === 'socket' || snapshot?.kind === 'generator'
	const outlet = outletFor(snapshot)

	const body = (
		<>
			<div className='flex items-start gap-2'>
				<div className='flex shrink-0 flex-col items-center gap-2'>
					<DeviceImage productName={device.productName} name={title} />
					<Status tone={online ? 'success' : 'neutral'}>
						{online ? 'Онлайн' : 'Офлайн'}
					</Status>
				</div>
				<div className='min-w-0 flex-1'>
					<div className='flex items-center justify-between gap-1'>
						{canOpen ? (
							<Link
								href={`/device/${encodeURIComponent(device.sn)}`}
								onNavigate={() => remember(device.sn)}
								className='min-w-0 rounded-md text-base font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
							>
								{title}
							</Link>
						) : (
							<h2 className='min-w-0 text-base font-semibold text-foreground'>{title}</h2>
						)}
						<button
							type='button'
							aria-expanded={open}
							onClick={toggle}
							className='disclosure-toggle min-w-0 shrink-0 text-sm font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
						>
							<span className='grid justify-items-end'>
								<span className={`col-start-1 row-start-1 ${open ? '' : 'invisible'}`}>
									Згорнути
								</span>
								<span className={`col-start-1 row-start-1 ${open ? 'invisible' : ''}`}>
									Розгорнути
								</span>
							</span>
						</button>
					</div>
					<CollapsePanel open={open}>
						{device.productName ? (
							<p className='mt-1 text-sm text-muted'>{device.productName}</p>
						) : null}
						<p className='mt-1 break-all font-mono text-xs text-muted'>{device.sn}</p>
					</CollapsePanel>
					{device.fromRoomName ? (
						<p className='mt-1 text-sm text-muted'>Раніше: {device.fromRoomName}</p>
					) : null}
					{snapshot ? (
						<CollapsePanel open={!open}>
							<p className='mt-1 text-sm font-medium text-foreground'>
								{usageSummary(snapshot)}
							</p>
						</CollapsePanel>
					) : null}
				</div>
			</div>

			<CollapsePanel open={open}>
			<div className='mt-6'>
				{!online ? (
					<p className='text-sm leading-6 text-muted'>
						Пристрій вимкнено або не на зв’язку.
					</p>
				) : null}

				{online && quota?.error ? (
					<Notice tone='danger'>{quota.error}</Notice>
				) : null}

				{online && snapshot && isLowStationCharge(snapshot) && snapshot.soc !== null ? (
					<div className='mb-4'>
						<Notice tone='warning'>
							Низький заряд: {title} — {formatNumber(snapshot.soc)}%. Потрібно
							зарядити.
						</Notice>
					</div>
				) : null}

				{online && !quota ? (
					<p className='text-sm text-muted'>Завантаження показників</p>
				) : null}

				{snapshot?.family === 'generator' ? (
					<div>
						<Metric
							label='Паливо'
							value={metricValue(snapshot.soc)}
							unit={snapshot.soc !== null ? '%' : undefined}
						/>
						<div className='mt-6 grid grid-cols-2 gap-4'>
							<Metric
								label='Потужність'
								value={metricValue(snapshot.wattsOut)}
								unit={snapshot.wattsOut !== null ? 'Вт' : undefined}
							/>
							<Metric
								label='Мотор'
								value={
									snapshot.motorOn === null
										? '—'
										: snapshot.motorOn
											? 'Працює'
											: 'Зупинено'
								}
							/>
						</div>
					</div>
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
				{snapshot && snapshot.family !== 'plug' && snapshot.family !== 'generator' ? (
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
							onNavigate={() => remember(device.sn)}
							className='text-sm font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-md'
						>
							{snapshot.controllable ? 'Керування' : 'Стан'}
						</Link>
					</p>
				) : null}
			</div>
			{online && outlet && !keepSwitch ? (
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
			</CollapsePanel>
		</>
	)

	return (
		<article
			id={`device-${device.sn}`}
			data-guide={guide ? 'device' : undefined}
			className={`flex min-w-0 flex-col rounded-xl border border-line p-4 sm:p-6 ${
				inset ? 'bg-background' : 'bg-surface'
			}`}
		>
			{body}
			{online && outlet && keepSwitch ? (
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
	const ordered = [
		...rooms.filter(room => room.name !== 'Неактивні'),
		...rooms.filter(room => room.name === 'Неактивні'),
	]
	const groups = ordered.map(room => ({
		id: room.id,
		name: room.name,
		devices: devices.filter(device => device.roomId === room.id),
	}))
	const loose = devices.filter(device => !device.roomId)
	if (loose.length > 0) {
		const inactiveIndex = groups.findIndex(group => group.name === 'Неактивні')
		const looseGroup = { id: 'none', name: 'Без кімнати', devices: loose }
		if (inactiveIndex >= 0) groups.splice(inactiveIndex, 0, looseGroup)
		else groups.push(looseGroup)
	}
	return groups
}

function outletFor(snapshot: ReturnType<typeof readSnapshot> | null) {
	if (!snapshot) return null
	if (snapshot.family === 'plug' && snapshot.plugOn !== null) {
		return { action: 'socket', enabled: snapshot.plugOn, label: 'Розетка' }
	}
	if (snapshot.family === 'generator' && snapshot.motorOn !== null) {
		return { action: 'motor', enabled: snapshot.motorOn, label: 'Мотор' }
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
