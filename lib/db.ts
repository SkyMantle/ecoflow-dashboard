import { createHash, randomUUID, scryptSync, timingSafeEqual } from 'crypto'
import { mkdirSync } from 'fs'
import path from 'path'
import { DatabaseSync } from 'node:sqlite'
import { neon } from '@neondatabase/serverless'

export interface UserRecord {
	id: string
	email: string
	name: string
	role: 'admin' | 'user'
	status: 'pending' | 'active' | 'rejected'
	passwordHash: string | null
}

export interface PendingUser {
	id: string
	email: string
	name: string
	createdAt: number
}

export interface AuditEntry {
	id: number
	at: number
	email: string
	action: string
	sn: string | null
	detail: string | null
	ok: number
}

export interface PowerSampleRow {
	at: number
	kind: string
	soc: number | null
	watts_in: number | null
	watts_out: number | null
	charging: number | null
}

type Statement = {
	get(...params: unknown[]): unknown
	all(...params: unknown[]): unknown[]
	run(...params: unknown[]): { changes: number }
}

type SqliteDatabase = {
	exec(sql: string): void
	prepare(sql: string): Statement
}

const globalForDb = globalThis as unknown as {
	ecoflowDb?: SqliteDatabase
	neonReady?: Promise<void>
	sqliteReady?: Promise<void>
}

function usesNeon() {
	return Boolean(process.env.DATABASE_URL)
}

function postgres(text: string) {
	let index = 0
	return text.replace(/\?/g, () => `$${++index}`)
}

async function ensureNeon() {
	if (!usesNeon()) return
	if (!globalForDb.neonReady) globalForDb.neonReady = initNeon()
	await globalForDb.neonReady
}

async function initNeon() {
	const sql = neon(process.env.DATABASE_URL!)
	const statements = [
		`create table if not exists users (
			id text primary key,
			email text not null unique,
			name text not null,
			role text not null,
			status text not null default 'active',
			password_hash text,
			google_sub text unique,
			created_at bigint not null
		)`,
		`create table if not exists sessions (
			token_hash text primary key,
			user_id text not null,
			expires_at bigint not null
		)`,
		`create table if not exists hidden_devices (
			sn text primary key,
			hidden_by text not null,
			hidden_at bigint not null
		)`,
		`create table if not exists power_samples (
			id bigint generated always as identity primary key,
			sn text not null,
			at bigint not null,
			kind text not null,
			soc double precision,
			watts_in double precision,
			watts_out double precision,
			charging integer
		)`,
		`create index if not exists power_samples_sn_at on power_samples (sn, at)`,
		`create table if not exists audit_log (
			id bigint generated always as identity primary key,
			at bigint not null,
			user_id text,
			email text not null,
			action text not null,
			sn text,
			detail text,
			ok integer not null
		)`,
	]
	for (const statement of statements) await sql.query(statement)
	await seedAdmin(async (text, params) => (await sql.query(postgres(text), params)) as Record<string, unknown>[])
}

async function many<T>(text: string, params: unknown[] = []): Promise<T[]> {
	if (usesNeon()) {
		await ensureNeon()
		const sql = neon(process.env.DATABASE_URL!)
		return (await sql.query(postgres(text), params)) as T[]
	}
	openSqlite()
	await globalForDb.sqliteReady
	return openSqlite().prepare(text).all(...params) as T[]
}

async function one<T>(text: string, params: unknown[] = []): Promise<T | undefined> {
	const result = await many<T>(text, params)
	return result[0]
}

async function run(text: string, params: unknown[] = []) {
	if (usesNeon()) {
		await ensureNeon()
		const sql = neon(process.env.DATABASE_URL!)
		await sql.query(postgres(text), params)
		return
	}
	openSqlite()
	await globalForDb.sqliteReady
	openSqlite().prepare(text).run(...params)
}

