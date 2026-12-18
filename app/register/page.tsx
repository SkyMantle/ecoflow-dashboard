import { redirect } from 'next/navigation'
import { AuthForm } from '@/components/auth-form'
import { getCurrentUser } from '@/lib/auth'

export default async function RegisterPage() {
	const user = await getCurrentUser()
	if (user) redirect('/')
	return <AuthForm mode='register' nextPath='/' />
}
