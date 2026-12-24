import { createHash, randomUUID, scryptSync, timingSafeEqual } from 'crypto'
import { mkdirSync } from 'fs'
import path from 'path'
import { DatabaseSync } from 'node:sqlite'
import { neon } from '@neondatabase/serverless'
import type { DailyReading, ServiceEntry } from '@/lib/device-history'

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
		`create table if not exists ecoflow_accounts (
			id text primary key,
			label text not null,
			access_key text not null unique,
			secret_enc text not null,
			created_at bigint not null
		)`,
		`create table if not exists device_accounts (
			sn text primary key,
			account_id text not null
		)`,
		`create table if not exists rooms (
			id text primary key,
			name text not null,
			created_at bigint not null
		)`,
		`create table if not exists room_devices (
			sn text primary key,
			room_id text not null
		)`,
		`create table if not exists app_meta (
			key text primary key,
			value text not null
		)`,
		`create table if not exists device_names (
			sn text primary key,
			name text not null
		)`,
		`create table if not exists room_requests (
			id text primary key,
			name text not null,
			user_id text not null,
			email text not null,
			status text not null,
			created_at bigint not null
		)`,
		`create table if not exists device_presence (
			sn text primary key,
			offline_since bigint,
			previous_room_id text
		)`,
		`create table if not exists user_prefs (
			user_id text primary key,
			guide_hidden integer not null default 0
		)`,
		`create table if not exists ecoflow_app_accounts (
			id text primary key,
			label text not null,
			email text not null unique,
			password_enc text not null,
			created_at bigint not null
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

async function runBatch(statements: { text: string; params: unknown[] }[]) {
	if (statements.length === 0) return
	if (usesNeon()) {
		await ensureNeon()
		const sql = neon(process.env.DATABASE_URL!)
		await sql.transaction(
			statements.map(statement => sql.query(postgres(statement.text), statement.params)),
		)
		return
	}
	openSqlite()
	await globalForDb.sqliteReady
	const db = openSqlite()
	for (const statement of statements) db.prepare(statement.text).run(...statement.params)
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
		create table if not exists ecoflow_accounts (
			id text primary key,
			label text not null,
			access_key text not null unique,
			secret_enc text not null,
			created_at integer not null
		);
		create table if not exists device_accounts (
			sn text primary key,
			account_id text not null
		);
		create table if not exists rooms (
			id text primary key,
			name text not null,
			created_at integer not null
		);
		create table if not exists room_devices (
			sn text primary key,
			room_id text not null
		);
		create table if not exists app_meta (
			key text primary key,
			value text not null
		);
		create table if not exists device_names (
			sn text primary key,
			name text not null
		);
		create table if not exists room_requests (
			id text primary key,
			name text not null,
			user_id text not null,
			email text not null,
			status text not null,
			created_at integer not null
		);
		create table if not exists device_presence (
			sn text primary key,
			offline_since integer,
			previous_room_id text
		);
		create table if not exists user_prefs (
			user_id text primary key,
			guide_hidden integer not null default 0
		);
		create table if not exists ecoflow_app_accounts (
			id text primary key,
			label text not null,
			email text not null unique,
			password_enc text not null,
			created_at integer not null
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
		create table if not exists ecoflow_accounts (
			id text primary key,
			label text not null,
			access_key text not null unique,
			secret_enc text not null,
			created_at integer not null
		);
		create table if not exists device_accounts (
			sn text primary key,
			account_id text not null
		);
		create table if not exists rooms (
			id text primary key,
			name text not null,
			created_at integer not null
		);
		create table if not exists room_devices (
			sn text primary key,
			room_id text not null
		);
		create table if not exists app_meta (
			key text primary key,
			value text not null
		);
		create table if not exists device_names (
			sn text primary key,
			name text not null
		);
		create table if not exists room_requests (
			id text primary key,
			name text not null,
			user_id text not null,
			email text not null,
			status text not null,
			created_at integer not null
		);
		create table if not exists device_presence (
			sn text primary key,
			offline_since integer,
			previous_room_id text
		);
		create table if not exists user_prefs (
			user_id text primary key,
			guide_hidden integer not null default 0
		);
		create table if not exists ecoflow_app_accounts (
			id text primary key,
			label text not null,
			email text not null unique,
			password_enc text not null,
			created_at integer not null
		);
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

export interface SavedEcoflowAccount {
	id: string
	label: string
	accessKey: string
	secretEnc: string
}

export async function listSavedEcoflowAccounts(): Promise<SavedEcoflowAccount[]> {
	const rows = await many<{
		id: string
		label: string
		accessKey: string
		secretEnc: string
	}>(
		`select id, label, access_key as "accessKey", secret_enc as "secretEnc"
		 from ecoflow_accounts order by created_at`,
	)
	return rows.map(row => ({
		id: row.id,
		label: row.label,
		accessKey: row.accessKey,
		secretEnc: row.secretEnc,
	}))
}

export interface EcoflowAppAccount {
	id: string
	label: string
	email: string
	passwordEnc: string
}

async function ensureEcoflowAppAccounts() {
	await run(
		`create table if not exists ecoflow_app_accounts (
			id text primary key,
			label text not null,
			email text not null unique,
			password_enc text not null,
			created_at bigint not null
		)`,
	)
}

export async function listEcoflowAppAccounts(): Promise<EcoflowAppAccount[]> {
	await ensureEcoflowAppAccounts()
	const rows = await many<{
		id: string
		label: string
		email: string
		passwordEnc: string
	}>(
		`select id, label, email, password_enc as "passwordEnc"
		 from ecoflow_app_accounts order by created_at`,
	)
	return rows.map(row => ({
		id: row.id,
		label: row.label,
		email: row.email,
		passwordEnc: row.passwordEnc,
	}))
}

export async function insertEcoflowAppAccount(account: EcoflowAppAccount) {
	await ensureEcoflowAppAccounts()
	await run(
		`insert into ecoflow_app_accounts (id, label, email, password_enc, created_at)
		 values (?, ?, ?, ?, ?)`,
		[account.id, account.label, account.email, account.passwordEnc, Date.now()],
	)
}

export async function deleteEcoflowAppAccount(id: string) {
	await ensureEcoflowAppAccounts()
	const existing = await one<{ id: string }>(
		'select id from ecoflow_app_accounts where id = ?',
		[id],
	)
	if (!existing) return false
	await run('delete from ecoflow_app_accounts where id = ?', [id])
	return true
}

export async function savedEcoflowAppEmails() {
	await ensureEcoflowAppAccounts()
	const rows = await many<{ email: string }>('select email from ecoflow_app_accounts')
	return new Set(rows.map(row => row.email))
}

export async function savedEcoflowAccessKeys() {
	const rows = await many<{ accessKey: string }>(
		'select access_key as "accessKey" from ecoflow_accounts',
	)
	return new Set(rows.map(row => row.accessKey))
}

export async function insertEcoflowAccount(account: SavedEcoflowAccount) {
	await run(
		`insert into ecoflow_accounts (id, label, access_key, secret_enc, created_at)
		 values (?, ?, ?, ?, ?)`,
		[account.id, account.label, account.accessKey, account.secretEnc, Date.now()],
	)
}

export async function deleteEcoflowAccount(id: string) {
	const existing = await one<{ id: string }>(
		'select id from ecoflow_accounts where id = ?',
		[id],
	)
	if (!existing) return false
	await run('delete from device_accounts where account_id = ?', [id])
	await run('delete from ecoflow_accounts where id = ?', [id])
	return true
}

export async function replaceAccountDevices(accountId: string, serials: string[]) {
	const statements: { text: string; params: unknown[] }[] = []
	if (serials.length === 0) {
		statements.push({
			text: 'delete from device_accounts where account_id = ?',
			params: [accountId],
		})
	} else {
		statements.push({
			text: `delete from device_accounts where account_id = ? and sn not in (${serials.map(() => '?').join(', ')})`,
			params: [accountId, ...serials],
		})
	}
	for (const sn of serials) {
		statements.push({
			text: `insert into device_accounts (sn, account_id) values (?, ?)
			 on conflict(sn) do update set account_id = excluded.account_id`,
			params: [sn, accountId],
		})
	}
	await runBatch(statements)
}

export async function accountIdForSerial(sn: string) {
	const row = await one<{ accountId: string }>(
		'select account_id as "accountId" from device_accounts where sn = ?',
		[sn],
	)
	return row?.accountId ?? null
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
	await pruneAuditIfDue()
}

export async function sampleStatus(sn: string) {
	await ensureHistory()
	const row = await one<{ at: unknown; measured: unknown; offline: unknown }>(
		`select (select max(at) from power_samples where sn = d.sn) as at,
		        (select at from device_daily where sn = d.sn and source <> 'manual'
		         order by day desc, at desc limit 1) as measured,
		        p.offline_since as offline
		 from device_accounts d left join device_presence p on p.sn = d.sn
		 where d.sn = ?`,
		[sn],
	)
	return {
		known: Boolean(row),
		offline: row?.offline != null,
		last: asNumber(row?.at),
		measured: asNumber(row?.measured),
	}
}

let historyReady: Promise<void> | undefined

function ensureHistory() {
	historyReady ??= runBatch([
		{
			text: `create table if not exists device_daily (
				sn text not null, day text not null, source text not null,
				at bigint not null, value double precision not null, cycles integer,
				primary key (sn, day, source)
			)`,
			params: [],
		},
		{
			text: `create table if not exists generator_service (
				sn text not null, at bigint not null, user_id text not null,
				motor_minutes bigint not null, interval_hours integer, note text not null,
				primary key (sn, at)
			)`,
			params: [],
		},
	]).catch(error => {
		historyReady = undefined
		throw error
	})
	return historyReady
}

const HISTORY_MS = 200 * 86400000

function dailyStatement(sn: string, reading: DailyReading) {
	return {
		text: `insert into device_daily (sn, day, source, at, value, cycles)
			values (?, ?, ?, ?, ?, ?)
			on conflict(sn, day, source) do update set
				at = excluded.at, value = excluded.value, cycles = excluded.cycles
			where excluded.at >= device_daily.at`,
		params: [sn, reading.day, reading.source, reading.at, reading.value, reading.cycles],
	}
}

export async function saveDailyReading(sn: string, reading: DailyReading) {
	await ensureHistory()
	const { text, params } = dailyStatement(sn, reading)
	await run(text, params)
}

export async function listDailyReadings(sn: string): Promise<DailyReading[]> {
	await ensureHistory()
	const rows = await many<DailyReading>(
		`select day, source, at, value, cycles from device_daily
		 where sn = ? and at >= ? order by day desc,
		 case when source like 'factory-%' then 0 when source = 'soh' then 1
		      when source = 'manual' then 3 else 2 end, at desc`,
		[sn, Date.now() - HISTORY_MS],
	)
	return rows.map(row => ({ ...row, at: Number(row.at), value: Number(row.value) }))
}

export async function saveService(sn: string, userId: string, entry: ServiceEntry) {
	await ensureHistory()
	await run(
		`insert into generator_service (sn, at, user_id, motor_minutes, interval_hours, note)
		 values (?, ?, ?, ?, ?, ?)`,
		[sn, entry.at, userId, entry.motorMinutes, entry.intervalHours, entry.note],
	)
}

export async function listServices(sn: string): Promise<ServiceEntry[]> {
	await ensureHistory()
	const rows = await many<ServiceEntry>(
		`select at, motor_minutes as "motorMinutes", interval_hours as "intervalHours", note
		 from generator_service where sn = ? order by at desc limit 20`,
		[sn],
	)
	return rows.map(row => ({ ...row, at: Number(row.at), motorMinutes: Number(row.motorMinutes) }))
}

export async function insertPowerSample(sample: {
	sn: string
	at: number
	kind: string
	soc: number | null
	wattsIn: number | null
	wattsOut: number | null
	charging: boolean | null
}, reading: DailyReading | null, pruneBefore: number) {
	await ensureHistory()
	const statements: { text: string; params: unknown[] }[] = [
		{ text: 'delete from power_samples where at < ?', params: [pruneBefore] },
		{
			text: 'delete from device_daily where sn = ? and at < ?',
			params: [sample.sn, sample.at - HISTORY_MS],
		},
		{
			text: `insert into power_samples (sn, at, kind, soc, watts_in, watts_out, charging)
			 values (?, ?, ?, ?, ?, ?, ?)`,
			params: [
				sample.sn,
				sample.at,
				sample.kind,
				sample.soc,
				sample.wattsIn,
				sample.wattsOut,
				sample.charging === null ? null : sample.charging ? 1 : 0,
			],
		},
	]
	if (reading) statements.push(dailyStatement(sample.sn, reading))
	await runBatch(statements)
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

export interface RoomRecord {
	id: string
	name: string
}

export async function listRooms(): Promise<RoomRecord[]> {
	return many<RoomRecord>('select id, name from rooms order by created_at, name')
}

export async function roomNameTaken(name: string, exceptId?: string) {
	const rows = await many<{ id: string; name: string }>('select id, name from rooms')
	const needle = name.toLocaleLowerCase('uk')
	return rows.some(
		row => row.id !== exceptId && row.name.toLocaleLowerCase('uk') === needle,
	)
}

export async function createRoom(name: string) {
	const id = randomUUID()
	await run('insert into rooms (id, name, created_at) values (?, ?, ?)', [
		id,
		name,
		Date.now(),
	])
	return { id, name }
}

export async function renameRoom(id: string, name: string) {
	const existing = await one<{ id: string }>('select id from rooms where id = ?', [id])
	if (!existing) return false
	await run('update rooms set name = ? where id = ?', [name, id])
	return true
}

export async function deleteRoom(id: string) {
	const existing = await one<{ id: string }>('select id from rooms where id = ?', [id])
	if (!existing) return false
	await run('delete from room_devices where room_id = ?', [id])
	await run('delete from rooms where id = ?', [id])
	return true
}

export async function roomAssignments() {
	const rows = await many<{ sn: string; roomId: string }>(
		'select sn, room_id as "roomId" from room_devices',
	)
	return new Map(rows.map(row => [row.sn, row.roomId]))
}

export async function assignDeviceRoom(sn: string, roomId: string | null) {
	if (!roomId) {
		await run('delete from room_devices where sn = ?', [sn])
		return
	}
	const room = await one<{ id: string }>('select id from rooms where id = ?', [roomId])
	if (!room) throw new Error('missing-room')
	await run(
		`insert into room_devices (sn, room_id) values (?, ?)
		 on conflict(sn) do update set room_id = excluded.room_id`,
		[sn, roomId],
	)
}

const AUDIT_WEEK_MS = 7 * 24 * 60 * 60 * 1000

export async function pruneAuditIfDue() {
	const row = await one<{ value: string }>(
		'select value from app_meta where key = ?',
		['audit_pruned_at'],
	)
	const last = row ? Number(row.value) : 0
	const now = Date.now()
	if (last && now - last < AUDIT_WEEK_MS) return
	await run('delete from audit_log where at < ?', [now - AUDIT_WEEK_MS])
	await run(
		`insert into app_meta (key, value) values (?, ?)
		 on conflict(key) do update set value = excluded.value`,
		['audit_pruned_at', String(now)],
	)
}

async function ensureUserPrefs() {
	await run(
		`create table if not exists user_prefs (
			user_id text primary key,
			guide_hidden integer not null default 0
		)`,
	)
	if (usesNeon()) {
		await run(
			'alter table user_prefs add column if not exists can_create_rooms integer not null default 0',
		)
		return
	}
	openSqlite()
	await globalForDb.sqliteReady
	const columns = openSqlite().prepare('pragma table_info(user_prefs)').all() as {
		name: string
	}[]
	if (!columns.some(column => column.name === 'can_create_rooms')) {
		await run(
			'alter table user_prefs add column can_create_rooms integer not null default 0',
		)
	}
}

export async function canCreateRooms(userId: string) {
	await ensureUserPrefs()
	const row = await one<{ allowed: number | string }>(
		'select can_create_rooms as allowed from user_prefs where user_id = ?',
		[userId],
	)
	return Number(row?.allowed ?? 0) === 1
}

export async function setCanCreateRooms(userId: string, allowed: boolean) {
	await ensureUserPrefs()
	await run(
		`insert into user_prefs (user_id, guide_hidden, can_create_rooms) values (?, 0, ?)
		 on conflict(user_id) do update set can_create_rooms = excluded.can_create_rooms`,
		[userId, allowed ? 1 : 0],
	)
}

export async function listRoomRights() {
	await ensureUserPrefs()
	const rows = await many<{
		id: string
		name: string
		email: string
		allowed: number | string
	}>(
		`select users.id, users.name, users.email,
		        coalesce(user_prefs.can_create_rooms, 0) as allowed
		 from users
		 left join user_prefs on user_prefs.user_id = users.id
		 where users.role != 'admin' and users.status = 'active'
		 order by users.name`,
	)
	return rows.map(row => ({
		id: row.id,
		name: row.name,
		email: row.email,
		allowed: Number(row.allowed) === 1,
	}))
}

export async function guideHidden(userId: string) {
	await ensureUserPrefs()
	const row = await one<{ guideHidden: number | string }>(
		'select guide_hidden as "guideHidden" from user_prefs where user_id = ?',
		[userId],
	)
	return Number(row?.guideHidden ?? 0) === 1
}

export async function setGuideHidden(userId: string, hidden: boolean) {
	await guideHidden(userId)
	await run(
		`insert into user_prefs (user_id, guide_hidden) values (?, ?)
		 on conflict(user_id) do update set guide_hidden = excluded.guide_hidden`,
		[userId, hidden ? 1 : 0],
	)
}

export async function readMeta(key: string) {
	const row = await one<{ value: string }>(
		'select value from app_meta where key = ?',
		[key],
	)
	return row?.value ?? null
}

export async function writeMeta(key: string, value: string) {
	await run(
		`insert into app_meta (key, value) values (?, ?)
		 on conflict(key) do update set value = excluded.value`,
		[key, value],
	)
}

export async function deviceNameOverrides() {
	const rows = await many<{ sn: string; name: string }>(
		'select sn, name from device_names',
	)
	return new Map(rows.map(row => [row.sn, row.name]))
}

export async function setDeviceName(sn: string, name: string | null) {
	if (!name) {
		await run('delete from device_names where sn = ?', [sn])
		return
	}
	await run(
		`insert into device_names (sn, name) values (?, ?)
		 on conflict(sn) do update set name = excluded.name`,
		[sn, name],
	)
}

export interface RoomRequest {
	id: string
	name: string
	email: string
	createdAt: number
}

export async function createRoomRequest(input: {
	name: string
	userId: string
	email: string
}) {
	const id = randomUUID()
	await run(
		`insert into room_requests (id, name, user_id, email, status, created_at)
		 values (?, ?, ?, ?, 'pending', ?)`,
		[id, input.name, input.userId, input.email, Date.now()],
	)
	return id
}

export async function listPendingRoomRequests(): Promise<RoomRequest[]> {
	const rows = await many<{
		id: string
		name: string
		email: string
		createdAt: number | string
	}>(
		`select id, name, email, created_at as "createdAt"
		 from room_requests where status = 'pending' order by created_at`,
	)
	return rows.map(row => ({
		id: row.id,
		name: row.name,
		email: row.email,
		createdAt: Number(row.createdAt),
	}))
}

export async function pendingRoomRequest(id: string) {
	return one<{ id: string; name: string }>(
		`select id, name from room_requests where id = ? and status = 'pending'`,
		[id],
	)
}

export async function setRoomRequestStatus(
	id: string,
	status: 'approved' | 'rejected',
) {
	await run(
		`update room_requests set status = ? where id = ? and status = 'pending'`,
		[status, id],
	)
}

export async function listPresence() {
	const rows = await many<{
		sn: string
		offlineSince: number | string | null
		previousRoomId: string | null
	}>(
		`select sn, offline_since as "offlineSince", previous_room_id as "previousRoomId"
		 from device_presence`,
	)
	return new Map(
		rows.map(row => [
			row.sn,
			{
				offlineSince: row.offlineSince === null ? null : Number(row.offlineSince),
				previousRoomId: row.previousRoomId,
			},
		]),
	)
}

export async function savePresence(
	sn: string,
	offlineSince: number | null,
	previousRoomId: string | null,
) {
	await savePresenceMany([{ sn, offlineSince, previousRoomId }])
}

export async function savePresenceMany(
	rows: { sn: string; offlineSince: number | null; previousRoomId: string | null }[],
) {
	await runBatch(
		rows.map(row => ({
			text: `insert into device_presence (sn, offline_since, previous_room_id)
			 values (?, ?, ?)
			 on conflict(sn) do update set
			   offline_since = excluded.offline_since,
			   previous_room_id = excluded.previous_room_id`,
			params: [row.sn, row.offlineSince, row.previousRoomId],
		})),
	)
}

export async function assignDeviceRooms(
	rows: { sn: string; roomId: string | null }[],
) {
	await runBatch(
		rows.map(row =>
			row.roomId
				? {
						text: `insert into room_devices (sn, room_id) values (?, ?)
						 on conflict(sn) do update set room_id = excluded.room_id`,
						params: [row.sn, row.roomId],
					}
				: {
						text: 'delete from room_devices where sn = ?',
						params: [row.sn],
					},
		),
	)
}

export async function listAuditPage(page: number, pageSize: number) {
	await pruneAuditIfDue()
	const totalRow = await one<{ count: number | string }>(
		'select count(*) as count from audit_log',
	)
	const total = Number(totalRow?.count ?? 0)
	const pages = Math.max(1, Math.ceil(total / pageSize))
	const safePage = Math.min(Math.max(1, page), pages)
	const rows = await many<AuditEntry>(
		`select id, at, email, action, sn, detail, ok
		 from audit_log order by id desc limit ? offset ?`,
		[pageSize, (safePage - 1) * pageSize],
	)
	return {
		entries: rows.map(row => ({
			...row,
			id: Number(row.id),
			at: Number(row.at),
			ok: Number(row.ok),
		})),
		page: safePage,
		pageSize,
		total,
		pages,
	}
}
