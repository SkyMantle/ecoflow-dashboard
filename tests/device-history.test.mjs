import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyReading, dayOf, ratedCapacityWh, serviceProgress, summarizeHistory } from '../lib/device-history.ts'

function row(day, value, source = 'soh') {
	return { day, at: Date.parse(day), value, source, cycles: null }
}

test('battery health is independent of charge, attached generators and outlets', () => {
	const at = Date.parse('2026-12-23T22:30:00Z')
	assert.equal(dayOf(at), '2026-12-24')
	const quota = {
		'pd.soc': 1,
		'oil_oilStatus_1.motorUseTime': 1000,
		'bms_bmsStatus.soh': 96,
		'bms_bmsStatus.fullCap': 37536,
		'bms_bmsStatus.designCap': 40000,
		'bms_bmsStatus.cycles': 480,
	}
	const reading = dailyReading('R351', quota, at)
	assert.equal(reading.source, 'factory-2048')
	assert.equal(reading.cycles, 480)
	assert.equal(Number(reading.value.toFixed(2)), 93.84)
	assert.equal(dailyReading('R351', { ...quota, 'pd.soc': 95, 'bms_bmsStatus.designCap': 37536 }, at).value, reading.value)
	assert.equal(dailyReading('D3N1', { cmsBattSoc: 96 }, at), null)
	assert.equal(dailyReading('HW52', quota, at), null)
	assert.equal(dailyReading('DG21', quota, at), null)
	assert.equal(dailyReading('R351', { ...quota, 'bms_bmsStatus.fullCap': 0 }, at).value, 96)
	assert.equal(dailyReading('DAEB', { 'bmsMaster.soh': 101 }, at), null)
})

test('rated Wh matches the battery variant and historical sources remain separate', () => {
	const at = Date.parse('2026-12-24')
	const delta = { 'bmsMaster.fullCap': 30000, 'bmsMaster.designCap': 40000 }
	const big = dailyReading('DAEB', delta, at)
	const small = dailyReading('DDEB', { ...delta, 'bmsMaster.designCap': 32000 }, at)
	assert.equal(ratedCapacityWh('D3N1'), 2048)
	assert.equal(ratedCapacityWh('DAEB', big.source), 2016)
	assert.equal(ratedCapacityWh('DDEB', small.source), 1612)
	assert.equal(big.value, 75)
	assert.equal(Number(small.value.toFixed(2)), 93.8)
	assert.equal(ratedCapacityWh('DAEB'), null)
	assert.equal(ratedCapacityWh('unknown'), null)
	assert.equal(dailyReading('DAEB', { 'bmsMaster.fullCap': 30000 }, at), null)
	assert.equal(dailyReading('R351', { 'bms_bmsStatus.fullCap': 40100 }, at).value, 100)
	assert.deepEqual(summarizeHistory([big, row('2026-12-17', 96), row('2026-11-24', 76, big.source)]).periods, [null, 1, null])
})

test('calendar periods clamp to month end; no fabricated baseline or mixed sources', () => {
	const rows = [
		row('2024-03-31', 96),
		row('2024-03-24', 96),
		row('2024-02-29', 97.5),
		row('2023-09-30', 99),
	]
	assert.deepEqual(summarizeHistory(rows).periods, [0, 1.5, 3])
	assert.deepEqual(summarizeHistory([rows[0], row('2024-03-24', 97, 'manual')]).periods, [null, null, null])
	assert.equal(summarizeHistory([]), null)
	assert.equal(summarizeHistory([rows[0], row('2024-03-24', 95)]).periods[0], -1)
})

test('use motor minutes rather than fuel or wattage; ignore counter resets', () => {
	const at = Date.parse('2026-12-24')
	const current = dailyReading('DG21', { 'pd.motorUseTime': 62323, 'pd.oilVal': 60 }, at)
	assert.equal(current.value, 62323)
	const week = row('2026-12-17', 62143, 'motor')
	assert.deepEqual(summarizeHistory([current, week]).periods, [180, null, null])
	assert.equal(summarizeHistory([current, row('2026-12-21', 63000, 'motor'), week]).periods[0], null)
	assert.equal(dailyReading('DGEB', { 'pd.motorUseTime': 0 }, at).value, 0)
	const last = { motorMinutes: 62143, intervalHours: 3 }
	assert.deepEqual(serviceProgress(62323, last), { elapsed: 180, remaining: 0 })
	assert.equal(serviceProgress(62324, last).remaining, -1)
	assert.equal(serviceProgress(0, last), null)
	assert.equal(serviceProgress(62323, { ...last, intervalHours: null }).remaining, null)
})
