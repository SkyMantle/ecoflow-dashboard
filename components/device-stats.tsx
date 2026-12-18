'use client'

import { useEffect, useState } from 'react'
import { CollapsibleSection } from '@/components/collapsible-section'
import { Metric } from '@/components/ui'
import { formatMinutes, formatNumber } from '@/lib/quota'
import { requestJson } from '@/lib/request-json'
import type { ChargeSession, DeviceStats } from '@/lib/stats'

const kindLabel = {
	station: 'Станція',
	generator: 'Генератор',
	socket: 'Розетка',
} as const

export function DeviceStatsPanel({ sn }: { sn: string }) {
	const [stats, setStats] = useState<DeviceStats | null>(null)

	useEffect(() => {
		let cancelled = false
		const load = () => {
			requestJson<DeviceStats>(`/api/devices/${encodeURIComponent(sn)}/stats`)
				.then(data => {
					if (!cancelled) setStats(data)
				})
				.catch(() => {
					if (!cancelled) setStats(null)
				})
		}
		load()
		const id = window.setInterval(load, 60_000)
		return () => {
			cancelled = true
			window.clearInterval(id)
		}
	}, [sn])

	if (!stats) return null
	const battery = stats.kind !== 'socket'

	return (
		<CollapsibleSection
			title={`Статистика · ${kindLabel[stats.kind]}`}
			summary={`Спожито ${formatEnergy(stats.consumedWh)} ${energyUnit(stats.consumedWh)}`}
		>
			<div className='grid grid-cols-2 gap-6'>
				<Metric
					label='Спожито'
					value={formatEnergy(stats.consumedWh)}
					unit={energyUnit(stats.consumedWh)}
				/>
				<Metric
					label={battery ? 'Час роботи' : 'Час під навантаженням'}
					value={formatMinutes(Math.round(stats.activeMinutes))}
				/>
				{battery ? (
					<Metric
						label='Заряджено'
						value={formatEnergy(stats.chargedWh)}
						unit={energyUnit(stats.chargedWh)}
					/>
				) : null}
				{battery ? (
					<Metric
						label='Середня ємність'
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
						: 'Заміри тільки почалися. Споживання з’явиться після кількох хвилин роботи сторінки.'
					: `Зібрано ${formatNumber(stats.sampleCount)} замірів.`}
				{battery && stats.capacitySamples > 0
					? ` Ємність порахована з ${formatNumber(stats.capacitySamples)} змін заряду.`
					: ''}
				{battery && stats.sampleCount >= 2 && stats.capacitySamples === 0
					? ' Середня ємність з’явиться, коли заряд зміниться хоча б на 1%.'
					: ''}
			</p>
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