function openSqlite(): SqliteDatabase {
	if (globalForDb.ecoflowDb) {
		ensureSqliteColumns(globalForDb.ecoflowDb)
		return globalForDb.ecoflowDb
	}
	const directory = path.join(process.cwd(), 'data')
	mkdirSync(directory, { recursive: true })
	const db = new DatabaseSync(path.join(directory, 'app.db')) as SqliteDatabase
	db.exec(`
		create table if not exists users (
			id text primary key,
			email text not null unique,
			name text not null,
			role text not null,
			password_hash text,
			google_sub text unique,
			created_at integer not null
		);
		create table if not exists sessions (
			token_hash text primary key,
			user_id text not null,
			expires_at integer not null
		);
		create table if not exists hidden_devices (
			sn text primary key,
			hidden_by text not null,
			hidden_at integer not null
		);
		create table if not exists power_samples (
			id integer primary key autoincrement,
			sn text not null,
			at integer not null,
			kind text not null,
			soc real,
			watts_in real,
			watts_out real,
			charging integer
		);
		create index if not exists power_samples_sn_at on power_samples (sn, at);
		create table if not exists audit_log (
			id integer primary key autoincrement,
			at integer not null,
			user_id text,
			email text not null,
			action text not null,
			sn text,
			detail text,
			ok integer not null
		);
	`)
	ensureSqliteColumns(db)
	globalForDb.ecoflowDb = db
	globalForDb.sqliteReady = seedAdmin(async (text, params) => {
		const statement = db.prepare(text)
		if (/^\s*select/i.test(text)) return statement.all(...params) as Record<string, unknown>[]
		statement.run(...params)
		return []
	})
	return db
}

function ensureSqliteColumns(db: SqliteDatabase) {
	const columns = db.prepare('pragma table_info(users)').all() as { name: string }[]
	if (!columns.some(column => column.name === 'status')) {
		db.exec(`alter table users add column status text not null default 'active'`)
	}
	db.exec(`
		create table if not exists power_samples (
			id integer primary key autoincrement,
			sn text not null,
			at integer not null,
			kind text not null,
			soc real,
			watts_in real,
			watts_out real,
			charging integer
		);
		create index if not exists power_samples_sn_at on power_samples (sn, at);
	`)
}

async function seedAdmin(
	query: (text: string, params: unknown[]) => Promise<Record<string, unknown>[]>,
) {
	const email = process.env.ADMIN_EMAIL?.trim().toLowerCase()
	const password = process.env.ADMIN_PASSWORD
	if (!email || !password || password.length < 8) return
	const existing = (
		await query('select id, role from users where email = ?', [email])
	)[0] as { id: string; role: string } | undefined
	const passwordHash = hashPassword(password)
	if (!existing) {
		await query(
			`insert into users (id, email, name, role, status, password_hash, google_sub, created_at)
			 values (?, ?, ?, 'admin', 'active', ?, null, ?)`,
			[randomUUID(), email, 'Адміністратор', passwordHash, Date.now()],
		)
		return
	}
	await query(`update users set role = 'admin', password_hash = ? where id = ?`, [
		passwordHash,
		existing.id,
	])
}

export function hashPassword(password: string) {
	const salt = randomUUID().replaceAll('-', '')
	const hash = scryptSync(password, salt, 32).toString('hex')
	return `${salt}:${hash}`
}

export function verifyPassword(password: string, stored: string) {
	const [salt, hash] = stored.split(':')
	if (!salt || !hash) return false
	const actual = scryptSync(password, salt, 32)
	const expected = Buffer.from(hash, 'hex')
	if (actual.length !== expected.length) return false
	return timingSafeEqual(actual, expected)
}

export function hashToken(token: string) {
	return createHash('sha256').update(token).digest('hex')
}

function mapUser(row: Record<string, unknown> | undefined): UserRecord | null {
	if (!row) return null
	return {
		id: String(row.id),
		email: String(row.email),
		name: String(row.name),
		role: row.role === 'admin' ? 'admin' : 'user',
		status:
			row.status === 'pending' || row.status === 'rejected' ? row.status : 'active',
		passwordHash: row.password_hash ? String(row.password_hash) : null,
	}
}

function asNumber(value: unknown) {
	if (value === null || value === undefined) return null
	const number = Number(value)
	return Number.isFinite(number) ? number : null
}

export async function getUserByEmail(email: string) {
	return mapUser(await one<Record<string, unknown>>('select * from users where email = ?', [email]))
}

export async function getUserById(id: string) {
	return mapUser(await one<Record<string, unknown>>('select * from users where id = ?', [id]))
}

export async function countUsers() {
	const row = await one<{ count: number | string }>('select count(*) as count from users')
	return Number(row?.count ?? 0)
}

export async function createUser(input: {
	email: string
	name: string
	password: string
	role?: 'admin' | 'user'
}) {
	const id = randomUUID()
	const role =
		input.role ??
		(input.email === process.env.ADMIN_EMAIL?.trim().toLowerCase() || (await countUsers()) === 0
			? 'admin'
			: 'user')
	const status = role === 'admin' ? 'active' : 'pending'
	await run(
		`insert into users (id, email, name, role, status, password_hash, google_sub, created_at)
		 values (?, ?, ?, ?, ?, ?, null, ?)`,
		[id, input.email, input.name, role, status, hashPassword(input.password), Date.now()],
	)
	return (await getUserById(id))!
}

