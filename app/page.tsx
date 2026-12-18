import { Dashboard } from '@/components/dashboard'
import { requirePageUser } from '@/lib/auth'

export default async function HomePage() {
	const viewer = await requirePageUser()
	return <Dashboard viewer={viewer} />
}
