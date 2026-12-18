import { redirect } from 'next/navigation'
import { AuthForm } from '@/components/auth-form'
import { getCurrentUser, safeNextPath } from '@/lib/auth'

export default async function LoginPage({
	searchParams,
}: {
	searchParams: Promise<{ next?: string }>
}) {
	const user = await getCurrentUser()
	const params = await searchParams
	if (user) redirect(safeNextPath(params.next ?? null))
	return <AuthForm mode='login' nextPath={safeNextPath(params.next ?? null)} />
}