export async function listPendingUsers(): Promise<PendingUser[]> {
	const rows = await many<{ id: string; email: string; name: string; createdAt: number | string }>(
		`select id, email, name, created_at as "createdAt"
		 from users where status = 'pending' order by created_at`,
	)
	return rows.map(row => ({
		id: row.id,
		email: row.email,
		name: row.name,
		createdAt: Number(row.createdAt),
	}))
}

export async function setUserStatus(id: string, status: 'active' | 'rejected') {
	const updated = await many<{ id: string }>(
		`update users set status = ? where id = ? and role != 'admin' and status = 'pending'
		 returning id`,
		[status, id],
	)
	if (updated.length > 0 && status === 'rejected') {
		await run('delete from sessions where user_id = ?', [id])
	}
	return updated.length > 0
}

export async function createSession(userId: string, token: string) {
	const expiresAt = Date.now() + 14 * 24 * 60 * 60 * 1000
	await run(
		'insert into sessions (token_hash, user_id, expires_at) values (?, ?, ?)',
		[hashToken(token), userId, expiresAt],
	)
	return expiresAt
}

export async function deleteSession(token: string) {
	await run('delete from sessions where token_hash = ?', [hashToken(token)])
}

export async function userForToken(token: string) {
	return mapUser(
		await one<Record<string, unknown>>(
			`select users.* from sessions
			 join users on users.id = sessions.user_id
			 where sessions.token_hash = ? and sessions.expires_at > ?
			 and users.status = 'active'`,
			[hashToken(token), Date.now()],
		),
	)
}

export async function hiddenSerials() {
	const rows = await many<{ sn: string }>('select sn from hidden_devices')
	return new Set(rows.map(row => row.sn))
}

export async function isDeviceHidden(sn: string) {
	const row = await one('select sn from hidden_devices where sn = ?', [sn])
	return Boolean(row)
}

export async function setDeviceHidden(sn: string, hidden: boolean, userId: string) {
	if (hidden) {
		await run(
			`insert into hidden_devices (sn, hidden_by, hidden_at) values (?, ?, ?)
			 on conflict(sn) do update set hidden_by = excluded.hidden_by, hidden_at = excluded.hidden_at`,
			[sn, userId, Date.now()],
		)
		return
	}
	await run('delete from hidden_devices where sn = ?', [sn])
}

export async function recordAudit(entry: {
	userId?: string | null
	email?: string | null
	action: string
	sn?: string | null
	detail?: string | null
	ok: boolean
}) {
	await run(
		`insert into audit_log (at, user_id, email, action, sn, detail, ok)
		 values (?, ?, ?, ?, ?, ?, ?)`,
		[
			Date.now(),
			entry.userId ?? null,
			entry.email ?? 'невідомо',
			entry.action,
			entry.sn ?? null,
			entry.detail ?? null,
			entry.ok ? 1 : 0,
		],
	)
}

export async function latestSampleAt(sn: string) {
	const row = await one<{ at: number | string }>(
		'select at from power_samples where sn = ? order by at desc limit 1',
		[sn],
	)
	return row ? Number(row.at) : null
}

export async function insertPowerSample(sample: {
	sn: string
	at: number
	kind: string
	soc: number | null
	wattsIn: number | null
	wattsOut: number | null
	charging: boolean | null
}) {
	await run(
		`insert into power_samples (sn, at, kind, soc, watts_in, watts_out, charging)
		 values (?, ?, ?, ?, ?, ?, ?)`,
		[
			sample.sn,
			sample.at,
			sample.kind,
			sample.soc,
			sample.wattsIn,
			sample.wattsOut,
			sample.charging === null ? null : sample.charging ? 1 : 0,
		],
	)
}

export async function listPowerSamples(sn: string) {
	const rows = await many<PowerSampleRow>(
		`select at, kind, soc, watts_in, watts_out, charging
		 from power_samples where sn = ? order by at asc`,
		[sn],
	)
	return rows.map(row => ({
		at: Number(row.at),
		kind: row.kind,
		soc: asNumber(row.soc),
		watts_in: asNumber(row.watts_in),
		watts_out: asNumber(row.watts_out),
		charging: asNumber(row.charging),
	}))
}

export async function prunePowerSamples(before: number) {
	await run('delete from power_samples where at < ?', [before])
}

export async function listAudit(limit = 100): Promise<AuditEntry[]> {
	const rows = await many<AuditEntry>(
		`select id, at, email, action, sn, detail, ok
		 from audit_log order by id desc limit ?`,
		[limit],
	)
	return rows.map(row => ({
		...row,
		id: Number(row.id),
		at: Number(row.at),
		ok: Number(row.ok),
	}))
}
