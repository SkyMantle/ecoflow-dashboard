'use client'

import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { AccountBar } from '@/components/account-bar'
import { DeviceImage } from '@/components/device-image'
import {
	Notice,
	PageFrame,
	Status,
	primaryButtonClass,
	secondaryButtonClass,
} from '@/components/ui'
import type { SessionUser } from '@/lib/auth'
import type { RoomRecord } from '@/lib/db'
import type { EcoflowDevice } from '@/lib/ecoflow'
import { requestJson } from '@/lib/request-json'

interface AdminDevice extends EcoflowDevice {
	hidden: boolean
	roomId: string | null
	roomName: string | null
	fromRoomName: string | null
}

interface PendingUser {
	id: string
	email: string
	name: string
	createdAt: number
}

interface AuditEntry {
	id: number
	at: number
	email: string
	action: string
	sn: string | null
	detail: string | null
	ok: number
}

const actionLabel: Record<string, string> = {
	login: 'Вхід',
	login_failed: 'Невдалий вхід',
	logout: 'Вихід',
	register: 'Реєстрація',
	approve_user: 'Підтверджено користувача',
	reject_user: 'Відхилено користувача',
	control: 'Керування',
	hide_device: 'Приховано пристрій',
	show_device: 'Показано пристрій',
	add_ecoflow_account: 'Додано акаунт EcoFlow',
	remove_ecoflow_account: 'Прибрано акаунт EcoFlow',
	add_ecoflow_app_account: 'Додано вхід застосунку EcoFlow',
	remove_ecoflow_app_account: 'Прибрано вхід застосунку EcoFlow',
	create_room: 'Створено кімнату',
	rename_room: 'Перейменовано кімнату',
	delete_room: 'Видалено кімнату',
	assign_device: 'Пристрій додано в кімнату',
	request_room: 'Запит на кімнату',
	approve_room: 'Підтверджено кімнату',
	reject_room: 'Відхилено кімнату',
	rename_device: 'Змінено назву пристрою',
	grant_room_right: 'Надано право створювати кімнати',
	revoke_room_right: 'Забрано право створювати кімнати',
	low_charge: 'Попередження: низький заряд',
	battery_soh: 'Внесено стан акумулятора',
	generator_service: 'Виконано ТО генератора',
}

type Tool =
	| 'users'
	| 'roomRequests'
	| 'rights'
	| 'accounts'
	| 'appAccounts'
	| 'rooms'
	| 'devices'
	| 'log'

interface EcoflowAppAccountView {
	id: string
	label: string
	email: string
}

interface RoomRight {
	id: string
	name: string
	email: string
	allowed: boolean
}

interface RoomRequest {
	id: string
	name: string
	email: string
	createdAt: number
}

interface EcoflowAccountView {
	id: string
	label: string
	accessKey: string
	source: 'env' | 'saved'
}

const inputClass =
	'mt-2 h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

