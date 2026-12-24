'use client'

import { useEffect, useRef } from 'react'

// Keep the OS pointer and its hotspot. This ring is decorative and never
// receives clicks or interferes with touch and keyboard navigation.
export function HoverCursor() {
	const ring = useRef<HTMLSpanElement>(null)

	useEffect(() => {
		const node = ring.current
		if (!node) return
		const motion = window.matchMedia('(any-hover: hover) and (prefers-reduced-motion: no-preference)')
		const hide = () => node.classList.remove('is-visible')
		function move(event: PointerEvent) {
			if (!motion.matches || event.pointerType !== 'mouse' ||
				!(event.target instanceof Element) ||
				!event.target.closest('button:enabled:not(.inset-0), a[href]')) {
				hide()
				return
			}
			node!.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`
			node!.classList.add('is-visible')
		}
		window.addEventListener('pointermove', move, { passive: true })
		document.addEventListener('pointerleave', hide)
		window.addEventListener('blur', hide)
		window.addEventListener('scroll', hide, true)
		window.addEventListener('pointerdown', hide)
		motion.addEventListener('change', hide)
		return () => {
			window.removeEventListener('pointermove', move)
			document.removeEventListener('pointerleave', hide)
			window.removeEventListener('blur', hide)
			window.removeEventListener('scroll', hide, true)
			window.removeEventListener('pointerdown', hide)
			motion.removeEventListener('change', hide)
		}
	}, [])

	return <span ref={ring} aria-hidden='true' className='hover-cursor' />
}
