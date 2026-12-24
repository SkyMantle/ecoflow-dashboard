'use client'

import Link from 'next/link'
import { useEffect, useId, useRef, useState } from 'react'
import { AccountBar } from '@/components/account-bar'
import {
	CollapsibleSection,
	usageSummary,
} from '@/components/collapsible-section'
import { DeviceImage } from '@/components/device-image'
import { DeviceStatsPanel } from '@/components/device-stats'
import {
	Metric,
	Notice,
	PageFrame,
	primaryButtonClass,
	secondaryButtonClass,
	textLinkClass,
} from '@/components/ui'
import type { SessionUser } from '@/lib/auth'
import type { PlacedDevice } from '@/lib/rooms'
import {
	formatMinutes,
	formatNumber,
	isLowStationCharge,
	readSnapshot,
	type PowerSnapshot,
	type Quota,
} from '@/lib/quota'
import { requestJson } from '@/lib/request-json'

const POLL_MS = 10_000

export function DevicePanel({
	sn,
	viewer,
}: {
	sn: string
	viewer: SessionUser
}) {
	const [quota, setQuota] = useState<Quota | null>(null)
	const [device, setDevice] = useState<PlacedDevice | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [loading, setLoading] = useState(true)
	const [busyAction, setBusyAction] = useState<string | null>(null)
	const [notice, setNotice] = useState<{
		tone: 'danger' | 'success'
		text: string
	} | null>(null)
	const alive = useRef(true)
	const noticeGeneration = useRef(0)
	const refreshRef = useRef<() => Promise<void>>(async () => {})

	useEffect(() => {
		alive.current = true
		return () => {
			alive.current = false
		}
	}, [])

	useEffect(() => {
		let cancelled = false
		requestJson<{ devices: PlacedDevice[] }>('/api/devices')
			.then(data => {
				if (!cancelled) {
					setDevice(data.devices.find(item => item.sn === sn) ?? null)
				}
			})
			.catch(() => {
				if (!cancelled) setDevice(null)
			})
		return () => {
			cancelled = true
		}
	}, [sn])

	useEffect(() => {
		let cancelled = false

		const refresh = async () => {
			try {
				const data = await requestJson<{ quota: Quota }>(
					`/api/devices/${encodeURIComponent(sn)}`,
				)
				if (cancelled) return
				setQuota(data.quota)
				setError(null)
			} catch (reason) {
				if (cancelled) return
				setError(reason instanceof Error ? reason.message : 'Невідома помилка')
			} finally {
				if (!cancelled) setLoading(false)
			}
		}

		refreshRef.current = refresh
		void refresh()
		const id = window.setInterval(() => void refresh(), POLL_MS)
		return () => {
			cancelled = true
			window.clearInterval(id)
		}
	}, [sn])

	function showNotice(tone: 'danger' | 'success', text: string) {
		const generation = ++noticeGeneration.current
		setNotice({ tone, text })
		window.setTimeout(() => {
			if (alive.current && noticeGeneration.current === generation) {
				setNotice(null)
			}
		}, 4000)
	}

	async function sendControl(action: string, value: number, label: string) {
		setBusyAction(action)
		try {
			await requestJson(`/api/devices/${encodeURIComponent(sn)}/control`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action, value }),
			})
			showNotice('success', label)
			window.setTimeout(() => {
				if (alive.current) void refreshRef.current()
			}, 2000)
		} catch (reason) {
			showNotice(
				'danger',
				reason instanceof Error ? reason.message : 'Невідома помилка',
			)
		} finally {
			setBusyAction(null)
		}
	}

	const snapshot = quota ? readSnapshot(quota) : null

	return (
		<PageFrame width='narrow'>
			<Link
				href='/'
				aria-label='До списку'
				className='fixed left-0 top-1/2 z-20 flex h-28 w-8 -translate-y-1/2 items-center justify-center rounded-r-lg border border-l-0 border-line bg-surface text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
			>
				<svg
					viewBox='0 0 16 16'
					aria-hidden='true'
					className='size-4'
					fill='none'
					stroke='currentColor'
					strokeWidth='1.75'
					strokeLinecap='round'
					strokeLinejoin='round'
				>
					<path d='M10 3 5 8l5 5' />
				</svg>
			</Link>
			<AccountBar viewer={viewer} />
			<Link href='/' className={textLinkClass}>
				До списку
			</Link>
			<header className='mt-4 mb-8 flex items-center gap-4'>
				<DeviceImage
					productName={device?.productName}
					name={device?.deviceName || device?.productName || sn}
				/>
				<div className='min-w-0'>
					<h1 className='truncate text-xl font-semibold tracking-tight text-foreground'>
						{device?.deviceName || device?.productName || 'Керування'}
					</h1>
					<p className='mt-2 font-mono text-xs text-muted'>{sn}</p>
				</div>
			</header>

			<div className='space-y-6'>
				{notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
				{error ? <Notice tone='danger'>{error}</Notice> : null}
				{snapshot && isLowStationCharge(snapshot) && snapshot.soc !== null ? (
					<Notice tone='warning'>
						Низький заряд:{' '}
						{(device?.deviceName || device?.productName || sn).trim()} —{' '}
						{formatNumber(snapshot.soc)}%. Потрібно зарядити.
					</Notice>
				) : null}
				{loading ? (
					<p className='text-sm text-muted'>Завантаження стану</p>
				) : null}

				{snapshot ? (
					<>
						{snapshot.family === 'plug' ? (
							<PlugControls
								snapshot={snapshot}
								busyAction={busyAction}
								sendControl={sendControl}
							/>
						) : snapshot.family === 'generator' ? (
							<GeneratorControls
								snapshot={snapshot}
								busyAction={busyAction}
								sendControl={sendControl}
							/>
						) : (
						<CollapsibleSection title='Стан' summary={usageSummary(snapshot)}>
							<div className='grid grid-cols-2 gap-6 md:grid-cols-3'>
								<Metric
									label='Заряд'
									value={metricValue(snapshot.soc)}
									unit={snapshot.soc !== null ? '%' : undefined}
								/>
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
								{snapshot.pvWatts !== null ? (
									<Metric
										label='Сонце'
										value={metricValue(snapshot.pvWatts)}
										unit='Вт'
									/>
								) : null}
								<Metric
									label='Вхід AC'
									value={metricValue(snapshot.acInputWatts)}
									unit={snapshot.acInputWatts !== null ? 'Вт' : undefined}
								/>
								<Metric
									label='Вихід AC'
									value={metricValue(snapshot.acOutputWatts)}
									unit={snapshot.acOutputWatts !== null ? 'Вт' : undefined}
								/>
								<Metric
									label='Напруга входу'
									value={metricValue(snapshot.acInVolts)}
									unit={snapshot.acInVolts !== null ? 'В' : undefined}
								/>
								<Metric
									label='Напруга виходу'
									value={metricValue(snapshot.acOutVolts)}
									unit={snapshot.acOutVolts !== null ? 'В' : undefined}
								/>
								{snapshot.temperature !== null ? (
									<Metric
										label='Температура'
										value={metricValue(snapshot.temperature)}
										unit='°C'
									/>
								) : null}
								{snapshot.usbWatts !== null ? (
									<Metric
										label='USB'
										value={metricValue(snapshot.usbWatts)}
										unit='Вт'
									/>
								) : null}
								<Metric
									label='Залишок'
									value={
										snapshot.remainMinutes === null
											? '—'
											: formatMinutes(snapshot.remainMinutes)
									}
								/>
								{!snapshot.controllable && snapshot.maxChargeSoc !== null ? (
									<Metric
										label='Максимальний заряд'
										value={formatNumber(snapshot.maxChargeSoc)}
										unit='%'
									/>
								) : null}
								{!snapshot.controllable && snapshot.minDischargeSoc !== null ? (
									<Metric
										label='Мінімальний розряд'
										value={formatNumber(snapshot.minDischargeSoc)}
										unit='%'
									/>
								) : null}
							</div>
						</CollapsibleSection>
						)}

						{snapshot.family === 'legacy' ? (
							<LegacyControls
								snapshot={snapshot}
								busyAction={busyAction}
								sendControl={sendControl}
							/>
						) : null}
						{snapshot.family === 'delta3' ? (
							<Delta3Controls
								snapshot={snapshot}
								busyAction={busyAction}
								sendControl={sendControl}
							/>
						) : null}
						{snapshot.family === 'unknown' ? (
							<p className='text-sm leading-6 text-muted'>
								Для цієї моделі Open API віддає стан без команд керування.
							</p>
						) : null}

					</>
				) : null}
				{!loading ? <DeviceStatsPanel key={sn} sn={sn} admin={viewer.role === 'admin'} /> : null}
			</div>
		</PageFrame>
	)
}

