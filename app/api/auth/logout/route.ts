import { NextResponse } from 'next/server'
import { clearSession, getCurrentUser } from '@/lib/auth'
import { recordAudit } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function POST() {
	const user = await getCurrentUser()
	await clearSession()
	if (user) {
		await recordAudit({
			userId: user.id,
			email: user.email,
			action: 'logout',
			ok: true,
		})
	}
	return NextResponse.json({ ok: true })
}