export function AdminPanel({ viewer }: { viewer: SessionUser }) {
	const [devices, setDevices] = useState<AdminDevice[] | null>(null)
	const [rooms, setRooms] = useState<RoomRecord[] | null>(null)
	const [accounts, setAccounts] = useState<EcoflowAccountView[] | null>(null)
	const [appAccounts, setAppAccounts] = useState<EcoflowAppAccountView[] | null>(null)
	const [users, setUsers] = useState<PendingUser[] | null>(null)
	const [entries, setEntries] = useState<AuditEntry[] | null>(null)
	const [logPage, setLogPage] = useState(1)
	const [logPages, setLogPages] = useState(1)
	const [error, setError] = useState<string | null>(null)
	const [busySn, setBusySn] = useState<string | null>(null)
	const [busyUser, setBusyUser] = useState<string | null>(null)
	const [busyAccount, setBusyAccount] = useState(false)
	const [label, setLabel] = useState('')
	const [accessKey, setAccessKey] = useState('')
	const [secretKey, setSecretKey] = useState('')
	const [appLabel, setAppLabel] = useState('')
	const [appEmail, setAppEmail] = useState('')
	const [appPassword, setAppPassword] = useState('')
	const [busyAppAccount, setBusyAppAccount] = useState(false)
	const [roomName, setRoomName] = useState('')
	const [busyRoom, setBusyRoom] = useState<string | null>(null)
	const [editingRoom, setEditingRoom] = useState<string | null>(null)
	const [editingName, setEditingName] = useState('')
	const [roomRequests, setRoomRequests] = useState<RoomRequest[] | null>(null)
	const [tool, setTool] = useState<Tool>('users')
	const [editingDevice, setEditingDevice] = useState<string | null>(null)
	const [deviceName, setDeviceName] = useState('')
	const [roomRights, setRoomRights] = useState<RoomRight[] | null>(null)
	const [busyRight, setBusyRight] = useState<string | null>(null)

	async function loadLog(page: number) {
		const logData = await requestJson<{
			entries: AuditEntry[]
			page: number
			pages: number
		}>(`/api/admin/log?page=${page}`)
		setEntries(logData.entries)
		setLogPage(logData.page)
		setLogPages(logData.pages)
	}

	async function load() {
		const [deviceData, accountData, appAccountData, userData, requestData, rightsData] =
			await Promise.all([
				requestJson<{ devices: AdminDevice[]; rooms?: RoomRecord[] }>('/api/admin/devices'),
				requestJson<{ accounts: EcoflowAccountView[] }>('/api/admin/accounts'),
				requestJson<{ accounts: EcoflowAppAccountView[] }>('/api/admin/app-accounts'),
				requestJson<{ users: PendingUser[] }>('/api/admin/users'),
				requestJson<{ requests: RoomRequest[] }>('/api/admin/room-requests'),
				requestJson<{ users: RoomRight[] }>('/api/admin/room-rights'),
			])
		setDevices(deviceData.devices)
		setRooms(deviceData.rooms ?? [])
		setAccounts(accountData.accounts)
		setAppAccounts(appAccountData.accounts)
		setUsers(userData.users)
		setRoomRequests(requestData.requests)
		setRoomRights(rightsData.users)
		await loadLog(logPage)
	}

	useEffect(() => {
		let cancelled = false
		Promise.all([
			requestJson<{ devices: AdminDevice[]; rooms?: RoomRecord[] }>('/api/admin/devices'),
			requestJson<{ accounts: EcoflowAccountView[] }>('/api/admin/accounts'),
			requestJson<{ accounts: EcoflowAppAccountView[] }>('/api/admin/app-accounts'),
			requestJson<{ users: PendingUser[] }>('/api/admin/users'),
			requestJson<{ requests: RoomRequest[] }>('/api/admin/room-requests'),
			requestJson<{ users: RoomRight[] }>('/api/admin/room-rights'),
			requestJson<{ entries: AuditEntry[]; page: number; pages: number }>(
				'/api/admin/log?page=1',
			),
		])
			.then(
				([
					deviceData,
					accountData,
					appAccountData,
					userData,
					requestData,
					rightsData,
					logData,
				]) => {
				if (cancelled) return
				setDevices(deviceData.devices)
				setRooms(deviceData.rooms ?? [])
				setAccounts(accountData.accounts)
				setAppAccounts(appAccountData.accounts)
				setUsers(userData.users)
				setRoomRequests(requestData.requests)
				setRoomRights(rightsData.users)
				setEntries(logData.entries)
				setLogPage(logData.page)
				setLogPages(logData.pages)
			},
			)
			.catch(reason => {
				if (!cancelled) {
					setError(reason instanceof Error ? reason.message : 'Невідома помилка')
				}
			})
		return () => {
			cancelled = true
		}
	}, [])

	async function decide(id: string, status: 'active' | 'rejected') {
		setBusyUser(id)
		setError(null)
		try {
			await requestJson('/api/admin/users', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id, status }),
			})
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusyUser(null)
		}
	}

	async function addAccount(event: FormEvent) {
		event.preventDefault()
		setBusyAccount(true)
		setError(null)
		try {
			await requestJson('/api/admin/accounts', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ label, accessKey, secretKey }),
			})
			setLabel('')
			setAccessKey('')
			setSecretKey('')
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusyAccount(false)
		}
	}

	async function addAppAccount(event: FormEvent) {
		event.preventDefault()
		setBusyAppAccount(true)
		setError(null)
		try {
			await requestJson('/api/admin/app-accounts', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					label: appLabel,
					email: appEmail,
					password: appPassword,
				}),
			})
			setAppLabel('')
			setAppEmail('')
			setAppPassword('')
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusyAppAccount(false)
		}
	}

	async function removeAppAccount(id: string) {
		setBusyAppAccount(true)
		setError(null)
		try {
			await requestJson('/api/admin/app-accounts', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id }),
			})
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusyAppAccount(false)
		}
	}

	async function removeAccount(id: string) {
		setBusyAccount(true)
		setError(null)
		try {
			await requestJson('/api/admin/accounts', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id }),
			})
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusyAccount(false)
		}
	}

	async function createRoom(event: FormEvent) {
		event.preventDefault()
		setBusyRoom('new')
		setError(null)
		try {
			await requestJson('/api/admin/rooms', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name: roomName }),
			})
			setRoomName('')
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusyRoom(null)
		}
	}

	async function saveRoomName(id: string) {
		setBusyRoom(id)
		setError(null)
		try {
			await requestJson('/api/admin/rooms', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id, name: editingName }),
			})
			setEditingRoom(null)
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusyRoom(null)
		}
	}

	async function removeRoom(id: string) {
		setBusyRoom(id)
		setError(null)
		try {
			await requestJson('/api/admin/rooms', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id }),
			})
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusyRoom(null)
		}
	}

	async function assignRoom(sn: string, roomId: string) {
		setBusySn(sn)
		setError(null)
		try {
			await requestJson('/api/admin/rooms', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ sn, roomId: roomId || null }),
			})
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusySn(null)
		}
	}

	async function decideRoom(id: string, status: 'approved' | 'rejected') {
		setBusyRoom(id)
		setError(null)
		try {
			await requestJson('/api/admin/room-requests', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id, status }),
			})
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusyRoom(null)
		}
	}

	async function saveDeviceName(sn: string) {
		setBusySn(sn)
		setError(null)
		try {
			await requestJson('/api/admin/devices', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ sn, name: deviceName }),
			})
			setEditingDevice(null)
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusySn(null)
		}
	}

	async function setRoomRight(id: string, allowed: boolean) {
		setBusyRight(id)
		setError(null)
		try {
			await requestJson('/api/admin/room-rights', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id, allowed }),
			})
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusyRight(null)
		}
	}

	async function toggle(device: AdminDevice) {
		setBusySn(device.sn)
		setError(null)
		try {
			await requestJson('/api/admin/devices', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ sn: device.sn, hidden: !device.hidden }),
			})
			await load()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusySn(null)
		}
	}

	return (
		<PageFrame>
			<AccountBar viewer={viewer} />
			<header className='mb-8'>
				<h1 className='text-xl font-semibold tracking-tight text-foreground'>
					Адміністрування
				</h1>
				<p className='mt-2 max-w-xl text-sm leading-6 text-muted'>
					Нові користувачі входять лише після підтвердження. Приховані пристрої
					зникають зі списку для всіх.
				</p>
			</header>
			<div className='grid gap-6 md:grid-cols-[220px_minmax(0,1fr)]'>
				<nav aria-label='Інструменти' className='flex flex-col gap-1'>
					<ToolButton current={tool === 'users'} onClick={() => setTool('users')}>
						Запити користувачів{users?.length ? ` · ${users.length}` : ''}
					</ToolButton>
					<ToolButton
						current={tool === 'roomRequests'}
						onClick={() => setTool('roomRequests')}
					>
						Запити кімнат{roomRequests?.length ? ` · ${roomRequests.length}` : ''}
					</ToolButton>
					<ToolButton current={tool === 'rights'} onClick={() => setTool('rights')}>
						Права на кімнати
					</ToolButton>
					<ToolButton current={tool === 'accounts'} onClick={() => setTool('accounts')}>
						Акаунти EcoFlow
					</ToolButton>
					<ToolButton
						current={tool === 'appAccounts'}
						onClick={() => setTool('appAccounts')}
					>
						Вхід застосунку
					</ToolButton>
					<ToolButton current={tool === 'rooms'} onClick={() => setTool('rooms')}>
						Кімнати
					</ToolButton>
					<ToolButton current={tool === 'devices'} onClick={() => setTool('devices')}>
						Пристрої
					</ToolButton>
					<ToolButton current={tool === 'log'} onClick={() => setTool('log')}>
						Журнал
					</ToolButton>
				</nav>
				<div className='min-w-0 space-y-4'>
				{error ? <Notice tone='danger'>{error}</Notice> : null}
				{tool === 'users' ? (
				<Panel title='Запити користувачів'>
					{!users ? (
						<p className='text-sm text-muted'>Завантаження</p>
					) : users.length === 0 ? (
						<p className='text-sm text-muted'>Нових запитів немає.</p>
					) : (
						<ul className='divide-y divide-line'>
							{users.map(person => (
								<li
									key={person.id}
									className='flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0'
								>
									<div className='min-w-0'>
										<div className='truncate text-sm font-medium text-foreground'>
											{person.name}
										</div>
										<div className='mt-1 text-sm text-muted'>{person.email}</div>
									</div>
									<div className='flex gap-2'>
										<button
											type='button'
											disabled={busyUser === person.id}
											onClick={() => decide(person.id, 'active')}
											className={primaryButtonClass}
										>
											Підтвердити
										</button>
										<button
											type='button'
											disabled={busyUser === person.id}
											onClick={() => decide(person.id, 'rejected')}
											className={secondaryButtonClass}
										>
											Відхилити
										</button>
									</div>
								</li>
							))}
						</ul>
					)}
				</Panel>
				) : null}
				{tool === 'roomRequests' ? (
				<Panel title='Запити кімнат'>
					{!roomRequests ? (
						<p className='text-sm text-muted'>Завантаження</p>
					) : roomRequests.length === 0 ? (
						<p className='text-sm text-muted'>Нових запитів немає.</p>
					) : (
						<ul className='divide-y divide-line'>
							{roomRequests.map(request => (
								<li
									key={request.id}
									className='flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0'
								>
									<div className='min-w-0'>
										<div className='truncate text-sm font-medium text-foreground'>
											{request.name}
										</div>
										<div className='mt-1 text-sm text-muted'>{request.email}</div>
									</div>
									<div className='flex gap-2'>
										<button
											type='button'
											disabled={busyRoom === request.id}
											onClick={() => decideRoom(request.id, 'approved')}
											className={primaryButtonClass}
										>
											Підтвердити
										</button>
										<button
											type='button'
											disabled={busyRoom === request.id}
											onClick={() => decideRoom(request.id, 'rejected')}
											className={secondaryButtonClass}
										>
											Відхилити
										</button>
									</div>
								</li>
							))}
						</ul>
					)}
				</Panel>
				) : null}
				{tool === 'rights' ? (
				<Panel title='Права на кімнати'>
					<p className='mb-4 text-sm leading-6 text-muted'>
						Користувач із цим правом створює кімнату одразу. Без права він лише
						надсилає запит.
					</p>
					{!roomRights ? (
						<p className='text-sm text-muted'>Завантаження</p>
					) : roomRights.length === 0 ? (
						<p className='text-sm text-muted'>Активних користувачів немає.</p>
					) : (
						<ul className='divide-y divide-line'>
							{roomRights.map(person => (
								<li
									key={person.id}
									className='flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0'
								>
									<div className='min-w-0'>
										<div className='truncate text-sm font-medium text-foreground'>
											{person.name}
										</div>
										<div className='mt-1 text-sm text-muted'>{person.email}</div>
									</div>
									<button
										type='button'
										disabled={busyRight === person.id}
										onClick={() => setRoomRight(person.id, !person.allowed)}
										className={
											person.allowed ? secondaryButtonClass : primaryButtonClass
										}
									>
										{person.allowed ? 'Забрати право' : 'Надати право'}
									</button>
								</li>
							))}
						</ul>
					)}
				</Panel>
				) : null}
				{tool === 'accounts' ? (
				<Panel title='Акаунти EcoFlow'>
					<p className='text-sm leading-6 text-muted'>
						Ключі іншого акаунта беруться на developer-eu.ecoflow.com після входу
						саме в той акаунт. Його пристрої з’являться в спільному списку.
					</p>
					{!accounts ? (
						<p className='mt-4 text-sm text-muted'>Завантаження</p>
					) : (
						<ul className='mt-4 divide-y divide-line'>
							{accounts.map(account => (
								<li
									key={account.id}
									className='flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0'
								>
									<div className='min-w-0'>
										<div className='truncate text-sm font-medium text-foreground'>
											{account.label}
										</div>
										<div className='mt-1 text-sm text-muted'>{account.accessKey}</div>
									</div>
									{account.source === 'saved' ? (
										<button
											type='button'
											disabled={busyAccount}
											onClick={() => removeAccount(account.id)}
											className={secondaryButtonClass}
										>
											Прибрати
										</button>
									) : (
										<span className='text-sm text-muted'>Змінні середовища</span>
									)}
								</li>
							))}
						</ul>
					)}
					<form className='mt-5 space-y-4' onSubmit={addAccount}>
						<label className='block text-sm font-medium text-foreground'>
							Назва
							<input
								value={label}
								onChange={event => setLabel(event.target.value)}
								required
								maxLength={40}
								className={inputClass}
							/>
						</label>
						<label className='block text-sm font-medium text-foreground'>
							Access Key
							<input
								value={accessKey}
								onChange={event => setAccessKey(event.target.value)}
								required
								autoComplete='off'
								className={inputClass}
							/>
						</label>
						<label className='block text-sm font-medium text-foreground'>
							Secret Key
							<input
								value={secretKey}
								onChange={event => setSecretKey(event.target.value)}
								type='password'
								required
								autoComplete='new-password'
								className={inputClass}
							/>
						</label>
						<button type='submit' disabled={busyAccount} className={primaryButtonClass}>
							{busyAccount ? 'Перевіряю ключі' : 'Додати акаунт'}
						</button>
					</form>
				</Panel>
				) : null}
				{tool === 'appAccounts' ? (
				<Panel title='Вхід застосунку EcoFlow'>
					<p className='text-sm leading-6 text-muted'>
						Пошта і пароль від застосунку потрібні для генераторів. Ключі
						розробника їх не читають. Для Hammer і Кордон додайте окремі логіни.
					</p>
					{!appAccounts ? (
						<p className='mt-4 text-sm text-muted'>Завантаження</p>
					) : appAccounts.length === 0 ? (
						<p className='mt-4 text-sm text-muted'>Логінів застосунку ще немає.</p>
					) : (
						<ul className='mt-4 divide-y divide-line'>
							{appAccounts.map(account => (
								<li
									key={account.id}
									className='flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0'
								>
									<div className='min-w-0'>
										<div className='truncate text-sm font-medium text-foreground'>
											{account.label}
										</div>
										<div className='mt-1 text-sm text-muted'>{account.email}</div>
									</div>
									<button
										type='button'
										disabled={busyAppAccount}
										onClick={() => removeAppAccount(account.id)}
										className={secondaryButtonClass}
									>
										Прибрати
									</button>
								</li>
							))}
						</ul>
					)}
					<form className='mt-5 space-y-4' onSubmit={addAppAccount}>
						<label className='block text-sm font-medium text-foreground'>
							Назва
							<input
								value={appLabel}
								onChange={event => setAppLabel(event.target.value)}
								required
								maxLength={40}
								className={inputClass}
							/>
						</label>
						<label className='block text-sm font-medium text-foreground'>
							Пошта застосунку
							<input
								value={appEmail}
								onChange={event => setAppEmail(event.target.value)}
								type='email'
								required
								autoComplete='off'
								className={inputClass}
							/>
						</label>
						<label className='block text-sm font-medium text-foreground'>
							Пароль застосунку
							<input
								value={appPassword}
								onChange={event => setAppPassword(event.target.value)}
								type='password'
								required
								autoComplete='new-password'
								className={inputClass}
							/>
						</label>
						<button
							type='submit'
							disabled={busyAppAccount}
							className={primaryButtonClass}
						>
							{busyAppAccount ? 'Перевіряю вхід' : 'Додати вхід'}
						</button>
					</form>
				</Panel>
				) : null}
				{tool === 'rooms' ? (
				<Panel title='Кімнати'>
					<p className='text-sm leading-6 text-muted'>
						Створіть кімнату і призначте їй пристрої в розділі «Пристрої». На головній
						сторінці пристрої згрупуються за кімнатами.
					</p>
					<form className='mt-5 flex flex-wrap items-end gap-3' onSubmit={createRoom}>
						<label className='block min-w-56 flex-1 text-sm font-medium text-foreground'>
							Назва кімнати
							<input
								value={roomName}
								onChange={event => setRoomName(event.target.value)}
								required
								maxLength={40}
								className={inputClass}
							/>
						</label>
						<button
							type='submit'
							disabled={busyRoom === 'new'}
							className={primaryButtonClass}
						>
							{busyRoom === 'new' ? 'Створюю' : 'Створити'}
						</button>
					</form>
					{!rooms ? (
						<p className='mt-4 text-sm text-muted'>Завантаження</p>
					) : rooms.length === 0 ? (
						<p className='mt-4 text-sm text-muted'>Кімнат ще немає.</p>
					) : (
						<ul className='mt-4 divide-y divide-line'>
							{rooms.map(room => (
								<li
									key={room.id}
									className='flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0'
								>
									{editingRoom === room.id ? (
										<input
											value={editingName}
											onChange={event => setEditingName(event.target.value)}
											maxLength={40}
											className={`${inputClass} mt-0 max-w-xs`}
										/>
									) : (
										<div>
											<div className='text-sm font-medium text-foreground'>{room.name}</div>
											<div className='mt-1 text-sm text-muted'>
												{roomDeviceCount(devices, room.id)}
											</div>
										</div>
									)}
									<div className='flex gap-2'>
										{editingRoom === room.id ? (
											<button
												type='button'
												disabled={busyRoom === room.id}
												onClick={() => saveRoomName(room.id)}
												className={primaryButtonClass}
											>
												Зберегти
											</button>
										) : (
											<button
												type='button'
												onClick={() => {
													setEditingRoom(room.id)
													setEditingName(room.name)
												}}
												className={secondaryButtonClass}
											>
												Перейменувати
											</button>
										)}
										<button
											type='button'
											disabled={busyRoom === room.id}
											onClick={() => removeRoom(room.id)}
											className={secondaryButtonClass}
										>
											Видалити
										</button>
									</div>
								</li>
							))}
						</ul>
					)}
				</Panel>
				) : null}
				{tool === 'devices' ? (
				<Panel title='Пристрої'>
					<p className='mb-4 text-sm leading-6 text-muted'>
						EcoFlow не дає змінити назву через API. Тут можна задати назву, яку
						бачитиме дашборд. Порожнє поле повертає назву з EcoFlow.
					</p>
					{!devices ? (
						<p className='text-sm text-muted'>Завантаження</p>
					) : (
						<ul className='divide-y divide-line'>
							{devices.map(device => (
								<li
									key={device.sn}
									className='flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0'
								>
									<div className='flex min-w-0 items-center gap-3'>
									<DeviceImage
										productName={device.productName}
										name={device.deviceName || device.productName || 'Пристрій'}
										size='sm'
									/>
									<div className='min-w-0'>
										<div className='flex flex-wrap items-center gap-2'>
											{editingDevice === device.sn ? (
												<input
													value={deviceName}
													onChange={event => setDeviceName(event.target.value)}
													maxLength={40}
													className={`${inputClass} mt-0`}
												/>
											) : (
												<div className='truncate text-sm font-medium text-foreground'>
													{(device.deviceName || device.productName || 'Пристрій').trim()}
												</div>
											)}
											<Status tone={device.online === 1 ? 'success' : 'neutral'}>
												{device.online === 1 ? 'Онлайн' : 'Офлайн'}
											</Status>
										</div>
										<div className='mt-1 text-sm text-muted'>
											{[
												device.accountLabel,
												device.roomName,
												device.fromRoomName ? `раніше: ${device.fromRoomName}` : null,
												device.productName,
												device.sn,
											]
												.filter(Boolean)
												.join(' · ')}
										</div>
									</div>
									</div>
									<div className='flex flex-wrap items-center gap-2'>
									{editingDevice === device.sn ? (
										<button
											type='button'
											disabled={busySn === device.sn}
											onClick={() => saveDeviceName(device.sn)}
											className={primaryButtonClass}
										>
											Зберегти
										</button>
									) : (
										<button
											type='button'
											onClick={() => {
												setEditingDevice(device.sn)
												setDeviceName(device.deviceName || '')
											}}
											className={secondaryButtonClass}
										>
											Назва
										</button>
									)}
									<label className='text-sm text-muted'>
										<span className='sr-only'>Кімната</span>
										<select
											value={device.roomId ?? ''}
											disabled={busySn === device.sn || !rooms}
											onChange={event => assignRoom(device.sn, event.target.value)}
											className='h-11 rounded-lg border border-line bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
										>
											<option value=''>Без кімнати</option>
											{(rooms ?? []).map(room => (
												<option key={room.id} value={room.id}>
													{room.name}
												</option>
											))}
										</select>
									</label>
									<button
										type='button'
										disabled={busySn === device.sn}
										onClick={() => toggle(device)}
										className={
											device.hidden ? secondaryButtonClass : primaryButtonClass
										}
									>
										{busySn === device.sn
											? 'Зачекайте'
											: device.hidden
												? 'Показати'
												: 'Приховати'}
									</button>
									</div>
								</li>
							))}
						</ul>
					)}
				</Panel>
				) : null}
				{tool === 'log' ? (
				<Panel title='Журнал'>
					<p className='mb-4 text-sm leading-6 text-muted'>
						Записи старші за 7 днів видаляються автоматично раз на тиждень.
					</p>
					{!entries ? (
						<p className='text-sm text-muted'>Завантаження</p>
					) : entries.length === 0 ? (
						<p className='text-sm text-muted'>Подій ще немає.</p>
					) : (
						<div className='overflow-x-auto'>
							<table className='w-full text-left text-sm'>
								<thead className='text-xs text-muted'>
									<tr>
										<th className='py-2 pr-4 font-medium'>Час</th>
										<th className='py-2 pr-4 font-medium'>Користувач</th>
										<th className='py-2 pr-4 font-medium'>Дія</th>
										<th className='py-2 font-medium'>Результат</th>
									</tr>
								</thead>
								<tbody>
									{entries.map(entry => (
										<tr key={entry.id} className='border-t border-line'>
											<td className='py-3 pr-4 whitespace-nowrap text-muted'>
												{new Date(entry.at).toLocaleString('uk-UA', {
													dateStyle: 'short',
													timeStyle: 'short',
												})}
											</td>
											<td className='py-3 pr-4'>{entry.email}</td>
											<td className='py-3 pr-4'>
												<div>{actionLabel[entry.action] ?? entry.action}</div>
												{entry.sn || entry.detail ? (
													<div className='mt-1 text-xs text-muted'>
														{[entry.sn, entry.detail].filter(Boolean).join(' · ')}
													</div>
												) : null}
											</td>
											<td className='py-3'>
												{entry.action === 'low_charge'
													? 'Попередження'
													: entry.ok
														? 'Успіх'
														: 'Відхилено'}
											</td>
										</tr>
									))}
								</tbody>
							</table>
							<div className='mt-4 flex flex-wrap items-center justify-between gap-3'>
								<button
									type='button'
									disabled={logPage <= 1}
									onClick={() => {
										void loadLog(logPage - 1).catch(reason => {
											setError(reason instanceof Error ? reason.message : 'Невідома помилка')
										})
									}}
									className={secondaryButtonClass}
								>
									Назад
								</button>
								<p className='text-sm text-muted'>
									Сторінка {logPage} з {logPages}
								</p>
								<button
									type='button'
									disabled={logPage >= logPages}
									onClick={() => {
										void loadLog(logPage + 1).catch(reason => {
											setError(reason instanceof Error ? reason.message : 'Невідома помилка')
										})
									}}
									className={secondaryButtonClass}
								>
									Далі
								</button>
							</div>
						</div>
					)}
				</Panel>
				) : null}
				</div>
			</div>
		</PageFrame>
	)
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className='rounded-xl border border-line bg-surface px-6 py-6'>
			<h2 className='text-base font-semibold text-foreground'>{title}</h2>
			<div className='mt-5'>{children}</div>
		</section>
	)
}

function ToolButton({
	current,
	onClick,
	children,
}: {
	current: boolean
	onClick: () => void
	children: ReactNode
}) {
	return (
		<button
			type='button'
			aria-current={current ? 'page' : undefined}
			onClick={onClick}
			className={`rounded-lg px-3 py-3 text-left text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
				current ? 'bg-surface text-foreground' : 'text-muted'
			}`}
		>
			{children}
		</button>
	)
}

function roomDeviceCount(devices: AdminDevice[] | null, roomId: string) {
	if (!devices) return 'Завантаження'
	const count = devices.filter(device => device.roomId === roomId).length
	const mod10 = count % 10
	const mod100 = count % 100
	const word =
		mod10 === 1 && mod100 !== 11
			? 'пристрій'
			: mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
				? 'пристрої'
				: 'пристроїв'
	return `${count} ${word}`
}
