import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

const rootDir = process.cwd();
const certDir = path.join(rootDir, 'certs');
const keyPath = path.join(certDir, 'localhost.key');
const certPath = path.join(certDir, 'localhost.crt');
const metaPath = path.join(certDir, 'lan-ip.txt');

const lanIp = getLanIp();
fs.mkdirSync(certDir, { recursive: true });

const savedIp = fs.existsSync(metaPath) ? fs.readFileSync(metaPath, 'utf8').trim() : '';
const needsRegen =
  !fs.existsSync(keyPath) || !fs.existsSync(certPath) || savedIp !== lanIp;

if (needsRegen) {
  const san =
    lanIp !== '127.0.0.1'
      ? `DNS:localhost,IP:127.0.0.1,IP:${lanIp}`
      : 'DNS:localhost,IP:127.0.0.1';

  console.log(`Generating self-signed TLS cert for ${san}...`);
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-days',
      '365',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-subj',
      '/CN=localhost',
      '-addext',
      `subjectAltName=${san}`,
    ],
    { stdio: 'inherit' }
  );
  fs.writeFileSync(metaPath, `${lanIp}\n`, 'utf8');
}

console.log('\nGlobal Twin HTTPS dev server starting:');
console.log('  Local:   https://localhost:3000');
console.log(`  Network: https://${lanIp}:3000`);
console.log('  (On your phone, accept the self-signed certificate warning once to enable live camera.)\n');

const child = spawn(
  'npx',
  [
    'next',
    'dev',
    '-H',
    '0.0.0.0',
    '--experimental-https',
    '--experimental-https-key',
    keyPath,
    '--experimental-https-cert',
    certPath,
  ],
  { stdio: 'inherit', shell: process.platform === 'win32' }
);

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
