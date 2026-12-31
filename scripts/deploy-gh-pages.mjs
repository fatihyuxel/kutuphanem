// Kütüphanem derlemesini gh-pages dalına tek komutla yayınlar.
// Çalışma ağacına dokunmaz. Geçici depo kurar ve işi bitince siler.
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isBlockedFilePath } from './secret-check.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = join(ROOT, 'dist');
const SECRET_CHECK = join(ROOT, 'scripts', 'secret-check.mjs');
const AUTHOR_NAME = 'fatihyuxel';
const AUTHOR_EMAIL = '202637747+fatihyuxel@users.noreply.github.com';

function runGit(args, cwd, { capture = false } = {}) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  if (result.status !== 0) {
    const detail = capture && result.stderr ? `: ${result.stderr.trim()}` : '';
    throw new Error(`git ${args.join(' ')} komutu başarısız${detail}`);
  }
  return result;
}

function listFiles(directory) {
  const files = [];
  const visit = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) visit(fullPath);
      else if (entry.isFile()) files.push(relative(directory, fullPath).split(sep).join('/'));
    }
  };
  visit(directory);
  return files.sort();
}

function isForbiddenDistFile(filePath) {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() ?? '';
  if (isBlockedFilePath(filePath)) return true;
  if (base === '.env' || base.startsWith('.env.')) return true;
  if (/\.(?:key|pem|p12|pfx)$/.test(base)) return true;
  if (lower.includes('secret') || lower.includes('credentials')) return true;
  return false;
}

function verifyDistFilenames() {
  const files = listFiles(DIST_DIR);
  const badFiles = files.filter(isForbiddenDistFile);
  if (badFiles.length > 0) {
    throw new Error(`dist içinde yasak dosya adı bulundu: ${badFiles.join(', ')}`);
  }
}

function readOriginRemote() {
  const result = spawnSync('git', ['config', '--get', 'remote.origin.url'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  const remote = result.status === 0 ? result.stdout.trim() : '';
  if (!remote) {
    throw new Error('remote.origin.url bulunamadı. Önce GitHub deposunu ekle.');
  }
  return remote;
}

function runSecretCheck() {
  const result = spawnSync(process.execPath, [SECRET_CHECK], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    throw new Error('Sır taraması başarısız. Yayın durduruldu.');
  }
}

function main() {
  if (!existsSync(join(DIST_DIR, 'index.html'))) {
    throw new Error('dist/index.html yok. Önce npm run build çalıştır.');
  }

  runSecretCheck();
  verifyDistFilenames();
  const remoteUrl = readOriginRemote();

  const workspace = mkdtempSync(join(tmpdir(), 'kutuphanem-gh-pages-'));
  try {
    const repoDir = join(workspace, 'repo');
    mkdirSync(repoDir);

    for (const entry of readdirSync(DIST_DIR)) {
      cpSync(join(DIST_DIR, entry), join(repoDir, entry), { recursive: true });
    }
    writeFileSync(join(repoDir, '.nojekyll'), '');

    runGit(['init', '-q'], repoDir);
    runGit(['symbolic-ref', 'HEAD', 'refs/heads/gh-pages'], repoDir);
    runGit(['config', 'user.name', AUTHOR_NAME], repoDir);
    runGit(['config', 'user.email', AUTHOR_EMAIL], repoDir);
    runGit(['remote', 'add', 'origin', remoteUrl], repoDir);
    runGit(['add', '-A'], repoDir);
    runGit(
      [
        '-c',
        `user.name=${AUTHOR_NAME}`,
        '-c',
        `user.email=${AUTHOR_EMAIL}`,
        'commit',
        '-q',
        '-m',
        'Kütüphanem yayın derlemesi',
      ],
      repoDir,
    );
    runGit(['push', '--force', 'origin', 'HEAD:refs/heads/gh-pages'], repoDir);

    console.log('Kütüphanem gh-pages dalına yayınlandı.');
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Yayın başarısız oldu.');
  process.exitCode = 1;
}
