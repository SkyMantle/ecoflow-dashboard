'use client'

import { useEffect, useState } from 'react'
import { primaryButtonClass, secondaryButtonClass } from '@/components/ui'

const STEPS = [
	{
		target: 'menu',
		title: 'Меню',
		text: 'Пристрої повертають до списку. Вийти завершує сеанс.',
	},
	{
		target: 'add-room',
		title: 'Кімнати',
		text: 'Ліве меню відкриває додавання кімнати, посібник і список змін на дошці.',
	},
	{
		target: 'room',
		title: 'Блок кімнати',
		text: 'Кожна кімната є окремим блоком. Згорнути ховає пристрої, але назва і кількість лишаються на місці.',
	},
	{
		target: 'device',
		title: 'Картка пристрою',
		text: 'На картці видно стан, заряд або потужність. Назву онлайн-пристрою можна відкрити для керування.',
	},
	{
		target: 'switch',
		title: 'Розетка',
		text: 'Перемикач на картці вмикає і вимикає розетку без переходу на сторінку пристрою.',
	},
	{
		target: 'inactive',
		title: 'Неактивні',
		text: 'Пристрій, який офлайн понад годину, потрапляє в кімнату Неактивні. На картці видно, з якої кімнати він прийшов.',
	},
] as const

export function GuideTour({
	open,
	hidden,
	onClose,
	onTarget,
}: {
	open: boolean
	hidden: boolean
	onClose: (hide: boolean) => void
	onTarget?: (target: string) => void
}) {
	const [step, setStep] = useState(0)
	const [hide, setHide] = useState(hidden)
	const [box, setBox] = useState<DOMRect | null>(null)
	const current = STEPS[step]

	useEffect(() => {
		if (!open) return
		setStep(0)
		setHide(hidden)
	}, [open, hidden])

	useEffect(() => {
		if (!open) return
		onTarget?.(current.target)
		let tries = 0
		let timer = 0
		const update = () => {
			const node = document.querySelector(`[data-guide="${current.target}"]`)
			if (!(node instanceof HTMLElement)) {
				setBox(null)
				if (tries < 8) {
					tries += 1
					timer = window.setTimeout(update, 50)
				}
				return
			}
			node.scrollIntoView({ block: 'center', behavior: 'smooth' })
			setBox(node.getBoundingClientRect())
		}
		update()
		window.addEventListener('resize', update)
		window.addEventListener('scroll', update, true)
		return () => {
			window.clearTimeout(timer)
			window.removeEventListener('resize', update)
			window.removeEventListener('scroll', update, true)
		}
	}, [open, current.target])

	if (!open) return null

	return (
		<div className='fixed inset-0 z-30'>
			<div className='absolute inset-0 bg-black/50' />
			{box ? (
				<div
					className='pointer-events-none absolute rounded-xl ring-2 ring-accent'
					style={{
						top: box.top - 6,
						left: box.left - 6,
						width: box.width + 12,
						height: box.height + 12,
					}}
				/>
			) : null}
			<div className='absolute inset-x-4 bottom-4 mx-auto w-auto max-w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface px-4 py-5 sm:px-5 md:bottom-8'>
				<p className='text-xs font-medium text-muted'>
					Крок {step + 1} з {STEPS.length}
				</p>
				<h2 className='mt-2 text-base font-semibold text-foreground'>{current.title}</h2>
				<p className='mt-2 text-sm leading-6 text-muted'>{current.text}</p>
				<label className='mt-4 flex items-center gap-2 text-sm text-foreground'>
					<input
						type='checkbox'
						checked={hide}
						onChange={event => setHide(event.target.checked)}
					/>
					Не нагадувати про посібник
				</label>
				<div className='mt-5 grid grid-cols-3 gap-2'>
					<button
						type='button'
						disabled={step === 0}
						onClick={() => setStep(value => value - 1)}
						className={`${secondaryButtonClass} min-w-0 px-2`}
					>
						Назад
					</button>
					{step < STEPS.length - 1 ? (
						<button
							type='button'
							onClick={() => setStep(value => value + 1)}
							className={`${primaryButtonClass} min-w-0 px-2`}
						>
							Далі
						</button>
					) : (
						<button
							type='button'
							onClick={() => onClose(hide)}
							className={`${primaryButtonClass} min-w-0 px-2`}
						>
							Готово
						</button>
					)}
					<button
						type='button'
						onClick={() => onClose(hide)}
						className={`${secondaryButtonClass} min-w-0 px-2`}
					>
						Закрити
					</button>
				</div>
			</div>
		</div>
	)
}
