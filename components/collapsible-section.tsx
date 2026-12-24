'use client'

import { useState, type ReactNode } from 'react'
import { CollapsePanel } from '@/components/collapse-panel'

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
				className='disclosure-header flex w-full items-center justify-between gap-4 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
			>
				<span className='min-w-0'>
					<h2 className='text-base font-semibold text-foreground'>{title}</h2>
					{summary ? (
						<CollapsePanel open={!open}>
							<span className='mt-2 block text-sm font-medium text-foreground'>
								{summary}
							</span>
						</CollapsePanel>
					) : null}
				</span>
				<span className='disclosure-toggle shrink-0 text-sm font-semibold text-accent'>
					{open ? 'Згорнути' : 'Розгорнути'}
				</span>
			</button>
			<CollapsePanel open={open}>
				<div className='mt-5'>{children}</div>
			</CollapsePanel>
			{pinned ? (
				<CollapsePanel open={!open}>
					<div className='mt-4'>{pinned}</div>
				</CollapsePanel>
			) : null}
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
