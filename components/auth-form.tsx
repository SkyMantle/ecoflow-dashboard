'use client'

import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import {
	Notice,
	PageFrame,
	primaryButtonClass,
	textLinkClass,
} from '@/components/ui'

const inputClass =
	'mt-2 h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

export function AuthForm({
	mode,
	nextPath,
}: {
	mode: 'login' | 'register'
	nextPath: string
}) {
	const [error, setError] = useState<string | null>(null)
	const [pending, setPending] = useState(false)
	const [busy, setBusy] = useState(false)
	const login = mode === 'login'

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault()
		const form = new FormData(event.currentTarget)
		const password = String(form.get('password') ?? '')
		const confirm = String(form.get('confirm') ?? '')
		if (!login && password !== confirm) {
			setError('Паролі не збігаються')
			return
		}
		setBusy(true)
		setError(null)
		try {
			const response = await fetch(login ? '/api/auth/login' : '/api/auth/register', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: form.get('email'),
					password,
					name: form.get('name'),
				}),
			})
			const payload = (await response.json().catch(() => null)) as {
				error?: string
				pending?: boolean
			} | null
			if (!response.ok) {
				setError(payload?.error ?? 'Не вдалося увійти')
				return
			}
			if (payload?.pending) {
				setPending(true)
				return
			}
			window.location.assign(nextPath)
		} catch {
			setError('Не вдалося з’єднатися з сервером')
		} finally {
			setBusy(false)
		}
	}

	return (
		<PageFrame width='narrow'>
			<header className='mb-8'>
				<h1 className='text-xl font-semibold tracking-tight text-foreground'>
					{login ? 'Вхід' : 'Новий користувач'}
				</h1>
				<p className='mt-2 text-sm leading-6 text-muted'>
					{login
						? 'Увійдіть поштою та паролем.'
						: 'Після реєстрації адміністратор підтверджує доступ.'}
				</p>
			</header>
			<div className='space-y-6 rounded-xl border border-line bg-surface px-6 py-6'>
				{pending ? (
					<Notice tone='success'>
						Запит надіслано. Увійти можна після підтвердження адміністратора.
					</Notice>
				) : null}
				{error ? <Notice tone='danger'>{error}</Notice> : null}
				{pending ? null : (
				<form onSubmit={onSubmit} className='space-y-4'>
					{login ? null : (
						<label className='block text-sm font-medium text-foreground'>
							Ім’я
							<input name='name' autoComplete='name' className={inputClass} />
						</label>
					)}
					<label className='block text-sm font-medium text-foreground'>
						Електронна пошта
						<input
							name='email'
							type='email'
							required
							autoComplete='email'
							className={inputClass}
						/>
					</label>
					<label className='block text-sm font-medium text-foreground'>
						Пароль
						<input
							name='password'
							type='password'
							required
							minLength={8}
							autoComplete={login ? 'current-password' : 'new-password'}
							className={inputClass}
						/>
					</label>
					{login ? null : (
						<label className='block text-sm font-medium text-foreground'>
							Пароль ще раз
							<input
								name='confirm'
								type='password'
								required
								minLength={8}
								autoComplete='new-password'
								className={inputClass}
							/>
						</label>
					)}
					<button type='submit' disabled={busy} className={`${primaryButtonClass} w-full`}>
						{busy ? 'Зачекайте' : login ? 'Увійти' : 'Створити доступ'}
					</button>
				</form>
				)}
				<p className='text-sm text-muted'>
					{login ? (
						<Link href='/register' className={textLinkClass}>
							Створити доступ
						</Link>
					) : (
						<Link href='/login' className={textLinkClass}>
							Вже є доступ
						</Link>
					)}
				</p>
			</div>
		</PageFrame>
	)
}
