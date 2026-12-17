const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rakbaca-test-'));
process.env.DATA_DIR = dataDir;
process.env.COOKIE_SECURE = 'true';
process.env.RELEASE_SHA = 'a'.repeat(40);
delete process.env.ADMIN_KEY;
const app = require('../server');
const db = require('../database');
let server, url;

before(async () => {
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
});

test('halaman web, health check, dan akses admin', async () => {
    assert.match(await (await fetch(url)).text(), /RakBaca/);
    const health = await fetch(url + '/health');
    assert.equal(health.headers.get('x-rakbaca-revision'), process.env.RELEASE_SHA);
    assert.equal(await health.text(), 'OK');
    assert.equal((await fetch(url + '/api/buku', { method: 'POST' })).status, 403);
});

test('stok, sesi terpisah, pencegahan pinjaman ganda, dan pengembalian', async () => {
    const katalog = await fetch(url + '/api/buku');
    const cookie = katalog.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    const headers = { cookie: cookie.split(';')[0], 'content-type': 'application/json' };
    const [buku] = await katalog.json();
    const pinjam = () => fetch(url + '/api/pinjam', {
        method: 'POST', headers,
        body: JSON.stringify({ buku_id: buku.id, nama_peminjam: 'Rani' })
    });
    const stok = async () => (await (await fetch(url + '/api/buku')).json())[0].tersedia;
    assert.equal((await pinjam()).status, 201);
    assert.equal((await pinjam()).status, 409);
    assert.equal(await stok(), buku.tersedia - 1);
    const daftar = url + '/api/peminjaman';
    const [item] = await (await fetch(daftar, { headers })).json();
    assert.equal(item.nama_peminjam, 'Rani');
    assert.deepEqual(await (await fetch(daftar)).json(), []);
    const kembali = url + '/api/kembali/' + item.id;
    assert.equal((await fetch(kembali, { method: 'PUT' })).status, 404);
    assert.equal((await fetch(kembali, { method: 'PUT', headers })).status, 200);
    assert.equal(await stok(), buku.tersedia);
});
