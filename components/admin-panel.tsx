'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { AccountBar } from '@/components/account-bar'
import {
	Notice,
	PageFrame,
	Status,
	primaryButtonClass,
	secondaryButtonClass,
} from '@/components/ui'
import type { SessionUser } from '@/lib/auth'
import type { EcoflowDevice } from '@/lib/ecoflow'
import { requestJson } from '@/lib/request-json'

interface AdminDevice extends EcoflowDevice {
	hidden: boolean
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
}

export function AdminPanel({ viewer }: { viewer: SessionUser }) {
	const [devices, setDevices] = useState<AdminDevice[] | null>(null)
	const [users, setUsers] = useState<PendingUser[] | null>(null)
	const [entries, setEntries] = useState<AuditEntry[] | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [busySn, setBusySn] = useState<string | null>(null)
	const [busyUser, setBusyUser] = useState<string | null>(null)

	async function load() {
		const [deviceData, userData, logData] = await Promise.all([
			requestJson<{ devices: AdminDevice[] }>('/api/admin/devices'),
			requestJson<{ users: PendingUser[] }>('/api/admin/users'),
			requestJson<{ entries: AuditEntry[] }>('/api/admin/log'),
		])
		setDevices(deviceData.devices)
		setUsers(userData.users)
		setEntries(logData.entries)
	}

	useEffect(() => {
		let cancelled = false
		Promise.all([
			requestJson<{ devices: AdminDevice[] }>('/api/admin/devices'),
			requestJson<{ users: PendingUser[] }>('/api/admin/users'),
			requestJson<{ entries: AuditEntry[] }>('/api/admin/log'),
		])
			.then(([deviceData, userData, logData]) => {
				if (cancelled) return
				setDevices(deviceData.devices)
				setUsers(userData.users)
				setEntries(logData.entries)
			})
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
			<div className='space-y-6'>
				{error ? <Notice tone='danger'>{error}</Notice> : null}
				<Window title='Очікують підтвердження'>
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
				</Window>
				<Window title='Пристрої'>
					{!devices ? (
						<p className='text-sm text-muted'>Завантаження</p>
					) : (
						<ul className='divide-y divide-line'>
							{devices.map(device => (
								<li
									key={device.sn}
									className='flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0'
								>
									<div className='min-w-0'>
										<div className='flex flex-wrap items-center gap-2'>
											<div className='truncate text-sm font-medium text-foreground'>
												{(device.deviceName || device.productName || 'Пристрій').trim()}
											</div>
											<Status tone={device.online === 1 ? 'success' : 'neutral'}>
												{device.online === 1 ? 'Онлайн' : 'Офлайн'}
											</Status>
										</div>
										<div className='mt-1 text-sm text-muted'>
											{device.productName} · {device.sn}
										</div>
									</div>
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
								</li>
							))}
						</ul>
					)}
				</Window>
				<Window title='Журнал'>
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
												{entry.ok ? 'Успіх' : 'Відхилено'}
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
				</Window>
			</div>
		</PageFrame>
	)
}

function Window({ title, children }: { title: string; children: ReactNode }) {
	const [open, setOpen] = useState(true)
	return (
		<section className='rounded-xl border border-line bg-surface px-6 py-6'>
			<button
				type='button'
				aria-expanded={open}
				onClick={() => setOpen(value => !value)}
				className='flex w-full items-center justify-between gap-4 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
			>
				<h2 className='text-base font-semibold text-foreground'>{title}</h2>
				<span className='text-sm font-semibold text-accent'>
					{open ? 'Згорнути' : 'Розгорнути'}
				</span>
			</button>
			{open ? <div className='mt-5'>{children}</div> : null}
		</section>
	)
}
