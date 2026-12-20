// Petit serveur local : node serveur.js  ->  http://localhost:8123
const http = require('http'), fs = require('fs'), path = require('path'), root = path.join(__dirname, 'feuillet');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const answer = (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root + path.sep)) { r.writeHead(403); r.end(); return; }
  fs.readFile(f, (e, b) => {
    r.writeHead(e ? 404 : 200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    r.end(e ? 'Introuvable' : b);
  });
};
// Visible sur le Wi-Fi local ; ne sert que le dossier feuillet.
http.createServer(answer).listen(8123, '0.0.0.0', () => console.log('http://localhost:8123'));
// L'iPhone n'ouvre la caméra en direct qu'en https : certificat fait maison, gardé sur ce PC.
const cert = path.join(__dirname, 'certificat');
if (fs.existsSync(path.join(cert, 'cle.pem'))) {
  require('https').createServer({ key: fs.readFileSync(path.join(cert, 'cle.pem')), cert: fs.readFileSync(path.join(cert, 'cert.pem')) }, answer)
    .listen(8443, '0.0.0.0', () => console.log('https://localhost:8443'));
}
