import { AdminPanel } from '@/components/admin-panel'
import { requirePageAdmin } from '@/lib/auth'

export default async function AdminPage() {
	const viewer = await requirePageAdmin()
	return <AdminPanel viewer={viewer} />
}
