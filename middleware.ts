import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

const PUBLIC_PATHS = new Set([
	'/login',
	'/register',
	'/api/auth/login',
	'/api/auth/register',
])

export function middleware(request: NextRequest) {
	const { pathname } = request.nextUrl
	if (PUBLIC_PATHS.has(pathname) || pathname.startsWith('/devices/')) {
		return NextResponse.next()
	}

	const session = request.cookies.get('ef_session')?.value
	if (session) return NextResponse.next()

	if (pathname.startsWith('/api/')) {
		return NextResponse.json({ error: 'Потрібен вхід' }, { status: 401 })
	}

	const login = request.nextUrl.clone()
	login.pathname = '/login'
	login.searchParams.set('next', pathname)
	return NextResponse.redirect(login)
}

export const config = {
	matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
