'use client'

import { useState, type ReactNode } from 'react'

export function CollapsibleSection({
	title,
	summary,
	pinned,
	children,
}: {
	title: string
	summary?: ReactNode
	pinned?: ReactNode
	children: ReactNode
}) {
	const [open, setOpen] = useState(true)
	return (
		<section className='rounded-xl border border-line bg-surface px-6 py-6'>
			<button
				type='button'
				aria-expanded={open}
				onClick={() => setOpen(value => !value)}
				className='flex w-full items-center justify-between gap-4 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
			>
				<span className='min-w-0'>
					<h2 className='text-base font-semibold text-foreground'>{title}</h2>
					{!open && summary ? (
						<span className='mt-2 block text-sm font-medium text-foreground'>
							{summary}
						</span>
					) : null}
				</span>
				<span className='shrink-0 text-sm font-semibold text-accent'>
					{open ? 'Згорнути' : 'Розгорнути'}
				</span>
			</button>
			{open ? <div className='mt-5'>{children}</div> : null}
			{!open && pinned ? <div className='mt-4'>{pinned}</div> : null}
		</section>
	)
}

export function usageSummary(snapshot: {
	kind: 'station' | 'generator' | 'socket'
	soc: number | null
	wattsOut: number | null
}) {
	const charge =
		snapshot.soc === null ? null : `${new Intl.NumberFormat('uk-UA').format(snapshot.soc)}%`
	const load =
		snapshot.wattsOut === null
			? null
			: `${new Intl.NumberFormat('uk-UA').format(snapshot.wattsOut)} Вт`
	if (snapshot.kind === 'socket' || snapshot.kind === 'generator') {
		return [charge, load].filter(Boolean).join(' · ') || '—'
	}
	return [charge, load].filter(Boolean).join(' · ') || '—'
}
