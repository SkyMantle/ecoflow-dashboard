import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import { guideHidden, setGuideHidden } from '@/lib/db'
import { HttpError } from '@/lib/http-error'

export const dynamic = 'force-dynamic'

export async function GET() {
	try {
		const user = await requireUser()
		return NextResponse.json({ hidden: await guideHidden(user.id) })
	} catch (error) {
		return toErrorResponse(error)
	}
}

export async function POST(request: Request) {
	try {
		const user = await requireUser()
		let body: unknown
		try {
			body = await request.json()
		} catch {
			throw new HttpError('Некоректне тіло запиту', 400)
		}
		if (!body || typeof body !== 'object' || typeof (body as { hidden?: unknown }).hidden !== 'boolean') {
			throw new HttpError('Некоректне тіло запиту', 400)
		}
		await setGuideHidden(user.id, (body as { hidden: boolean }).hidden)
		return NextResponse.json({ ok: true })
	} catch (error) {
		return toErrorResponse(error)
	}
}