type SendControl = (action: string, value: number, label: string) => void

function GeneratorControls({
	snapshot,
	busyAction,
	sendControl,
}: {
	snapshot: PowerSnapshot
	busyAction: string | null
	sendControl: SendControl
}) {
	return (
		<>
			<CollapsibleSection title='Стан' summary={usageSummary(snapshot)}>
				<div className='grid grid-cols-2 gap-6 md:grid-cols-3'>
					<Metric
						label='Паливо'
						value={metricValue(snapshot.soc)}
						unit={snapshot.soc !== null ? '%' : undefined}
					/>
					<Metric
						label='Потужність'
						value={metricValue(snapshot.wattsOut)}
						unit={snapshot.wattsOut !== null ? 'Вт' : undefined}
					/>
					<Metric
						label='Вихід AC'
						value={metricValue(snapshot.acOutputWatts)}
						unit={snapshot.acOutputWatts !== null ? 'Вт' : undefined}
					/>
					<Metric
						label='Напруга'
						value={metricValue(snapshot.volts)}
						unit={snapshot.volts !== null ? 'В' : undefined}
					/>
					{snapshot.temperature !== null ? (
						<Metric
							label='Температура'
							value={metricValue(snapshot.temperature)}
							unit='°C'
						/>
					) : null}
					<Metric
						label='Залишок'
						value={
							snapshot.remainMinutes === null
								? '—'
								: formatMinutes(snapshot.remainMinutes)
						}
					/>
				</div>
			</CollapsibleSection>
			<CollapsibleSection
				title='Керування'
				summary={usageSummary(snapshot)}
				pinned={
					<OutputRow
						label='Мотор'
						description='Запуск і зупинка генератора'
						enabled={snapshot.motorOn === true}
						busy={busyAction === 'motor'}
						onToggle={next =>
							sendControl(
								'motor',
								next ? 1 : 0,
								next ? 'Мотор запущено' : 'Мотор зупинено',
							)
						}
					/>
				}
			>
				<div className='space-y-6'>
					<OutputRow
						label='Мотор'
						description='Запуск і зупинка генератора'
						enabled={snapshot.motorOn === true}
						busy={busyAction === 'motor'}
						onToggle={next =>
							sendControl(
								'motor',
								next ? 1 : 0,
								next ? 'Мотор запущено' : 'Мотор зупинено',
							)
						}
					/>
					<OutputRow
						label='Розетки 220 В'
						description='AC-вихід генератора'
						enabled={snapshot.acOn === true}
						busy={busyAction === 'ac'}
						onToggle={next =>
							sendControl(
								'ac',
								next ? 1 : 0,
								next ? 'Розетки увімкнено' : 'Розетки вимкнено',
							)
						}
					/>
				</div>
			</CollapsibleSection>
		</>
	)
}

