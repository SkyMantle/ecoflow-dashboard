'use client'

import { useState, type FormEvent } from 'react'
import { CollapsibleSection } from '@/components/collapsible-section'
import { Metric, Notice, primaryButtonClass, secondaryButtonClass, textLinkClass } from '@/components/ui'
import { dayOf, ratedCapacityWh, serviceProgress } from '@/lib/device-history'
import { formatMinutes, formatNumber } from '@/lib/quota'
import type { DeviceStats } from '@/lib/stats'

type SaveEntry = (body: Record<string, unknown>) => Promise<void>

function dateLabel(day: string) {
	return day.split('-').reverse().join('.')
}

function Periods({ history, motor = false }: { history: DeviceStats['history']; motor?: boolean }) {
	function valueLabel(value: number | null) {
		if (value === null) return '—'
		if (motor) return formatMinutes(value)
		if (value < 0) return `SOH зріс на ${formatNumber(-value)} в. п.`
		return `${formatNumber(value)} в. п.`
	}
	return (
		<div className='mt-5'>
			<h3 className='text-sm font-medium text-foreground'>
				{motor ? 'Напрацювання двигуна' : 'Зниження SOH за період'}
			</h3>
			<dl className='mt-2 divide-y divide-line text-sm'>
				{['Тиждень', 'Місяць', 'Пів року'].map((label, index) => (
					<div key={label} className='flex items-baseline justify-between gap-3 py-2'>
						<dt className='shrink-0 text-muted'>{label}</dt>
						<dd className='text-right font-semibold text-foreground tabular-nums'>
							{valueLabel(history?.periods[index] ?? null)}
						</dd>
					</div>
				))}
			</dl>
			{!history || history.periods.includes(null) ? (
				<p className='mt-2 text-sm leading-6 text-muted'>
					Прочерк означає, що для порівняння бракує даних. Автоматичні заміри зберігаються під час оновлення дошки.
				</p>
			) : null}
		</div>
	)
}

export function DeviceHistoryPanel({ sn, stats, save }: { sn: string; stats: DeviceStats; save?: SaveEntry }) {
	const { history, services, kind } = stats
	const latest = history?.latest
	if (kind === 'socket') return null
	if (kind === 'station') {
		const soh = latest ? Math.round(latest.value * 100) / 100 : null
		const ratedWh = ratedCapacityWh(sn, latest?.source)
		const factory = latest?.source.startsWith('factory-')
		const fullWh = latest && factory && ratedWh ? Math.round(latest.value * ratedWh / 100) : null
		return (
			<CollapsibleSection title='Деградація акумулятора' summary={soh !== null ? `SOH ${formatNumber(soh)}%` : 'Немає замірів'}>
				{latest && soh !== null ? (
					<>
						<div className='grid grid-cols-2 gap-4 sm:grid-cols-3'>
							<Metric label='Стан (SOH)' value={formatNumber(soh)} unit='%' />
							<Metric label='Загальний знос' value={formatNumber(100 - soh)} unit='%' />
							{latest.cycles !== null ? <Metric label='Цикли' value={formatNumber(latest.cycles)} /> : null}
						</div>
						<p className='mt-4 text-sm leading-6 text-muted'>
							{factory ? 'За повною ємністю відносно номіналу EcoFlow' :
								latest.source === 'manual' ? 'Внесено вручну' :
								latest.source === 'capacity' ? 'За проєктною ємністю контролера' : 'SOH від контролера батареї'}
							{' · '}{dateLabel(latest.day)}
						</p>
					</>
				) : (
					<p className='text-sm leading-6 text-muted'>
						Станція не передала повну ємність або SOH. За відсотком заряду знос визначити не можна.
					</p>
				)}
				{ratedWh !== null ? (
					<dl className='mt-4 space-y-2 border-y border-line py-4 text-sm'>
						<div className='flex flex-wrap justify-between gap-2'>
							<dt className='text-muted'>Заводська ємність</dt>
							<dd className='font-semibold text-foreground tabular-nums'>{formatNumber(ratedWh)} Вт·год</dd>
						</div>
						{fullWh !== null ? (
							<div className='flex flex-wrap justify-between gap-2'>
								<dt className='text-muted'>Повна ємність зараз</dt>
								<dd className='font-semibold text-foreground tabular-nums'>≈ {formatNumber(fullWh)} Вт·год</dd>
							</div>
						) : null}
					</dl>
				) : null}
				<Periods history={history} />
				{save && (!latest || latest.source === 'manual') ? <EntryForm save={save} /> : null}
			</CollapsibleSection>
		)
	}

	const minutes = latest?.value ?? null
	const progress = serviceProgress(minutes, services[0])
	const left = progress?.remaining ?? null
	const due = left !== null && left <= 0
	return (
		<CollapsibleSection
			title='Технічне обслуговування'
			summary={due ? 'Час провести ТО' : minutes === null ? 'Немає показників' : formatMinutes(minutes)}
		>
			{due ? (
				<div className='mb-4'>
					<Notice tone='warning'>
						Час провести ТО.{left < 0 ? ` Інтервал перевищено на ${formatMinutes(-left)}.` : ''}
					</Notice>
				</div>
			) : null}
			<dl className='space-y-3 text-sm'>
				{[
					['Мотогодини загалом', minutes === null ? '—' : formatMinutes(minutes)],
					['Після останнього ТО', progress ? formatMinutes(progress.elapsed) : '—'],
					['До наступного ТО', left === null ? '—' : formatMinutes(Math.max(0, left))],
				].map(([label, value]) => (
					<div key={label} className='flex items-baseline justify-between gap-3'>
						<dt className='text-muted'>{label}</dt>
						<dd className='shrink-0 font-semibold text-foreground tabular-nums'>{value}</dd>
					</div>
				))}
			</dl>
			<p className='mt-4 text-sm leading-6 text-muted'>
				{latest ? `Показник лічильника на ${dateLabel(latest.day)}.` : 'Генератор ще не передав мотогодини.'}
				{minutes !== null && services.length > 0 && !progress ? ' Показник нижчий, ніж на момент ТО. Перевірте лічильник.' : ''}
			</p>
			{save && latest ? <EntryForm save={save} motor /> : null}
			<h3 className='mt-5 border-t border-line pt-4 text-sm font-semibold text-foreground'>Історія ТО</h3>
			{services.length === 0 ? (
				<p className='mt-2 text-sm text-muted'>Виконаних робіт ще не записано.</p>
			) : (
				<ul className='max-h-64 divide-y divide-line overflow-y-auto'>
					{services.map(entry => (
						<li key={entry.at} className='py-3 text-sm'>
							<p className='text-muted'>
								{dateLabel(dayOf(entry.at))} · {formatMinutes(entry.motorMinutes)}
								{entry.intervalHours !== null ? ` · Інтервал ${entry.intervalHours} год` : ''}
							</p>
							<p className='mt-1 wrap-anywhere text-foreground'>{entry.note}</p>
						</li>
					))}
				</ul>
			)}
		</CollapsibleSection>
	)
}

