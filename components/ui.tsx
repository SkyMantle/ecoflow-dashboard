import type { ReactNode } from 'react'

export function PageFrame({
	children,
	width = 'wide',
}: {
	children: ReactNode
	width?: 'wide' | 'narrow'
}) {
	const maxWidth = width === 'wide' ? 'max-w-5xl' : 'max-w-3xl'
	return (
		<main className='min-h-full bg-background'>
			<div className={`mx-auto w-full min-w-0 ${maxWidth} px-4 py-8 sm:px-6 sm:py-10`}>
				{children}
			</div>
		</main>
	)
}

export function Section({
	title,
	children,
}: {
	title: string
	children: ReactNode
}) {
	return (
		<section className='rounded-xl border border-line bg-surface px-6 py-6'>
			<h2 className='text-base font-semibold text-foreground'>{title}</h2>
			<div className='mt-5'>{children}</div>
		</section>
	)
}

export function Metric({
	label,
	value,
	unit,
}: {
	label: string
	value: string
	unit?: string
}) {
	return (
		<div className='min-w-0'>
			<div className='text-xs font-medium leading-4 text-muted'>{label}</div>
			<div className='mt-2 flex items-baseline gap-1'>
				<span className='text-2xl font-semibold leading-none tracking-tight text-foreground tabular-nums'>
					{value}
				</span>
				{unit ? (
					<span className='text-sm font-medium text-muted'>{unit}</span>
				) : null}
			</div>
		</div>
	)
}

const statusTone = {
	success: 'bg-success-surface text-success',
	neutral: 'bg-background text-muted',
	warning: 'bg-warning-surface text-warning',
} as const

export function Status({
	tone,
	children,
}: {
	tone: keyof typeof statusTone
	children: ReactNode
}) {
	return (
		<span
			className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${statusTone[tone]}`}
		>
			<span aria-hidden='true' className='size-1.5 rounded-full bg-current' />
			{children}
		</span>
	)
}

const noticeTone = {
	danger: 'bg-danger-surface text-danger',
	warning: 'bg-warning-surface text-warning',
	success: 'bg-success-surface text-success',
} as const

export function Notice({
	tone,
	children,
}: {
	tone: keyof typeof noticeTone
	children: ReactNode
}) {
	return (
		<div
			role={tone === 'success' ? 'status' : 'alert'}
			className={`rounded-xl px-4 py-3 text-sm leading-6 ${noticeTone[tone]}`}
		>
			{children}
		</div>
	)
}

export const textLinkClass =
	'inline-flex h-11 items-center rounded-md text-sm font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background'

export const primaryButtonClass =
	'inline-flex h-11 min-w-28 items-center justify-center rounded-lg bg-accent px-4 text-sm font-semibold text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:bg-line disabled:text-muted'

export const secondaryButtonClass =
	'inline-flex h-11 min-w-28 items-center justify-center rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:text-muted'