function PlugControls({
	snapshot,
	busyAction,
	sendControl,
}: {
	snapshot: PowerSnapshot
	busyAction: string | null
	sendControl: SendControl
}) {
	return (
		<>
			<CollapsibleSection title='Стан' summary={usageSummary(snapshot)}>
				<div className='grid grid-cols-2 gap-6'>
					<Metric
						label='Потужність'
						value={metricValue(snapshot.wattsOut)}
						unit={snapshot.wattsOut !== null ? 'Вт' : undefined}
					/>
					<Metric
						label='Напруга'
						value={metricValue(snapshot.volts)}
						unit={snapshot.volts !== null ? 'В' : undefined}
					/>
					<Metric
						label='Струм'
						value={metricValue(snapshot.amps)}
						unit={snapshot.amps !== null ? 'А' : undefined}
					/>
					{snapshot.temperature !== null ? (
						<Metric
							label='Температура'
							value={metricValue(snapshot.temperature)}
							unit='°C'
						/>
					) : null}
				</div>
			</CollapsibleSection>
			<CollapsibleSection
				title='Керування'
				summary={usageSummary(snapshot)}
				pinned={
					<OutputRow
						label='Розетка'
						description='Реле Smart Plug'
						enabled={snapshot.plugOn === true}
						busy={busyAction === 'socket'}
						onToggle={next =>
							sendControl(
								'socket',
								next ? 1 : 0,
								next ? 'Розетку увімкнено' : 'Розетку вимкнено',
							)
						}
					/>
				}
			>
				<div className='space-y-6'>
					<OutputRow
						label='Розетка'
						description='Реле Smart Plug'
						enabled={snapshot.plugOn === true}
						busy={busyAction === 'socket'}
						onToggle={next =>
							sendControl(
								'socket',
								next ? 1 : 0,
								next ? 'Розетку увімкнено' : 'Розетку вимкнено',
							)
						}
					/>
					<RangeField
						label='Яскравість індикатора'
						unit='%'
						min={0}
						max={100}
						step={1}
						value={snapshot.brightness}
						fallback={50}
						busy={busyAction === 'brightness'}
						onApply={value =>
							sendControl('brightness', value, `Яскравість ${value}%`)
						}
					/>
				</div>
			</CollapsibleSection>
		</>
	)
}

