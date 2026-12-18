import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/api-error'
import { requireUser } from '@/lib/auth'
import { listAudit } from '@/lib/db'
import { HttpError } from '@/lib/http-error'

export const dynamic = 'force-dynamic'

export async function GET() {
	try {
		const user = await requireUser()
		if (user.role !== 'admin') throw new HttpError('Недостатньо прав', 403)
		return NextResponse.json({ entries: await listAudit(150) })
	} catch (error) {
		return toErrorResponse(error)
	}
}
