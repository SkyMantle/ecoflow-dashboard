'use client'

import { useState } from 'react'
import { primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import { requestJson } from '@/lib/request-json'

export function OutletSwitch({
	sn,
	action,
	enabled,
	label,
	onChanged,
}: {
	sn: string
	action: string
	enabled: boolean
	label: string
	onChanged: () => void
}) {
	const [on, setOn] = useState(enabled)
	const [tracked, setTracked] = useState(enabled)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	if (enabled !== tracked) {
		setTracked(enabled)
		setOn(enabled)
	}

	async function toggle() {
		const next = !on
		setBusy(true)
		setError(null)
		try {
			await requestJson(`/api/devices/${encodeURIComponent(sn)}/control`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action, value: next ? 1 : 0 }),
			})
			setOn(next)
			onChanged()
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : 'Невідома помилка')
		} finally {
			setBusy(false)
		}
	}

	return (
		<div>
			<div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
				<div>
					<div className='text-sm font-medium text-foreground'>{label}</div>
					<div className='mt-1 text-sm text-muted'>
						{on ? 'Увімкнено' : 'Вимкнено'}
					</div>
				</div>
				<button
					type='button'
					role='switch'
					aria-checked={on}
					aria-label={label}
					disabled={busy}
					onClick={toggle}
					className={`${on ? primaryButtonClass : secondaryButtonClass} w-full sm:w-auto`}
				>
					{busy ? 'Зачекайте' : on ? 'Вимкнути' : 'Увімкнути'}
				</button>
			</div>
			{error ? (
				<p className='mt-2 text-sm text-danger' role='alert'>
					{error}
				</p>
			) : null}
		</div>
	)
}