export function MotorPeriods({ history }: { history: DeviceStats['history'] }) {
	return <Periods history={history} motor />
}

const field = 'mt-2 block h-11 min-w-0 w-full rounded-lg border border-line bg-surface px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

function EntryForm({ save, motor = false }: { save: SaveEntry; motor?: boolean }) {
	const [openedAt, setOpenedAt] = useState<number | null>(null)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState('')
	const [saved, setSaved] = useState(false)

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault()
		const data = new FormData(event.currentTarget)
		setBusy(true)
		setError('')
		try {
			await save(motor ? {
				action: 'service',
				note: data.get('note'),
				intervalHours: data.get('interval') ? Number(data.get('interval')) : null,
			} : { action: 'soh', day: data.get('day'), value: Number(data.get('value')) })
			setOpenedAt(null)
			setSaved(true)
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Не вдалося зберегти запис')
		} finally {
			setBusy(false)
		}
	}

	if (openedAt === null) return (
		<div className='mt-3'>
			{saved ? <p role='status' className='text-sm text-success'>Запис збережено.</p> : null}
			<button
				type='button'
				className={textLinkClass}
				onClick={() => { setError(''); setSaved(false); setOpenedAt(Date.now()) }}
			>
				{motor ? 'Записати виконане ТО' : 'Внести виміряний SOH'}
			</button>
		</div>
	)
	return (
		<form onSubmit={submit} className='mt-5 space-y-4 border-t border-line pt-4 text-sm text-foreground'>
			{motor ? (
				<>
					<label className='block'>
						Виконані роботи
						<input name='note' required maxLength={250} className={field} placeholder='Наприклад, заміна оливи' />
					</label>
					<label className='block'>
						До наступного ТО, мотогодин (необов’язково)
						<input name='interval' type='number' min={1} max={10000} className={field} />
					</label>
					<p className='leading-6 text-muted'>
						Запис отримає поточну дату й показник лічильника. Інтервал вкажіть за інструкцією до вашої моделі.
					</p>
				</>
			) : (
				<>
					<label className='block'>
						Дата вимірювання
						<input type='date' name='day' required defaultValue={dayOf(openedAt)}
							max={dayOf(openedAt)} min={dayOf(openedAt - 190 * 86400000)} className={field} />
					</label>
					<label className='block'>
						Стан акумулятора (SOH), %
						<input name='value' type='number' required step='0.01' min='0.01' max={100} className={field} />
					</label>
					<p className='leading-6 text-muted'>Вкажіть SOH з діагностики, а не заряд. Повторний запис за той самий день замінить попередній ручний замір.</p>
				</>
			)}
			{error ? <Notice tone='danger'>{error}</Notice> : null}
			<div className='flex flex-wrap gap-2'>
				<button type='submit' disabled={busy} className={primaryButtonClass}>
					{busy ? 'Зберігаю…' : 'Зберегти'}
				</button>
				<button type='button' disabled={busy} onClick={() => setOpenedAt(null)} className={secondaryButtonClass}>Скасувати</button>
			</div>
		</form>
	)
}
