// bi-paineis — mostra pelo portal nc-acesso os painéis HTML de uma pasta do servidor.
// A pasta é lida a cada pedido: arquivo novo aparece sem reiniciar nada. Sem dependências (Node 18+).
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const PASTA = path.resolve(process.env.PASTA || '/paineis');
const PORT = Number(process.env.PORT || 3050);
const EXTENSOES = new Set(['.html', '.htm']);
const PROFUNDIDADE = 3; // subpastas lidas abaixo da pasta principal

// Crachá do portal (docs/integracao-apps.md do nc-acesso): base64url(JSON).base64url(HMAC-SHA256(NC_CHAVE))
function usuarioDoPortal(req) {
  const chave = process.env.NC_CHAVE;
  const [dados, assinatura] = String(req.headers['x-nc-usuario'] || '').split('.');
  if (!chave || !dados || !assinatura) return null;
  const esperada = crypto.createHmac('sha256', chave).update(dados).digest('base64url');
  if (assinatura.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(assinatura), Buffer.from(esperada))) return null;
  try {
    const u = JSON.parse(Buffer.from(dados, 'base64url').toString());
    return u.exp >= Date.now() / 1000 ? u : null;
  } catch { return null; }
}

// Título do painel: <title> do começo do arquivo, sem o " - Nova Cintra"; sem título, o nome do arquivo
async function titulo(arquivo) {
  let fd;
  try {
    fd = await fsp.open(arquivo, 'r');
    const { buffer, bytesRead } = await fd.read(Buffer.alloc(4096), 0, 4096, 0);
    const m = buffer.toString('utf8', 0, bytesRead).match(/<title>([^<]*)<\/title>/i);
    if (m && m[1].trim()) return m[1].trim().replace(/\s*[-–|]\s*Nova Cintra\s*$/i, '');
  } catch { /* arquivo sendo gravado: usa o nome */ } finally { await fd?.close(); }
  const nome = path.basename(arquivo).replace(/\.html?$/i, '');
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

async function listar(dir = PASTA, nivel = 0) {
  let itens;
  try { itens = await fsp.readdir(dir, { withFileTypes: true }); } catch { return []; }
  const saida = [];
  for (const it of itens) {
    if (it.name.startsWith('.') || it.name.startsWith('~')) continue;
    const completo = path.join(dir, it.name);
    if (it.isDirectory() && nivel < PROFUNDIDADE) saida.push(...await listar(completo, nivel + 1));
    else if (it.isFile() && EXTENSOES.has(path.extname(it.name).toLowerCase())) {
      const st = await fsp.stat(completo).catch(() => null);
      if (!st) continue;
      const caminho = path.relative(PASTA, completo).split(path.sep).join('/');
      saida.push({ caminho, titulo: await titulo(completo), pasta: path.posix.dirname(caminho).replace(/^\.$/, ''), alterado: st.mtime.toISOString(), tamanho: st.size });
    }
  }
  return saida.sort((a, b) => a.pasta.localeCompare(b.pasta, 'pt-BR') || a.titulo.localeCompare(b.titulo, 'pt-BR'));
}

// Caminho pedido → arquivo dentro da PASTA (nada fora dela, só .html)
function resolver(rel) {
  let dec;
  try { dec = decodeURIComponent(rel); } catch { return null; }
  if (dec.includes('\0')) return null;
  const alvo = path.resolve(PASTA, dec);
  if (!alvo.startsWith(PASTA + path.sep)) return null;
  if (!EXTENSOES.has(path.extname(alvo).toLowerCase())) return null;
  if (path.relative(PASTA, alvo).split(path.sep).some(p => p.startsWith('.'))) return null;
  return alvo;
}

// Os painéis têm 5–10 MB e comprimem bem: gzip guardado em memória até o arquivo mudar
const gzips = new Map();
async function comprimido(arquivo, etag) {
  const c = gzips.get(arquivo);
  if (c && c.etag === etag) return c.dados;
  const dados = await new Promise((ok, erro) => zlib.gzip(fs.readFileSync(arquivo), { level: 6 }, (e, r) => e ? erro(e) : ok(r)));
  gzips.set(arquivo, { etag, dados });
  return dados;
}

async function servirPainel(req, res, rel) {
  const arquivo = resolver(rel);
  const st = arquivo && await fsp.stat(arquivo).catch(() => null);
  if (!st?.isFile()) return enviar(res, 404, 'Painel não encontrado.');
  const etag = `"${st.mtimeMs.toString(36)}-${st.size.toString(36)}"`;
  const cab = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ETag: etag, 'Last-Modified': st.mtime.toUTCString(), Vary: 'Accept-Encoding' };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, cab); return res.end(); }
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    const dados = await comprimido(arquivo, etag);
    res.writeHead(200, { ...cab, 'Content-Encoding': 'gzip', 'Content-Length': dados.length });
    return res.end(req.method === 'HEAD' ? undefined : dados);
  }
  res.writeHead(200, { ...cab, 'Content-Length': st.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(arquivo).pipe(res);
}

function enviar(res, status, corpo, tipo = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': tipo, 'Cache-Control': 'no-store' });
  res.end(typeof corpo === 'string' ? corpo : JSON.stringify(corpo));
}

const INDEX = path.join(__dirname, 'publico', 'index.html');

const servidor = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/saude') return enviar(res, 200, 'ok');
    if (req.method !== 'GET' && req.method !== 'HEAD') return enviar(res, 405, 'Método não permitido.');
    const usuario = usuarioDoPortal(req);
    if (!usuario) {
      if (url.pathname.startsWith('/api/')) return enviar(res, 401, { erro: 'Abra pelo portal.' }, 'application/json');
      return enviar(res, 401, 'Abra os painéis pelo portal Nova Cintra.');
    }
    if (url.pathname === '/') return enviar(res, 200, fs.readFileSync(INDEX, 'utf8'), 'text/html; charset=utf-8');
    if (url.pathname === '/api/paineis') return enviar(res, 200, { usuario: usuario.nome, paineis: await listar() }, 'application/json');
    if (url.pathname.startsWith('/p/')) return await servirPainel(req, res, url.pathname.slice(3));
    enviar(res, 404, 'Não encontrado.');
  } catch (e) {
    console.error(e);
    if (!res.headersSent) enviar(res, 500, 'Erro interno.');
    else res.destroy();
  }
});

if (require.main === module) {
  if (!process.env.NC_CHAVE) console.warn('NC_CHAVE vazia: nenhum pedido vai passar. Copie a chave do cadastro no nc-acesso.');
  servidor.listen(PORT, () => console.log(`bi-paineis na porta ${PORT}, lendo ${PASTA}`));
}

module.exports = { servidor, listar, resolver };
