'use client'

import { useEffect, useState, type ReactNode } from 'react'

function useColumnCount() {
	const [columns, setColumns] = useState(() =>
		typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches
			? 2
			: 1,
	)

	useEffect(() => {
		const media = window.matchMedia('(min-width: 768px)')
		const sync = () => setColumns(media.matches ? 2 : 1)
		sync()
		media.addEventListener('change', sync)
		return () => media.removeEventListener('change', sync)
	}, [])

	return columns
}

export function DeviceGrid({
	items,
}: {
	items: { key: string; node: ReactNode }[]
}) {
	const columns = useColumnCount()

	if (columns === 1) {
		return (
			<ul className='grid min-w-0 gap-4'>
				{items.map(item => (
					<li key={item.key} className='min-w-0'>
						{item.node}
					</li>
				))}
			</ul>
		)
	}

	const lanes = Array.from({ length: columns }, () => [] as typeof items)
	items.forEach((item, index) => {
		lanes[index % columns].push(item)
	})

	return (
		<div className='grid min-w-0 grid-cols-2 items-start gap-4'>
			{lanes.map((lane, index) => (
				<ul key={index} className='flex min-w-0 flex-col gap-4'>
					{lane.map(item => (
						<li key={item.key} className='min-w-0'>
							{item.node}
						</li>
					))}
				</ul>
			))}
		</div>
	)
}
