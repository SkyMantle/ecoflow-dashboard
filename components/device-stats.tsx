'use client'

import { useEffect, useState } from 'react'
import { CollapsibleSection } from '@/components/collapsible-section'
import { DeviceHistoryPanel, MotorPeriods } from '@/components/device-history'
import { Metric, Notice } from '@/components/ui'
import { formatMinutes, formatNumber } from '@/lib/quota'
import { requestJson } from '@/lib/request-json'
import type { ChargeSession, DeviceStats } from '@/lib/stats'

const kindLabel = {
	station: 'Станція',
	generator: 'Генератор',
	socket: 'Розетка',
} as const

export function DeviceStatsPanel({ sn, admin }: { sn: string; admin: boolean }) {
	const [stats, setStats] = useState<DeviceStats | null>(null)
	const [error, setError] = useState(false)
	const [revision, setRevision] = useState(0)
	const endpoint = `/api/devices/${encodeURIComponent(sn)}/stats`

	useEffect(() => {
		let cancelled = false
		const load = () => {
			requestJson<DeviceStats>(endpoint)
				.then(data => {
					if (cancelled) return
					setStats(data)
					setError(false)
				})
				.catch(() => {
					if (!cancelled) setError(true)
				})
		}
		load()
		const id = window.setInterval(load, 60_000)
		return () => {
			cancelled = true
			window.clearInterval(id)
		}
	}, [endpoint, revision])

	async function save(body: Record<string, unknown>) {
		await requestJson(endpoint, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
		})
		setRevision(value => value + 1)
	}

	if (error) return <Notice tone='warning'>Не вдалося оновити статистику. Повторна спроба за хвилину.</Notice>
	if (!stats) return <p className='text-sm text-muted'>Завантаження статистики…</p>

	return (
		<>
			<DeviceHistoryPanel sn={sn} stats={stats} save={admin ? save : undefined} />
			<PowerStatsPanel stats={stats} />
		</>
	)
}

function PowerStatsPanel({ stats }: { stats: DeviceStats }) {
	const battery = stats.kind === 'station'
	const generator = stats.kind === 'generator'
	const energyLabel = generator ? 'Вироблено' : 'Спожито'
	return (
		<CollapsibleSection
			title={`Статистика · ${kindLabel[stats.kind]}`}
			summary={`${energyLabel} ${formatEnergy(stats.consumedWh)} ${energyUnit(stats.consumedWh)}`}
		>
			{generator ? (
				<p className='mb-4 text-sm text-muted'>За зафіксованими замірами за останні 30 днів</p>
			) : null}
			<div className='grid grid-cols-2 gap-6'>
				<Metric
					label={energyLabel}
					value={stats.sampleCount < 2 ? '—' : formatEnergy(stats.consumedWh)}
					unit={stats.sampleCount < 2 ? undefined : energyUnit(stats.consumedWh)}
				/>
				<div>
					<p className='text-xs font-medium text-muted'>{battery ? 'Час роботи' : 'Час під навантаженням'}</p>
					<p className='mt-2 text-xl font-semibold leading-tight text-foreground tabular-nums'>
						{stats.sampleCount < 2 ? '—' : formatMinutes(Math.round(stats.activeMinutes))}
					</p>
				</div>
				{battery ? (
					<Metric
						label='Заряджено'
						value={formatEnergy(stats.chargedWh)}
						unit={energyUnit(stats.chargedWh)}
					/>
				) : null}
				{battery ? (
					<Metric
						label='Оцінка за потужністю'
						value={
							stats.averageCapacityWh === null
								? '—'
								: formatEnergy(stats.averageCapacityWh)
						}
						unit={
							stats.averageCapacityWh === null
								? undefined
								: energyUnit(stats.averageCapacityWh)
						}
					/>
				) : null}
			</div>
			<p className='mt-5 text-sm leading-6 text-muted'>
				{stats.sampleCount < 2
					? battery
						? 'Заміри тільки почалися. Споживання, заряджання й ємність з’являться після кількох хвилин роботи сторінки.'
						: 'Заміри тільки почалися. Статистика з’явиться після кількох хвилин роботи сторінки.'
					: `Зібрано ${formatNumber(stats.sampleCount)} замірів.`}
				{battery && stats.capacitySamples > 0
					? ` Оцінка ємності за потужністю і змінами заряду (${formatNumber(stats.capacitySamples)}) не використовується для SOH.`
					: ''}
				{battery && stats.sampleCount >= 2 && stats.capacitySamples === 0
					? ' Середня ємність з’явиться, коли заряд зміниться хоча б на 1%.'
					: ''}
			</p>
			{generator ? <MotorPeriods history={stats.history} /> : null}
			{battery ? <ChargeList sessions={stats.chargeSessions} /> : null}
		</CollapsibleSection>
	)
}

function ChargeList({ sessions }: { sessions: ChargeSession[] }) {
	if (sessions.length === 0) {
		return (
			<p className='mt-5 text-sm leading-6 text-muted'>Сесій заряджання ще немає.</p>
		)
	}
	const totalMinutes = sessions.reduce((sum, session) => sum + session.minutes, 0)
	return (
		<div className='mt-6'>
			<h3 className='text-sm font-semibold text-foreground'>
				Заряджання, {formatMinutes(Math.round(totalMinutes))}
			</h3>
			<ul className='mt-3 divide-y divide-line'>
				{sessions.map(session => (
					<li
						key={session.startedAt}
						className='flex items-baseline justify-between gap-4 py-3 text-sm'
					>
						<span className='text-foreground'>
							{new Date(session.startedAt).toLocaleString('uk-UA', {
								day: '2-digit',
								month: '2-digit',
								hour: '2-digit',
								minute: '2-digit',
							})}
						</span>
						<span className='text-muted'>
							{formatMinutes(Math.round(session.minutes))} ·{' '}
							{formatEnergy(session.energyWh)} {energyUnit(session.energyWh)}
						</span>
					</li>
				))}
			</ul>
		</div>
	)
}

function formatEnergy(wh: number) {
	if (wh >= 1000) return formatNumber(Math.round((wh / 1000) * 10) / 10)
	return formatNumber(Math.round(wh))
}

function energyUnit(wh: number) {
	return wh >= 1000 ? 'кВт·год' : 'Вт·год'
}