function LegacyControls({
	snapshot,
	busyAction,
	sendControl,
}: {
	snapshot: PowerSnapshot
	busyAction: string | null
	sendControl: SendControl
}) {
	return (
		<>
			<CollapsibleSection
				title='Виходи'
				summary={usageSummary(snapshot)}
				pinned={
					snapshot.kind === 'generator' ? (
						<OutputRow
							label='Розетки 220 В'
							description='AC-вихід'
							enabled={snapshot.acOn === true}
							busy={busyAction === 'ac'}
							onToggle={next =>
								sendControl(
									'ac',
									next ? 1 : 0,
									next ? 'Розетки увімкнено' : 'Розетки вимкнено',
								)
							}
						/>
					) : null
				}
			>
				<div className='divide-y divide-line'>
					<OutputRow
						className='pb-4'
						label='Розетки 220 В'
						description='AC-вихід'
						enabled={snapshot.acOn === true}
						busy={busyAction === 'ac'}
						onToggle={next =>
							sendControl(
								'ac',
								next ? 1 : 0,
								next ? 'Розетки увімкнено' : 'Розетки вимкнено',
							)
						}
					/>
					<OutputRow
						className='py-4'
						label='Авто 12 В'
						description='DC-вихід'
						enabled={snapshot.dcOn === true}
						busy={busyAction === 'dc'}
						onToggle={next =>
							sendControl(
								'dc',
								next ? 1 : 0,
								next ? 'DC увімкнено' : 'DC вимкнено',
							)
						}
					/>
					<OutputRow
						className='pt-4'
						label='USB'
						description='Порти Type-A і Type-C'
						enabled={snapshot.usbOn === true}
						busy={busyAction === 'usb'}
						onToggle={next =>
							sendControl(
								'usb',
								next ? 1 : 0,
								next ? 'USB увімкнено' : 'USB вимкнено',
							)
						}
					/>
				</div>
			</CollapsibleSection>
			<CollapsibleSection title='Налаштування'>
				<div className='space-y-6'>
					<OutputRow
						label='Звук'
						description='Сигнал кнопок'
						enabled={snapshot.beepOn === true}
						busy={busyAction === 'beeper'}
						onToggle={next =>
							sendControl(
								'beeper',
								next ? 1 : 0,
								next ? 'Звук увімкнено' : 'Звук вимкнено',
							)
						}
					/>
					<RangeField
						label='Максимальний заряд'
						unit='%'
						min={50}
						max={100}
						step={5}
						value={snapshot.maxChargeSoc}
						fallback={100}
						busy={busyAction === 'maxCharge'}
						onApply={value =>
							sendControl('maxCharge', value, `Максимальний заряд ${value}%`)
						}
					/>
					<RangeField
						label='Мінімальний розряд'
						unit='%'
						min={0}
						max={30}
						step={5}
						value={snapshot.minDischargeSoc}
						fallback={0}
						busy={busyAction === 'minDischarge'}
						onApply={value =>
							sendControl('minDischarge', value, `Мінімальний розряд ${value}%`)
						}
					/>
					<RangeField
						label='Заряджання від мережі'
						unit='Вт'
						min={200}
						max={1200}
						step={100}
						value={null}
						fallback={1200}
						busy={busyAction === 'acChargeWatts'}
						onApply={value =>
							sendControl(
								'acChargeWatts',
								value,
								`Заряджання від мережі ${value} Вт`,
							)
						}
					/>
				</div>
			</CollapsibleSection>
		</>
	)
}

