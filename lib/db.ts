import { createHash, randomUUID, scryptSync, timingSafeEqual } from 'crypto'
import { mkdirSync } from 'fs'
import path from 'path'
import { DatabaseSync } from 'node:sqlite'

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

type Statement = {
	get(...params: unknown[]): unknown
	all(...params: unknown[]): unknown[]
	run(...params: unknown[]): { changes: number }
}

type SqliteDatabase = {
	exec(sql: string): void
	prepare(sql: string): Statement
}

const globalForDb = globalThis as unknown as { ecoflowDb?: SqliteDatabase }

function openDatabase(): SqliteDatabase {
	if (globalForDb.ecoflowDb) {
		ensureStatusColumn(globalForDb.ecoflowDb)
		ensurePowerSamples(globalForDb.ecoflowDb)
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
	ensureStatusColumn(db)
	ensurePowerSamples(db)
	globalForDb.ecoflowDb = db
	ensureAdmin(db)
	return db
}

function ensurePowerSamples(db: SqliteDatabase) {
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

function ensureStatusColumn(db: SqliteDatabase) {
	const columns = db.prepare('pragma table_info(users)').all() as { name: string }[]
	if (!columns.some(column => column.name === 'status')) {
		db.exec(`alter table users add column status text not null default 'active'`)
	}
}

function ensureAdmin(db: SqliteDatabase) {
	const email = process.env.ADMIN_EMAIL?.trim().toLowerCase()
	const password = process.env.ADMIN_PASSWORD
	if (!email || !password || password.length < 8) return
	const existing = db
		.prepare('select id, role from users where email = ?')
		.get(email) as { id: string; role: string } | undefined
	const passwordHash = hashPassword(password)
	if (!existing) {
		db.prepare(
			`insert into users (id, email, name, role, status, password_hash, google_sub, created_at)
			 values (?, ?, ?, 'admin', 'active', ?, null, ?)`,
		).run(randomUUID(), email, 'Адміністратор', passwordHash, Date.now())
		return
	}
	db.prepare(`update users set role = 'admin', password_hash = ? where id = ?`).run(
		passwordHash,
		existing.id,
	)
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

export function getUserByEmail(email: string) {
	const row = openDatabase()
		.prepare('select * from users where email = ?')
		.get(email) as Record<string, unknown> | undefined
	return mapUser(row)
}

export function getUserById(id: string) {
	const row = openDatabase()
		.prepare('select * from users where id = ?')
		.get(id) as Record<string, unknown> | undefined
	return mapUser(row)
}

export function countUsers() {
	const row = openDatabase()
		.prepare('select count(*) as count from users')
		.get() as { count: number }
	return Number(row.count)
}

export function createUser(input: {
	email: string
	name: string
	password: string
	role?: 'admin' | 'user'
}) {
	const id = randomUUID()
	const role =
		input.role ??
		(input.email === process.env.ADMIN_EMAIL?.trim().toLowerCase() || countUsers() === 0
			? 'admin'
			: 'user')
	const status = role === 'admin' ? 'active' : 'pending'
	openDatabase()
		.prepare(
			`insert into users (id, email, name, role, status, password_hash, google_sub, created_at)
			 values (?, ?, ?, ?, ?, ?, null, ?)`,
		)
		.run(id, input.email, input.name, role, status, hashPassword(input.password), Date.now())
	return getUserById(id)!
}

export function listPendingUsers(): PendingUser[] {
	return openDatabase()
		.prepare(
			`select id, email, name, created_at as createdAt
			 from users where status = 'pending' order by created_at`,
		)
		.all() as PendingUser[]
}

export function setUserStatus(id: string, status: 'active' | 'rejected') {
	const db = openDatabase()
	const result = db
		.prepare(
			`update users set status = ? where id = ? and role != 'admin' and status = 'pending'`,
		)
		.run(status, id)
	if (result.changes > 0 && status === 'rejected') {
		db.prepare('delete from sessions where user_id = ?').run(id)
	}
	return result.changes > 0
}

export function createSession(userId: string, token: string) {
	const expiresAt = Date.now() + 14 * 24 * 60 * 60 * 1000
	openDatabase()
		.prepare(
			'insert into sessions (token_hash, user_id, expires_at) values (?, ?, ?)',
		)
		.run(hashToken(token), userId, expiresAt)
	return expiresAt
}

export function deleteSession(token: string) {
	openDatabase()
		.prepare('delete from sessions where token_hash = ?')
		.run(hashToken(token))
}

export function userForToken(token: string) {
	const row = openDatabase()
		.prepare(
			`select users.* from sessions
			 join users on users.id = sessions.user_id
			 where sessions.token_hash = ? and sessions.expires_at > ?
			 and users.status = 'active'`,
		)
		.get(hashToken(token), Date.now()) as Record<string, unknown> | undefined
	return mapUser(row)
}

export function hiddenSerials() {
	const rows = openDatabase()
		.prepare('select sn from hidden_devices')
		.all() as { sn: string }[]
	return new Set(rows.map(row => row.sn))
}

export function isDeviceHidden(sn: string) {
	const row = openDatabase()
		.prepare('select sn from hidden_devices where sn = ?')
		.get(sn)
	return Boolean(row)
}

export function setDeviceHidden(sn: string, hidden: boolean, userId: string) {
	const db = openDatabase()
	if (hidden) {
		db.prepare(
			`insert into hidden_devices (sn, hidden_by, hidden_at) values (?, ?, ?)
			 on conflict(sn) do update set hidden_by = excluded.hidden_by, hidden_at = excluded.hidden_at`,
		).run(sn, userId, Date.now())
		return
	}
	db.prepare('delete from hidden_devices where sn = ?').run(sn)
}

export function recordAudit(entry: {
	userId?: string | null
	email?: string | null
	action: string
	sn?: string | null
	detail?: string | null
	ok: boolean
}) {
	openDatabase()
		.prepare(
			`insert into audit_log (at, user_id, email, action, sn, detail, ok)
			 values (?, ?, ?, ?, ?, ?, ?)`,
		)
		.run(
			Date.now(),
			entry.userId ?? null,
			entry.email ?? 'невідомо',
			entry.action,
			entry.sn ?? null,
			entry.detail ?? null,
			entry.ok ? 1 : 0,
		)
}

export interface PowerSampleRow {
	at: number
	kind: string
	soc: number | null
	watts_in: number | null
	watts_out: number | null
	charging: number | null
}

export function latestSampleAt(sn: string) {
	const row = openDatabase()
		.prepare('select at from power_samples where sn = ? order by at desc limit 1')
		.get(sn) as { at: number } | undefined
	return row?.at ?? null
}

export function insertPowerSample(sample: {
	sn: string
	at: number
	kind: string
	soc: number | null
	wattsIn: number | null
	wattsOut: number | null
	charging: boolean | null
}) {
	openDatabase()
		.prepare(
			`insert into power_samples (sn, at, kind, soc, watts_in, watts_out, charging)
			 values (?, ?, ?, ?, ?, ?, ?)`,
		)
		.run(
			sample.sn,
			sample.at,
			sample.kind,
			sample.soc,
			sample.wattsIn,
			sample.wattsOut,
			sample.charging === null ? null : sample.charging ? 1 : 0,
		)
}

export function listPowerSamples(sn: string) {
	return openDatabase()
		.prepare(
			`select at, kind, soc, watts_in, watts_out, charging
			 from power_samples where sn = ? order by at asc`,
		)
		.all(sn) as PowerSampleRow[]
}

export function prunePowerSamples(before: number) {
	openDatabase().prepare('delete from power_samples where at < ?').run(before)
}

export function listAudit(limit = 100): AuditEntry[] {
	return openDatabase()
		.prepare(
			`select id, at, email, action, sn, detail, ok
			 from audit_log order by id desc limit ?`,
		)
		.all(limit) as AuditEntry[]
}
