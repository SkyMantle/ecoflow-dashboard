'use client'

import Image from 'next/image'
import { useState } from 'react'
import { deviceImageSrc } from '@/lib/device-image'

export function DeviceImage({
	productName,
	name,
	size = 'md',
}: {
	productName?: string
	name: string
	size?: 'sm' | 'md'
}) {
	const src = deviceImageSrc(productName)
	const [failed, setFailed] = useState(false)
	const box = size === 'sm' ? 'size-12' : 'size-16'

	if (!src || failed) {
		return (
			<div
				aria-hidden='true'
				className={`${box} flex shrink-0 items-center justify-center rounded-lg bg-background text-sm font-semibold text-muted`}
			>
				{name.trim().slice(0, 1).toUpperCase() || 'E'}
			</div>
		)
	}

	return (
		<Image
			src={src}
			alt={productName || name}
			width={size === 'sm' ? 48 : 64}
			height={size === 'sm' ? 48 : 64}
			className={`${box} shrink-0 rounded-lg bg-black object-contain`}
			onError={() => setFailed(true)}
		/>
	)
}
