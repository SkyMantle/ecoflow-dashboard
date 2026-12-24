'use client'

import { createContext, useContext, useLayoutEffect, useState } from 'react'

interface ReturnPoint {
	sn: string
	top: number
	y: number
	expanded: Record<string, boolean>
}

function readPoint(key: string): ReturnPoint | null {
	if (typeof window === 'undefined') return null
	try {
		const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null')
		return saved && typeof saved.sn === 'string' && Number.isFinite(saved.top) &&
			Number.isFinite(saved.y) && saved.expanded ? saved : null
	} catch {
		return null
	}
}

export function useBoardPosition(userId: string, ready: boolean) {
	const storageKey = `board-return:${userId}`
	const [point] = useState(() => readPoint(storageKey))
	const [expanded, setExpanded] = useState<Record<string, boolean>>(point?.expanded ?? {})

	function remember(sn: string) {
		const card = document.getElementById(`device-${sn}`)
		if (!card) return
		const top = card.getBoundingClientRect().top
		try {
			sessionStorage.setItem(storageKey, JSON.stringify({ sn, top, y: window.scrollY, expanded }))
		} catch {
			// Navigation must still work if the browser disallows session storage.
		}
	}

	useLayoutEffect(() => {
		if (!ready || !point) return
		try {
			sessionStorage.removeItem(storageKey)
		} catch { /* Storage is optional. */ }

		// Quotas and warnings arrive after the room list. Keep the selected
		// card at its previous viewport offset while the layout settles.
		function restore() {
			const card = document.getElementById(`device-${point!.sn}`)
			const y = card ? window.scrollY + card.getBoundingClientRect().top - point!.top : point!.y
			window.scrollTo({ top: y, behavior: 'instant' })
		}
		const observer = new ResizeObserver(restore)
		observer.observe(document.querySelector('main') ?? document.body)
		const frame = requestAnimationFrame(restore)
		const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
		function stop() {
			observer.disconnect()
			cancelAnimationFrame(frame)
			window.clearTimeout(timer)
			for (const event of events) window.removeEventListener(event, stop, true)
		}
		const timer = window.setTimeout(stop, 20_000)
		for (const event of events) window.addEventListener(event, stop, { capture: true, passive: true })
		return stop
	}, [point, ready, storageKey])

	return { expanded, setExpanded, remember, returning: point !== null }
}

export const BoardPosition = createContext<ReturnType<typeof useBoardPosition> | null>(null)

export function useBoardDisclosure(key: string, defaultOpen = true) {
	const board = useContext(BoardPosition)
	if (!board) throw new Error('Missing board context')
	const open = board.expanded[key] ?? defaultOpen
	function toggle() {
		board!.setExpanded(previous => ({ ...previous, [key]: !(previous[key] ?? defaultOpen) }))
	}
	return { open, toggle, remember: board.remember }
}