function Delta3Controls({
	snapshot,
	busyAction,
	sendControl,
}: {
	snapshot: PowerSnapshot
	busyAction: string | null
	sendControl: SendControl
}) {
	const outputs = [
		{
			action: 'ac',
			label: 'Розетки 220 В',
			description: 'AC-вихід',
			enabled: snapshot.acOn === true,
			onLabel: 'Розетки увімкнено',
			offLabel: 'Розетки вимкнено',
		},
		...(snapshot.ac2On === null
			? []
			: [
					{
						action: 'ac2',
						label: 'Другий AC-вихід',
						description: 'Додаткові розетки',
						enabled: snapshot.ac2On === true,
						onLabel: 'Другий AC увімкнено',
						offLabel: 'Другий AC вимкнено',
					},
				]),
		{
			action: 'dc',
			label: 'Авто 12 В',
			description: 'DC-вихід',
			enabled: snapshot.dcOn === true,
			onLabel: 'DC увімкнено',
			offLabel: 'DC вимкнено',
		},
		{
			action: 'xboost',
			label: 'X-Boost',
			description: 'Вища потужність розеток',
			enabled: snapshot.xboostOn === true,
			onLabel: 'X-Boost увімкнено',
			offLabel: 'X-Boost вимкнено',
		},
	]

	return (
		<>
			<CollapsibleSection
				title='Виходи'
				summary={usageSummary(snapshot)}
				pinned={
					snapshot.kind === 'generator' ? (
						<OutputRow
							label='Розетки 220 В'
							description='AC-вихід'
							enabled={snapshot.acOn === true}
							busy={busyAction === 'ac'}
							onToggle={next =>
								sendControl(
									'ac',
									next ? 1 : 0,
									next ? 'Розетки увімкнено' : 'Розетки вимкнено',
								)
							}
						/>
					) : null
				}
			>
				<div className='divide-y divide-line'>
					{outputs.map((output, index) => (
						<OutputRow
							key={output.action}
							className={
								index === 0
									? 'pb-4'
									: index === outputs.length - 1
										? 'pt-4'
										: 'py-4'
							}
							label={output.label}
							description={output.description}
							enabled={output.enabled}
							busy={busyAction === output.action}
							onToggle={next =>
								sendControl(
									output.action,
									next ? 1 : 0,
									next ? output.onLabel : output.offLabel,
								)
							}
						/>
					))}
				</div>
			</CollapsibleSection>
			<CollapsibleSection title='Налаштування'>
				<div className='space-y-6'>
					<OutputRow
						label='Звук'
						description='Сигнал кнопок'
						enabled={snapshot.beepOn === true}
						busy={busyAction === 'beeper'}
						onToggle={next =>
							sendControl(
								'beeper',
								next ? 1 : 0,
								next ? 'Звук увімкнено' : 'Звук вимкнено',
							)
						}
					/>
					<OutputRow
						label='Резерв енергії'
						description='Тримати запас заряду'
						enabled={snapshot.energyBackupOn === true}
						busy={busyAction === 'energyBackup'}
						onToggle={next =>
							sendControl(
								'energyBackup',
								next ? 1 : 0,
								next ? 'Резерв увімкнено' : 'Резерв вимкнено',
							)
						}
					/>
					<OutputRow
						label='Блокувати байпас'
						description='Не віддавати мережу на розетки під час заряджання'
						enabled={snapshot.bypassDisabled === true}
						busy={busyAction === 'bypass'}
						onToggle={next =>
							sendControl(
								'bypass',
								next ? 1 : 0,
								next ? 'Байпас заблоковано' : 'Байпас дозволено',
							)
						}
					/>
					<RangeField
						label='Максимальний заряд'
						unit='%'
						min={50}
						max={100}
						step={1}
						value={snapshot.maxChargeSoc}
						fallback={90}
						busy={busyAction === 'maxCharge'}
						onApply={value =>
							sendControl('maxCharge', value, `Максимальний заряд ${value}%`)
						}
					/>
					<RangeField
						label='Мінімальний розряд'
						unit='%'
						min={0}
						max={30}
						step={1}
						value={snapshot.minDischargeSoc}
						fallback={0}
						busy={busyAction === 'minDischarge'}
						onApply={value =>
							sendControl('minDischarge', value, `Мінімальний розряд ${value}%`)
						}
					/>
					<RangeField
						label='Рівень резерву'
						unit='%'
						min={0}
						max={50}
						step={1}
						value={snapshot.backupSoc}
						fallback={50}
						busy={busyAction === 'backupSoc'}
						onApply={value =>
							sendControl('backupSoc', value, `Рівень резерву ${value}%`)
						}
					/>
				</div>
			</CollapsibleSection>
		</>
	)
}

