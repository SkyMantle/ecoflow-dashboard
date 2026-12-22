'use client'

import { useEffect, useState } from 'react'
import { primaryButtonClass, textLinkClass } from '@/components/ui'

const UPDATES = [
	{
		title: 'Кімнати',
		text: 'Пристрої зібрані в кімнати. Блок можна згорнути, назва і кількість лишаються на місці.',
	},
	{
		title: 'Неактивні',
		text: 'Пристрій, який офлайн понад годину, переходить у кімнату Неактивні. Вона згорнута і стоїть в кінці списку.',
	},
	{
		title: 'Додати кімнату',
		text: 'Кімнату можна додати з цього меню. Якщо потрібне підтвердження, вона з’явиться після нього.',
	},
	{
		title: 'Генератори',
		text: 'Генератор показує паливо, потужність і керування мотором.',
	},
	{
		title: 'Низький заряд',
		text: 'Якщо заряд станції нижчий за 30%, дошка показує попередження з назвою цієї EcoFlow.',
	},
	{
		title: 'Посібник',
		text: 'Короткі кроки по дошці. Їх можна відкрити знову з цього меню.',
	},
] as const

export function BoardMenu({
	open,
	onOpen,
	onClose,
	onAddRoom,
	onGuide,
}: {
	open: boolean
	onOpen: () => void
	onClose: () => void
	onAddRoom: () => void
	onGuide: () => void
}) {
	const [newsOpen, setNewsOpen] = useState(false)

	useEffect(() => {
		if (!open) return
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				if (newsOpen) setNewsOpen(false)
				else onClose()
			}
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [open, newsOpen, onClose])

	return (
		<>
			<button
				type='button'
				aria-expanded={open}
				aria-controls='board-menu'
				onClick={open ? onClose : onOpen}
				className='fixed left-0 top-1/2 z-20 flex h-28 w-8 -translate-y-1/2 items-center justify-center rounded-r-lg border border-l-0 border-line bg-surface text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
			>
				<span className='[writing-mode:vertical-rl] rotate-180'>Меню</span>
			</button>

			{open ? (
				<div className='fixed inset-0 z-40'>
					<button
						type='button'
						aria-label='Закрити меню'
						onClick={onClose}
						className='absolute inset-0 bg-black/40'
					/>
					<aside
						id='board-menu'
						className='absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-line bg-surface px-5 py-6'
					>
						<div className='flex items-center justify-between gap-3'>
							<h2 className='text-base font-semibold text-foreground'>Меню</h2>
							<button type='button' onClick={onClose} className={textLinkClass}>
								Закрити
							</button>
						</div>
						<nav aria-label='Дії дошки' className='mt-6 flex flex-col items-start gap-1'>
							<button
								type='button'
								data-guide='add-room'
								onClick={() => {
									onClose()
									onAddRoom()
								}}
								className={textLinkClass}
							>
								Додати кімнату
							</button>
							<button
								type='button'
								onClick={() => {
									onClose()
									onGuide()
								}}
								className={textLinkClass}
							>
								Посібник
							</button>
							<button
								type='button'
								onClick={() => setNewsOpen(true)}
								className={textLinkClass}
							>
								Що нового
							</button>
						</nav>
					</aside>
				</div>
			) : null}

			{newsOpen ? (
				<div className='fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/40 p-4 md:items-center'>
					<div
						role='dialog'
						aria-labelledby='whats-new-title'
						className='max-h-[min(85vh,100%)] w-full max-w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line bg-surface px-4 py-5 sm:px-5'
					>
						<h2 id='whats-new-title' className='text-base font-semibold text-foreground'>
							Що нового
						</h2>
						<ul className='mt-4 space-y-4'>
							{UPDATES.map(item => (
								<li key={item.title}>
									<p className='text-sm font-medium text-foreground'>{item.title}</p>
									<p className='mt-1 text-sm leading-6 text-muted'>{item.text}</p>
								</li>
							))}
						</ul>
						<button
							type='button'
							onClick={() => setNewsOpen(false)}
							className={`${primaryButtonClass} mt-5`}
						>
							Зрозуміло
						</button>
					</div>
				</div>
			) : null}
		</>
	)
}
