import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import { listAuditPage } from '@/lib/db'
import { HttpError } from '@/lib/http-error'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 20

export async function GET(request: Request) {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		const page = Number(new URL(request.url).searchParams.get('page') ?? '1')
		if (!Number.isInteger(page) || page < 1) {
			throw new HttpError('Некоректна сторінка', 400)
		}
		return NextResponse.json(await listAuditPage(page, PAGE_SIZE))
	} catch (error) {
		return toErrorResponse(error)
	}
}
