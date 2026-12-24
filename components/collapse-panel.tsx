'use client'

import type { ReactNode } from 'react'

export function CollapsePanel({
	open,
	children,
	className = '',
}: {
	open: boolean
	children: ReactNode
	className?: string
}) {
	return (
		<div
			className={`collapse-panel ${className}`.trim()}
			data-open={open ? 'true' : 'false'}
			inert={!open}
		>
			<div className='collapse-panel-inner'>{children}</div>
		</div>
	)
}
