/** Explicit test entry; never imported by the production app. Loopback and fixture credentials only. */
import React, { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { registerRootComponent } from 'expo';
import * as SQLite from 'expo-sqlite';
import { expoDriver } from '@piju/core/store/expo';
import { openDb } from '@piju/core/store/db';
import { migrate } from '@piju/core/store/schema';
import { createTask, completeTask, scheduleTask } from '@piju/core/actions/write';
import { entries } from '@piju/core/store/queue';
import { forgetEverything } from '@piju/core/store/store';
import { sync } from '@piju/core/sync/sync';
import { publicTransport, httpTransport } from '@piju/core/wire/transport';
import { signIn } from '../src/session/signin';
import { loadPairing, savePairing, forgetPairing, type SecureStore } from '../src/session/secure';
import { signOutDevice } from '../src/session/runtime';
import { deviceRandomBytes, keychain } from '../src/ui/platform';

const BASE = 'http://127.0.0.1:8117';
const database = 'piju-device-smoke.db';
const nativeKeys = keychain();
const keys: SecureStore = { get: k => nativeKeys.get(`smoke.${k}`), set: (k,v) => nativeKeys.set(`smoke.${k}`,v), remove: k => nativeKeys.remove(`smoke.${k}`) };
function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }

async function run(say: (message: string) => void) {
  let stage = 'open SQLite';
  const db = openDb(expoDriver(await SQLite.openDatabaseAsync(database)));
  try {
    await migrate(db);
    await db.run('create table if not exists smoke_checkpoint (id integer primary key, payload text not null)');
    const saved = await db.get<{ payload: string }>('select payload from smoke_checkpoint where id = 1');
    if (!saved) {
      stage = 'password sign-in';
      const signed = await signIn(publicTransport({ baseUrl: BASE }), BASE, { email: 'dev@piju.test', password: 'password', deviceName: 'Native smoke fixture' });
      assert(signed.kind === 'signed', 'unexpected second factor');
      stage = 'secure credential persistence';
      await savePairing(keys, signed.pairing);
      const loaded = await loadPairing(keys);
      assert(loaded?.token === signed.pairing.token, 'credential readback mismatch');
      say('PASS password sign-in and native keychain');
      const transport = httpTransport(signed.pairing);
      stage = 'initial authenticated sync';
      await sync(db, transport, { random: deviceRandomBytes });
      const space = await db.get<{ tenant_id: number; id: number }>('select tenant_id, id from spaces order by id limit 1');
      assert(space, 'no fixture board');
      say('PASS authenticated workspace and task sync');
      stage = 'offline writes';
      const title = `Native device smoke ${Date.now()}`;
      const made = await createTask(db, space.tenant_id, { spaceId: space.id, title, due_date: null, due_time: null, duration_minutes: null, priority: null }, undefined, deviceRandomBytes);
      const localId = made.mintedLocalId!;
      await completeTask(db, space.tenant_id, localId);
      await scheduleTask(db, space.tenant_id, localId, { due_date: '2026-09-25', due_time: '10:30', duration_minutes: 30 });
      const queue = await entries(db);
      assert(queue.length === 3, 'three durable commands expected');
      // A real failed native network request, without changing the device's global connectivity.
      let failed = false;
      try { await sync(db, httpTransport({ ...signed.pairing, baseUrl: 'http://127.0.0.1:8118', timeoutMs: 1500 }), { random: deviceRandomBytes }); } catch { failed = true; }
      assert(failed, 'offline endpoint unexpectedly answered');
      assert(JSON.stringify(await entries(db)) === JSON.stringify(queue), 'offline attempt changed queue');
      await db.run('insert into smoke_checkpoint (id,payload) values (1,?)', [JSON.stringify({ tenantId: space.tenant_id, localId, title, queue })]);
      say('PASS offline create, completion and schedule remain queued');
      say('RESTART REQUIRED: terminate and launch this fixture again.');
      return;
    }
    const checkpoint = JSON.parse(saved.payload);
    if (checkpoint.complete) { say('PASS previous run completed. Remove the fixture database to repeat.'); return; }
    stage = 'credential and queue after process restart';
    const pairing = await loadPairing(keys);
    assert(pairing?.baseUrl === BASE, 'persisted local credential missing');
    assert(JSON.stringify(await entries(db)) === JSON.stringify(checkpoint.queue), 'queue changed across restart');
    const local = await db.get<{ completed_at: string; due_time: string }>('select completed_at, due_time from tasks where tenant_id = ? and id = ?', [checkpoint.tenantId, checkpoint.localId]);
    assert(local?.completed_at && local.due_time === '10:30', 'local overlay lost');
    say('PASS keychain, SQLite and queued writes survive process restart');
    stage = 'reconnect and reconciliation';
    const transport = httpTransport(pairing);
    await sync(db, transport, { random: deviceRandomBytes });
    assert((await entries(db)).length === 0, 'queue not drained');
    const matches = await db.all<{ id: number; completed_at: string; due_date: string; due_time: string; duration_minutes: number }>('select * from tasks where tenant_id = ? and title = ?', [checkpoint.tenantId, checkpoint.title]);
    assert(matches.length === 1 && matches[0].id > 0, 'server identity not reconciled exactly once');
    assert(matches[0].completed_at && matches[0].due_date === '2026-09-25' && matches[0].due_time === '10:30' && matches[0].duration_minutes === 30, 'server fields differ');
    await sync(db, transport, { random: deviceRandomBytes });
    assert((await db.all('select id from tasks where title = ?', [checkpoint.title])).length === 1, 'repeat sync duplicated task');
    say('PASS real server reconciliation and repeat sync without duplicates');
    stage = 'sign-out and revocation';
    await signOutDevice(transport, () => forgetEverything(db), () => forgetPairing(keys));
    assert(await loadPairing(keys) === null, 'credential survived sign-out');
    assert((await db.all('select id from tasks')).length === 0 && (await entries(db)).length === 0, 'local data survived sign-out');
    const rejected = await transport({ method: 'GET', path: '/api/v1/workspaces', headers: {} });
    assert(rejected.status === 401, 'revoked token still accepted');
    await db.run('update smoke_checkpoint set payload = ? where id = 1', [JSON.stringify({ complete: true })]);
    say('PASS local erasure, keychain removal and server token revocation');
    say('COMPLETE: authenticated native runtime flow passed.');
  } catch (error) {
    // Never print token-bearing state or raw HTTP response bodies.
    say(`FAIL ${stage}: ${error instanceof Error ? error.name : 'unknown error'}`);
    throw error;
  } finally { await db.close(); }
}
function Smoke() {
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => { void run(line => { console.info(`[mobile-smoke] ${line}`); setLines(was => [...was, line]); }).catch(() => {}); }, []);
  return <ScrollView style={{flex:1,backgroundColor:'#10131a'}} contentContainerStyle={{padding:24,paddingTop:80,gap:20}}><Text style={{color:'white',fontSize:24}}>Authenticated mobile check</Text>{lines.map((line,i)=><Text key={i} selectable style={{color:line.startsWith('FAIL')?'#ff9999':'#a5e5cd',fontSize:16}}>{line}</Text>)}</ScrollView>;
}
registerRootComponent(Smoke);
