'use client'

import Link from 'next/link'
import { textLinkClass } from '@/components/ui'
import type { SessionUser } from '@/lib/auth'

export function AccountBar({ viewer }: { viewer: SessionUser }) {
	return (
		<div className='mb-8 flex flex-wrap items-center justify-between gap-3'>
			<p className='text-sm text-muted'>
				{viewer.name}
				<span className='mx-2 text-line'>/</span>
				{viewer.email}
			</p>
			<div className='flex items-center gap-4'>
				{viewer.role === 'admin' ? (
					<Link href='/admin' className={textLinkClass}>
						Адміністрування
					</Link>
				) : null}
				<button type='button' onClick={logout} className={textLinkClass}>
					Вийти
				</button>
			</div>
		</div>
	)
}

async function logout() {
	await fetch('/api/auth/logout', { method: 'POST' })
	window.location.assign('/login')
}
