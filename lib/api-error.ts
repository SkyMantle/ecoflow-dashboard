import { NextResponse } from 'next/server'
import { HttpError } from '@/lib/http-error'

export function toErrorResponse(error: unknown) {
	if (error instanceof HttpError) {
		return NextResponse.json({ error: error.message }, { status: error.status })
	}
	return NextResponse.json({ error: 'Невідома помилка' }, { status: 500 })
}
