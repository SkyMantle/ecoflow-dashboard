'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { AccountBar } from '@/components/account-bar'
import { usageSummary } from '@/components/collapsible-section'
import { OutletSwitch } from '@/components/outlet-switch'
import { Metric, Notice, PageFrame, Status } from '@/components/ui'
import type { SessionUser } from '@/lib/auth'
import type { EcoflowDevice } from '@/lib/ecoflow'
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
	const [devices, setDevices] = useState<EcoflowDevice[] | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [quotas, setQuotas] = useState<Record<string, QuotaState>>({})

	useEffect(() => {
		let cancelled = false
		requestJson<{ devices: EcoflowDevice[] }>('/api/devices')
			.then(data => {
				if (!cancelled) setDevices(data.devices)
			})
			.catch(reason => {
				if (!cancelled) setError(errorMessage(reason))
			})
		return () => {
			cancelled = true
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

	return (
		<PageFrame>
			<AccountBar viewer={viewer} />
			<header className='mb-8'>
				<h1 className='text-xl font-semibold tracking-tight text-foreground'>
					Станції
				</h1>
				<p className='mt-2 max-w-xl text-sm leading-6 text-muted'>
					Заряд і потужність онлайн-пристроїв оновлюються кожні 30 секунд.
				</p>
			</header>

			<div className='space-y-6'>
				{error ? <Notice tone='danger'>{error}</Notice> : null}
				{!devices && !error ? (
					<p className='text-sm text-muted'>Завантаження списку</p>
				) : null}
				{devices?.length === 0 ? (
					<p className='text-sm leading-6 text-muted'>
						У цьому акаунті немає пристроїв.
					</p>
				) : null}

				{devices && devices.length > 0 ? (
					<ul className='grid gap-4 md:grid-cols-2'>
						{devices.map(device => (
							<li key={device.sn}>
								<DeviceCard
									device={device}
									quota={quotas[device.sn]}
									onOutletChanged={() => refreshSerial(device.sn)}
								/>
							</li>
						))}
					</ul>
				) : null}
			</div>
		</PageFrame>
	)
}

function DeviceCard({
	device,
	quota,
	onOutletChanged,
}: {
	device: EcoflowDevice
	quota?: QuotaState
	onOutletChanged: () => void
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
					{!open && snapshot ? (
						<p className='mt-2 text-sm font-medium text-foreground'>
							{usageSummary(snapshot)}
						</p>
					) : null}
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
		<article className='flex h-full flex-col rounded-xl border border-line bg-surface p-6'>
			{body}
			{online && outlet && (open || keepSwitch) ? (
				<div className='mt-6 border-t border-line pt-4'>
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
