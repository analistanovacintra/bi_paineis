const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'paineis-'));
process.env.PASTA = pasta;
process.env.NC_CHAVE = 'chave-teste';
const { servidor } = require('../server');
let base;

function cracha(exp = Math.floor(Date.now() / 1000) + 60, chave = 'chave-teste') {
  const dados = Buffer.from(JSON.stringify({ id: 1, login: 'ana', nome: 'Ana', papel: 'usuario', exp })).toString('base64url');
  return `${dados}.${crypto.createHmac('sha256', chave).update(dados).digest('base64url')}`;
}
const pedir = (p, cab = {}) => fetch(base + p, { headers: { 'x-nc-usuario': cracha(), ...cab } });

before(async () => {
  fs.writeFileSync(path.join(pasta, 'vendas.html'), '<!DOCTYPE html><html><head><title>Vendas - Nova Cintra</title></head><body>v</body></html>');
  fs.writeFileSync(path.join(pasta, 'notas.txt'), 'não é painel');
  fs.writeFileSync(path.join(pasta, '.oculto.html'), 'x');
  fs.mkdirSync(path.join(pasta, 'Financeiro'));
  fs.writeFileSync(path.join(pasta, 'Financeiro', 'dre.html'), '<html><body>sem título</body></html>');
  fs.writeFileSync(path.join(os.tmpdir(), 'fora.html'), 'segredo');
  await new Promise(ok => servidor.listen(0, ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());

test('sem crachá do portal: 401', async () => {
  assert.equal((await fetch(base + '/')).status, 401);
  assert.equal((await fetch(base + '/api/paineis')).status, 401);
  assert.equal((await fetch(base + '/p/vendas.html')).status, 401);
});

test('crachá com assinatura errada ou vencido: 401', async () => {
  assert.equal((await fetch(base + '/', { headers: { 'x-nc-usuario': cracha(undefined, 'outra') } })).status, 401);
  assert.equal((await fetch(base + '/', { headers: { 'x-nc-usuario': cracha(1) } })).status, 401);
});

test('saúde sem login', async () => {
  assert.equal((await fetch(base + '/saude')).status, 200);
});

test('lista os .html da pasta e subpastas, com título', async () => {
  const { paineis } = await (await pedir('/api/paineis')).json();
  assert.deepEqual(paineis.map(p => [p.caminho, p.titulo, p.pasta]), [['vendas.html', 'Vendas', ''], ['Financeiro/dre.html', 'Dre', 'Financeiro']]);
});

test('arquivo novo aparece sem reiniciar', async () => {
  fs.writeFileSync(path.join(pasta, 'metas.html'), '<title>Metas - Nova Cintra</title>');
  const { paineis } = await (await pedir('/api/paineis')).json();
  assert.ok(paineis.some(p => p.caminho === 'metas.html' && p.titulo === 'Metas'));
});

test('serve o painel com gzip, ETag e 304', async () => {
  const r = await pedir('/p/vendas.html');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /<title>Vendas/);
  const etag = r.headers.get('etag');
  assert.ok(etag);
  assert.equal((await pedir('/p/vendas.html', { 'if-none-match': etag })).status, 304);
  const gz = await new Promise(ok => require('http').get(base + '/p/vendas.html', { headers: { 'x-nc-usuario': cracha(), 'accept-encoding': 'gzip' } }, res => {
    const partes = []; res.on('data', d => partes.push(d)); res.on('end', () => ok({ res, corpo: Buffer.concat(partes) }));
  }));
  assert.equal(gz.res.headers['content-encoding'], 'gzip');
  assert.match(zlib.gunzipSync(gz.corpo).toString(), /<title>Vendas/);
  assert.equal((await pedir('/p/Financeiro/dre.html')).status, 200);
});

test('não sai da pasta nem serve outros tipos', async () => {
  for (const p of ['/p/..%2Ffora.html', '/p/%2E%2E/fora.html', '/p/notas.txt', '/p/.oculto.html', '/p/nao-existe.html'])
    assert.equal((await pedir(p)).status, 404, p);
});