function OutputRow({
	label,
	description,
	enabled,
	busy,
	onToggle,
	className = '',
}: {
	label: string
	description: string
	enabled: boolean
	busy: boolean
	onToggle: (next: boolean) => void
	className?: string
}) {
	return (
		<div className={`flex items-center justify-between gap-4 ${className}`}>
			<div className='min-w-0'>
				<div className='text-sm font-medium text-foreground'>{label}</div>
				<div className='mt-1 text-sm leading-6 text-muted'>{description}</div>
			</div>
			<button
				type='button'
				role='switch'
				aria-checked={enabled}
				disabled={busy}
				onClick={() => onToggle(!enabled)}
				className={enabled ? primaryButtonClass : secondaryButtonClass}
			>
				{busy ? 'Зачекайте' : enabled ? 'Увімкнено' : 'Вимкнено'}
			</button>
		</div>
	)
}

function RangeField({
	label,
	unit,
	min,
	max,
	step,
	value,
	fallback,
	busy,
	onApply,
}: {
	label: string
	unit: string
	min: number
	max: number
	step: number
	value: number | null
	fallback: number
	busy: boolean
	onApply: (value: number) => void
}) {
	const source = value ?? fallback
	const [local, setLocal] = useState(source)
	const [trackedSource, setTrackedSource] = useState(source)
	const inputId = useId()

	if (source !== trackedSource) {
		setTrackedSource(source)
		setLocal(source)
	}

	const changed = value === null || local !== value

	return (
		<div>
			<div className='flex items-baseline justify-between gap-4'>
				<label htmlFor={inputId} className='text-sm font-medium text-foreground'>
					{label}
				</label>
				<p className='text-sm font-semibold text-foreground tabular-nums'>
					{formatNumber(local)}
					<span className='ml-1 font-medium text-muted'>{unit}</span>
				</p>
			</div>
			<input
				id={inputId}
				type='range'
				min={min}
				max={max}
				step={step}
				value={local}
				onChange={event => setLocal(Number(event.target.value))}
				className='mt-3 h-11 w-full accent-accent'
			/>
			<div className='mt-3 flex justify-end'>
				<button
					type='button'
					disabled={!changed || busy}
					onClick={() => onApply(local)}
					className={primaryButtonClass}
				>
					{busy ? 'Зачекайте' : 'Застосувати'}
				</button>
			</div>
		</div>
	)
}

function metricValue(value: number | null): string {
	return value === null ? '—' : formatNumber(value)
}
