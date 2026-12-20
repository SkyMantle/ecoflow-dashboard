const IMAGES: { match: string; src: string }[] = [
	{ match: 'delta 3 max', src: '/devices/delta-3-max.png' },
	{ match: 'delta 2 max', src: '/devices/delta-2-max.png' },
	{ match: 'delta max', src: '/devices/delta-max.png' },
	{ match: 'smart plug', src: '/devices/smart-plug.png' },
	{ match: 'smart generator', src: '/devices/smart-generator.png' },
]

export function deviceImageSrc(productName?: string) {
	const name = productName?.trim().toLowerCase() ?? ''
	return IMAGES.find(image => name.includes(image.match))?.src ?? null
}
