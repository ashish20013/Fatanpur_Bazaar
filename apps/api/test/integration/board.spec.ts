import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { addDays, type BoardPost, type BoardRights, type ChatView } from '@fb/shared-types';
import { BoardService } from '../../src/modules/board/board.service';
import { ChatService } from '../../src/modules/chat/chat.service';
import { UsersService } from '../../src/modules/users/users.service';
import { istDate } from '../../src/common/utils/time';
import { createTestApp, del, get, patch, post, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, createVillage, grantPermission, issueToken, setSetting, type FixtureUser } from '../helpers/fixtures';

/** C273 — the notice board: fertiliser news, schemes, jobs, lawyers, land. */
describe('notice board', () => {
  let t: TestApp;
  const today = istDate();
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  const set = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    for (const f of ['farm_news', 'schemes', 'jobs', 'lawyers', 'land', 'support_chat']) await set(`feature_${f}_enabled`, '1');
  });
  const who = async (u: FixtureUser): Promise<string> => (await issueToken(t.app, u)).accessToken;
  const person = async (name = 'राम कुमार'): Promise<{ id: number; token: string }> => {
    const u = await createCustomer(t.db, { name });
    return { id: u.id, token: await who(u) };
  };
  const khad = (o = {}) => ({ part: 'UREA', title: 'साधन सहकारी समिति गुरा', body: 'सुबह 9 बजे से, आधार साथ लाएँ', villageText: 'गुरा', ...o });
  const job = (o = {}) => ({ part: 'GOVT', topic: 'P12', title: 'पुलिस सिपाही भर्ती 2027', org: 'उत्तर प्रदेश पुलिस भर्ती बोर्ड', body: 'कुल 1000 पद, ऑनलाइन आवेदन', lastDate: addDays(today, 20), linkUrl: 'https://uppbpb.gov.in/', ...o });
  const lawyer = (o = {}) => ({ title: 'अनिल मिश्रा', enrolNo: 'UP1234/2010', council: 'बार काउंसिल ऑफ़ उत्तर प्रदेश', court: 'ज़िला न्यायालय प्रतापगढ़', district: 'प्रतापगढ़', tehsil: 'रानीगंज', qualification: 'B.Com, LL.B', practice: 'ज़मीन, परिवार', ...o });
  const land = (o = {}) => ({ part: 'KHET', title: 'सड़क से लगा 2 बीघा खेत', villageText: 'नाथका पूरा', area: 2, unit: 'BIGHA', price: 1500000, ...o });
  const stand = async (p: { token: string }, accuracyM = 12): Promise<number> => (await post<{ fixId: number }>(t, '/location/fixes', { token: p.token, body: { lat: 25.7441234, lng: 81.9571234, accuracyM, capturedAt: Date.now(), platform: 'ANDROID', purpose: 'OTHER' } })).body.data!.fixId;
  const send = async (path: string, field: string, buf: Buffer, token: string, extra: Record<string, string> = {}): Promise<{ status: number; body: { data?: BoardPost } }> => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(extra)) fd.append(k, v);
    fd.append(field, new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), 'p.jpg');
    const r = await fetch(`${t.baseUrl}/v1${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd });
    return { status: r.status, body: (await r.json()) as never };
  };
  /** grain in every pixel: the worst photo there is for a small file */
  const noisy = (w: number, h: number): Promise<Buffer> => sharp(Buffer.from(Array.from({ length: w * h * 3 }, (_, i) => (i * 7919 + ((i * i) % 251)) % 256)), { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
  const list = async (kind: string, q = ''): Promise<BoardPost[]> => (await get<BoardPost[]>(t, `/board/${kind}${q}`)).body.data!;

  test('fertiliser: seen at once by everybody, newest first; "still there" counts one word per person; no number, no link', async () => {
    const v = await createVillage(t.db);
    const [a, b, c] = [await person(), await person(), await person()];
    assert.equal((await post(t, '/board/khad', { body: khad() })).status, 401, 'reading is open, writing is not');
    const first = (await post<BoardPost>(t, '/board/khad', { token: a.token, body: khad({ villageId: v.id }) })).body.data!;
    await post(t, '/board/khad', { token: b.token, body: khad({ part: 'DAP', title: 'दूसरा गोदाम' }) });
    const all = await list('khad');
    assert.deepEqual(all.map((x) => x.part), ['DAP', 'UREA']);
    assert.equal(all[1]!.by, 'राम', 'first name only');
    assert.equal(all[1]!.expiresAt, addDays(today, 30));
    assert.equal(all[1]!.own, undefined);
    assert.equal((await list('khad', '?part=UREA')).length, 1);
    assert.equal((await list('khad', `?villageId=${v.id}`)).length, 1);

    await post(t, `/board/posts/${first.id}/vote`, { token: b.token, body: { stillThere: true } });
    await post(t, `/board/posts/${first.id}/vote`, { token: c.token, body: { stillThere: true } });
    const after = (await post<BoardPost>(t, `/board/posts/${first.id}/vote`, { token: b.token, body: { stillThere: false } })).body.data!;
    assert.deepEqual([after.votes!.yes, after.votes!.no, after.votes!.mine], [1, 1, false]);
    assert.equal((await get<BoardPost[]>(t, '/board/khad', { token: b.token })).body.data!.find((x) => x.id === first.id)!.votes!.mine, false, 'his own word is shown to him');
    assert.equal((await get<BoardPost>(t, `/board/posts/${first.id}`, { token: a.token })).body.data!.own!.status, 'LIVE', 'the writer opens it to edit');
    assert.equal((await get<BoardPost>(t, `/board/posts/${first.id}`, { token: b.token })).body.data!.own, undefined);

    for (const body of [khad({ body: 'फ़ोन 98765 43210' }), khad({ title: 'संपर्क ९८७६५४३२१०' }), khad({ body: 'www.sasta-khad.com देखें' }), khad({ title: '<b>खाद</b>' }), khad({ villageText: null })]) {
      assert.equal(Math.floor((await post(t, '/board/khad', { token: a.token, body })).status / 100), 4, JSON.stringify(body));
    }
    assert.equal((await post(t, '/board/khad', { token: a.token, body: { ...khad(), status: 'LIVE', createdBy: 1 } })).status, 400, 'no field of ours may be sent');
  });

  test('three posts a day; removing one does not give a new turn; nobody touches another man’s post', async () => {
    const [a, b] = [await person(), await person()];
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) ids.push((await post<BoardPost>(t, '/board/khad', { token: a.token, body: khad() })).body.data!.id);
    assert.equal((await post(t, '/board/khad', { token: a.token, body: khad() })).status, 409);
    assert.equal((await del(t, `/board/posts/${ids[0]}`, { token: b.token })).status, 404);
    assert.equal((await patch(t, `/board/posts/${ids[0]}`, { token: b.token, body: khad() })).status, 404);
    assert.equal((await del(t, `/board/posts/${ids[0]}`, { token: a.token })).status, 200);
    assert.equal((await post(t, '/board/khad', { token: a.token, body: khad() })).status, 409);
    assert.equal((await patch<BoardPost>(t, `/board/posts/${ids[1]}`, { token: a.token, body: khad({ title: 'नया नाम' }) })).body.data!.title, 'नया नाम');
  });

  test('"wrong": the same person counts once, the third hides it, the admin brings it back and those three cannot hide it again', async () => {
    const writer = await person();
    const p = (await post<BoardPost>(t, '/board/khad', { token: writer.token, body: khad() })).body.data!;
    assert.equal((await post(t, `/board/posts/${p.id}/report`, { token: writer.token })).status, 409, 'not one’s own');
    const three = [await person(), await person(), await person()];
    for (let i = 0; i < 4; i++) await post(t, `/board/posts/${p.id}/report`, { token: three[0]!.token });
    assert.equal((await list('khad')).length, 1);
    await post(t, `/board/posts/${p.id}/report`, { token: three[1]!.token });
    assert.deepEqual((await post(t, `/board/posts/${p.id}/report`, { token: three[2]!.token })).body.data, { ok: true, hidden: true });
    assert.equal((await list('khad')).length, 0);
    assert.equal((await get(t, `/board/posts/${p.id}`)).status, 404);
    assert.equal((await get<BoardPost[]>(t, '/board/mine', { token: writer.token })).body.data![0]!.own!.status, 'PENDING');
    await patch(t, `/board/posts/${p.id}`, { token: writer.token, body: khad({ body: 'अब ठीक है' }) });
    assert.equal((await list('khad')).length, 0, 'an edit does not lift it');

    const admin = await who(await createStaff(t.db, 'ADMIN'));
    const waiting = (await get<(BoardPost & { phone: string })[]>(t, '/admin/board', { token: admin })).body.data!;
    assert.deepEqual([waiting.length, waiting[0]!.own!.reports, waiting[0]!.own!.reason], [1, 3, 'REPORTED']);
    assert.equal((await post(t, `/admin/board/${p.id}/approve`, { token: admin, body: {} })).status, 200);
    for (const x of three) await post(t, `/board/posts/${p.id}/report`, { token: x.token });
    assert.equal((await list('khad')).length, 1);
    assert.ok(await t.db('notifications').where({ user_id: writer.id, type: 'board.decided' }).first());
  });

  test('schemes and jobs: only an admin, a registered CSC centre or an approved person; his papers first; stopping him stops him', async () => {
    const c = await person('सीता देवी');
    assert.equal((await post(t, '/board/naukri', { token: c.token, body: job() })).status, 403);
    assert.equal((await post(t, '/board/poster', { token: c.token, body: { kind: 'CSC', name: 'गुरा जन सेवा केंद्र', villageText: 'गुरा' } })).status, 400, 'a CSC gives its ID');
    assert.equal((await post(t, '/board/poster', { token: c.token, body: { kind: 'CSC', name: 'गुरा जन सेवा केंद्र', centreNo: '123456789012', villageText: 'गुरा', status: 'APPROVED' } })).status, 400);
    assert.equal((await post(t, '/board/poster', { token: c.token, body: { kind: 'CSC', name: 'गुरा जन सेवा केंद्र', centreNo: '123456789012', villageText: 'गुरा' } })).status, 201);
    assert.equal((await post(t, '/board/naukri', { token: c.token, body: job() })).status, 403, 'still waiting');

    const admin = await who(await createStaff(t.db, 'ADMIN'));
    const [row] = (await get<{ id: number; userId: number }[]>(t, '/admin/board/posters', { token: admin })).body.data!;
    assert.equal((await post(t, `/admin/board/posters/${row!.id}/approve`, { token: admin, body: {} })).status, 422, 'papers first');
    const img = await noisy(700, 700);
    for (const [kind, docNo] of [['CSC_ID', '123456789012'], ['AADHAAR', '4321']] as const) assert.equal((await send('/partners/documents', 'file', img, c.token, { kind, docNo })).status, 201);
    await t.db('kyc_documents').insert({ user_id: c.id, kind: 'BANK_PROOF', doc_no: 'X', file_path: 'private/x.jpg', file_mime: 'image/jpeg', file_size: 1 });
    const papers = (await get<{ id: number }[]>(t, `/admin/board/papers/${c.id}`, { token: admin })).body.data!;
    assert.equal(papers.length, 2, 'his bank paper is not for the notice board');
    for (const p of papers) assert.equal((await post(t, `/admin/board/papers/${c.id}/${p.id}/review`, { token: admin, body: { status: 'ACCEPTED' } })).status, 200);
    assert.equal((await post(t, `/admin/board/posters/${row!.id}/approve`, { token: admin, body: {} })).status, 200);
    assert.deepEqual((await get<BoardRights>(t, '/board/rights', { token: c.token })).body.data!.canPost.sort(), ['JOB', 'KHAD', 'LAND', 'LAWYER', 'SCHEME']);

    const j = (await post<BoardPost>(t, '/board/naukri', { token: c.token, body: job() })).body.data!;
    assert.equal((await list('naukri'))[0]!.by, 'गुरा जन सेवा केंद्र');
    assert.equal((await post(t, '/board/yojana', { token: admin, body: { part: 'STATE', topic: 'KISAN', title: 'किसान पंजीकरण', body: 'खाद और बीज पर छूट', linkUrl: 'https://upagriculture.up.gov.in/' } })).status, 201);
    assert.equal((await list('yojana', '?part=CENTRAL')).length, 0);

    assert.equal((await post(t, `/admin/board/posters/${row!.id}/stop`, { token: admin, body: { reason: 'ग़लत भर्ती डाली' } })).status, 200);
    assert.equal((await post(t, '/board/naukri', { token: c.token, body: job() })).status, 403);
    assert.equal((await patch(t, `/board/posts/${j.id}`, { token: c.token, body: job() })).status, 403);
    assert.equal((await post(t, '/board/poster', { token: c.token, body: { kind: 'OTHER', name: 'फिर से', villageText: 'गुरा' } })).status, 409, 'he cannot ask himself back in');
  });

  test('the admin’s key to papers opens board papers only', async () => {
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    const c = await person();
    assert.equal((await get(t, '/admin/board', { token: await who(admin) })).status, 403, 'without the owner’s grant');
    await grantPermission(t.db, admin.id, 'board.manage', true, admin.id);
    t.cache.delPrefix('');
    const at = await who(admin);
    const r = await get(t, '/admin/board', { token: at });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await get(t, `/admin/board/papers/${c.id}`, { token: at })).status, 404);
    assert.equal((await get(t, '/admin/board', { token: c.token })).status, 403);
  });

  test('a job: official link only, dates in order, exam, admit card and result added later; it goes 30 days after the result', async () => {
    const admin = await who(await createStaff(t.db, 'ADMIN'));
    for (const o of [{ linkUrl: null }, { linkUrl: 'http://uppbpb.gov.in/' }, { linkUrl: 'https://uppbpb.gov.in.evil.example/' }, { linkUrl: 'javascript:alert(1)' }, { examDate: addDays(today, 5) }, { lastDate: null }, { lastDate: '2027-02-31' }]) {
      assert.equal(Math.floor((await post(t, '/board/naukri', { token: admin, body: job(o) })).status / 100), 4, JSON.stringify(o));
    }
    const j = (await post<BoardPost>(t, '/board/naukri', { token: admin, body: job() })).body.data!;
    assert.equal(j.stage, 'OPEN');
    const full = job({ lastDate: addDays(today, -60), examDate: addDays(today, -40), admitDate: addDays(today, -50), admitUrl: 'https://uppbpb.gov.in/admit', resultDate: today, resultUrl: 'https://uppbpb.gov.in/result' });
    const done = (await patch<BoardPost>(t, `/board/posts/${j.id}`, { token: admin, body: full })).body.data!;
    assert.deepEqual([done.stage, done.expiresAt], ['RESULT', addDays(today, 30)]);
    assert.equal((await list('naukri', '?stage=RESULT')).length, 1);
    assert.equal((await list('naukri', '?stage=OPEN')).length, 0);
    assert.equal((await post<BoardPost>(t, '/board/naukri', { token: admin, body: job({ part: 'PRIVATE', linkUrl: null }) })).body.data!.expiresAt, addDays(today, 50));
  });

  test('a lawyer: only what the Bar Council allows, never seen before the admin has checked, and checked again after a change', async () => {
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { name: 'अनिल मिश्रा' });
    const [a, b] = [{ id: rider.id, token: await who(rider) }, await person()];
    assert.equal((await post(t, '/board/vakil', { token: a.token, body: { ...lawyer(), body: 'सबसे अच्छे वकील', price: 500 } })).status, 400);
    const l = (await post<BoardPost>(t, '/board/vakil', { token: a.token, body: lawyer() })).body.data!;
    assert.equal(l.own!.status, 'PENDING');
    assert.equal((await list('vakil')).length, 0);
    assert.equal((await get(t, `/board/posts/${l.id}`)).status, 404);
    assert.equal((await post(t, '/board/vakil', { token: a.token, body: lawyer({ enrolNo: 'UP9999/2011' }) })).status, 409, 'one entry each');
    assert.equal((await post(t, '/board/vakil', { token: b.token, body: lawyer({ enrolNo: 'up-1234/2010' }) })).status, 409, 'somebody else’s number');

    const admin = await who(await createStaff(t.db, 'ADMIN'));
    assert.equal((await post(t, `/admin/board/${l.id}/approve`, { token: admin, body: {} })).status, 422, 'the card first');
    assert.equal((await send('/partners/documents', 'file', await noisy(700, 700), a.token, { kind: 'BAR_ID', docNo: 'UP1234/2010' })).status, 201, 'a rider may be a lawyer too');
    const [card] = (await get<{ id: number }[]>(t, `/admin/board/papers/${a.id}`, { token: admin })).body.data!;
    await post(t, `/admin/board/papers/${a.id}/${card!.id}/review`, { token: admin, body: { status: 'ACCEPTED' } });
    assert.equal((await post(t, `/admin/board/${l.id}/approve`, { token: admin, body: {} })).status, 200);
    const [seen] = await list('vakil', `?q=${encodeURIComponent('रानीगंज')}`);
    assert.equal(seen!.lawyer!.enrolNo, 'UP1234/2010');
    assert.equal(seen!.by, null);
    assert.equal((await post(t, `/board/posts/${l.id}/report`, { token: b.token })).status, 404, 'a rival has no button');
    await patch(t, `/board/posts/${l.id}`, { token: a.token, body: lawyer({ court: 'उच्च न्यायालय' }) });
    assert.equal((await list('vakil')).length, 0);
  });

  test('land: only with a good reading of his own phone from the last minutes, and the place is that reading', async () => {
    const [a, b] = [await person(), await person()];
    assert.equal((await post(t, '/board/zameen', { token: a.token, body: land() })).status, 400, 'no reading');
    assert.equal((await post(t, '/board/zameen', { token: a.token, body: land({ deviceFixId: await stand(b) }) })).status, 422, 'somebody else’s');
    assert.equal((await post(t, '/board/zameen', { token: a.token, body: land({ deviceFixId: await stand(a, 300) }) })).status, 422, 'too rough');
    const old = await stand(a);
    await t.db('location_fixes').where({ id: old }).update({ created_at: t.db.raw('NOW() - INTERVAL 20 MINUTE') });
    assert.equal((await post(t, '/board/zameen', { token: a.token, body: land({ deviceFixId: old }) })).status, 422, 'from this morning');
    assert.equal((await post(t, '/board/zameen', { token: a.token, body: { ...land({ deviceFixId: await stand(a) }), lat: 26, lng: 82 } })).status, 400, 'a typed place is refused');
    const l = (await post<BoardPost>(t, '/board/zameen', { token: a.token, body: land({ deviceFixId: await stand(a) }) })).body.data!;
    assert.deepEqual([l.land!.lat, l.land!.lng, l.land!.accuracyM, l.expiresAt], [25.7441234, 81.9571234, 12, null]);
    const [seen] = await list('zameen');
    assert.equal(seen!.land!.price, 1500000);
    const moved = (await patch<BoardPost>(t, `/board/posts/${l.id}`, { token: a.token, body: land({ price: null }) })).body.data!;
    assert.deepEqual([moved.land!.price, moved.land!.lat], [null, 25.7441234]);
  });

  test('land chat: buyer and seller only, first names, no calls, no clock; it closes when the land is gone', async () => {
    const [seller, buyer, other] = [await person('राम यादव'), await person('श्याम लाल'), await person()];
    const l = (await post<BoardPost>(t, '/board/zameen', { token: seller.token, body: land({ deviceFixId: await stand(seller) }) })).body.data!;
    assert.equal((await post(t, `/chats/land/${l.id}`, { token: seller.token })).status, 409);
    const c = (await post<ChatView>(t, `/chats/land/${l.id}`, { token: buyer.token })).body.data!;
    assert.deepEqual([c.peerName, c.canSend, c.canCall], ['राम · सड़क से लगा 2 बीघा खेत', true, false]);
    assert.equal((await post(t, `/chats/${c.id}/messages`, { token: buyer.token, body: { body: 'दाम कुछ कम होगा?' } })).status, 201);
    const back = (await get<ChatView>(t, `/chats/${c.id}`, { token: seller.token })).body.data!;
    assert.equal(back.peerName.startsWith('श्याम · '), true);
    assert.equal((await post(t, `/chats/${c.id}/messages`, { token: seller.token, body: { body: 'कल आकर देख लें' } })).status, 201);
    assert.equal((await get(t, `/chats/${c.id}`, { token: other.token })).status, 404);
    const n = await t.db('notifications').where({ user_id: seller.id, type: 'chat.new' }).first();
    assert.equal(n.link_url, `/mera/chats/${c.id}`);
    await t.db('conversations').where({ id: c.id }).update({ last_message_at: t.db.raw('NOW() - INTERVAL 2 HOUR') });
    assert.equal(await t.app.get(ChatService).lookAtWaiting(), 0, 'a farmer may answer tomorrow');
    await del(t, `/board/posts/${l.id}`, { token: seller.token });
    const closed = (await get<ChatView>(t, `/chats/${c.id}`, { token: buyer.token })).body.data!;
    assert.deepEqual([closed.canSend, closed.blocked], [false, 'POST_GONE']);
  });

  test('a photo is cut to 600×600 and never weighs more than 20 KB; the file goes with the post', async () => {
    const [a, b] = [await person(), await person()];
    const p = (await post<BoardPost>(t, '/board/khad', { token: a.token, body: khad() })).body.data!;
    assert.equal((await send(`/board/posts/${p.id}/photo`, 'photo', await noisy(300, 300), a.token)).status, 422, 'too small');
    assert.equal((await send(`/board/posts/${p.id}/photo`, 'photo', Buffer.from('<svg onload=alert(1)>'), a.token)).status, 415);
    const big = await noisy(1400, 900);
    assert.equal((await send(`/board/posts/${p.id}/photo`, 'photo', big, b.token)).status, 404);
    const r = await send(`/board/posts/${p.id}/photo`, 'photo', big, a.token);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const file = join(process.env.STORAGE_PATH as string, 'uploads', r.body.data!.photo!.url.replace(/^.*\/uploads\//, ''));
    const meta = await sharp(file).metadata();
    assert.deepEqual([meta.width, meta.height], [600, 600]);
    assert.ok((await stat(file)).size <= 20 * 1024, String((await stat(file)).size));
    await t.db('board_posts').where({ id: p.id }).update({ expires_on: today });
    assert.equal((await list('khad')).length, 0, 'gone on its day, even before the cleaner comes');
    assert.equal(await t.app.get(BoardService).expire(), 1);
    await assert.rejects(stat(file));
    assert.equal(await t.db('board_posts').where({ id: p.id }).first(), undefined);
  });

  test('switched off is gone; a blocked man’s posts are not shown; a closed account takes them along', async () => {
    const a = await person();
    const p = (await post<BoardPost>(t, '/board/khad', { token: a.token, body: khad() })).body.data!;
    await set('feature_farm_news_enabled', '0');
    assert.equal((await get(t, '/board/khad')).status, 404);
    assert.equal((await get(t, `/board/posts/${p.id}`)).status, 404);
    assert.equal((await post(t, '/board/khad', { token: a.token, body: khad() })).status, 404);
    await set('feature_farm_news_enabled', '1');
    await t.db('users').where({ id: a.id }).update({ status: 'DISABLED' });
    assert.equal((await list('khad')).length, 0);
    await t.db('users').where({ id: a.id }).update({ status: 'ACTIVE' });
    assert.equal((await list('khad')).length, 1);
    await t.app.get(UsersService).deleteOwnAccount(a.id, 'test');
    assert.equal(await t.db('board_posts').where({ id: p.id }).first(), undefined);
  });
});
