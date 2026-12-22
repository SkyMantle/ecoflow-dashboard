'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { textLinkClass } from '@/components/ui'
import type { SessionUser } from '@/lib/auth'

export function AccountBar({ viewer }: { viewer: SessionUser }) {
	const pathname = usePathname()
	const onBoard = pathname === '/' || pathname.startsWith('/device/')

	return (
		<div className='mb-8 flex flex-wrap items-center justify-between gap-3'>
			<p className='min-w-0 break-all text-sm text-muted'>
				{viewer.name}
				<span className='mx-2 text-line'>/</span>
				{viewer.email}
			</p>
			<nav aria-label='Меню' data-guide='menu' className='flex flex-wrap items-center gap-4'>
				<Link
					href='/'
					aria-current={onBoard ? 'page' : undefined}
					className={onBoard ? currentLinkClass : textLinkClass}
				>
					Пристрої
				</Link>
				{viewer.role === 'admin' ? (
					<Link
						href='/admin'
						aria-current={pathname.startsWith('/admin') ? 'page' : undefined}
						className={
							pathname.startsWith('/admin') ? currentLinkClass : textLinkClass
						}
					>
						Адміністрування
					</Link>
				) : null}
				<button type='button' onClick={logout} className={textLinkClass}>
					Вийти
				</button>
			</nav>
		</div>
	)
}

const currentLinkClass =
	'inline-flex h-11 items-center rounded-md text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background'

async function logout() {
	await fetch('/api/auth/logout', { method: 'POST' })
	window.location.assign('/login')
}
