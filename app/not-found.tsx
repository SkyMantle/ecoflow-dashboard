import Link from 'next/link'
import { PageFrame, textLinkClass } from '@/components/ui'

export default function NotFound() {
	return (
		<PageFrame width='narrow'>
			<h1 className='text-xl font-semibold tracking-tight text-foreground'>
				Сторінку не знайдено
			</h1>
			<p className='mt-2 text-sm leading-6 text-muted'>
				Серійний номер відсутній або має некоректний формат.
			</p>
			<Link href='/' className={`mt-6 ${textLinkClass}`}>
				До списку станцій
			</Link>
		</PageFrame>
	)
}
