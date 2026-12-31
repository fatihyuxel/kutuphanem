// Kütüphanem için sır ve kişisel bilgi tarayıcısı.
// Harici bağımlılık kullanmaz. Eşleşen gizli değeri hiçbir zaman yazdırmaz.
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const ALLOWED_BLOCKED_PATHS = new Set([
  'scripts/secret-check.mjs',
  'scripts/secret-check.test.ts',
]);

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'dev-dist']);

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.avif',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.pdf',
  '.mp3',
  '.mp4',
  '.mov',
  '.wav',
  '.ogg',
  '.zip',
  '.gz',
  '.tar',
  '.wasm',
]);

const PERSONAL_EMAIL_PATTERN =
  /^[a-z0-9._%+-]+@(?:gmail|hotmail|outlook|yahoo|icloud|yandex)\.[a-z]+$/i;

const SAFE_EMAIL_SUFFIXES = ['@users.noreply.github.com', '@example.com'];

const CONTENT_RULES = [
  {
    name: 'openai_anthropic_openrouter_key',
    pattern: /\bsk-(?:proj-|ant-|or-)?[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    name: 'google_gemini_api_key',
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    name: 'github_token',
    pattern: /\b(?:gh[pous]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  },
  {
    name: 'aws_access_key',
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
  },
  {
    name: 'slack_token',
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  },
  {
    name: 'stripe_live_key',
    pattern: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/g,
  },
  {
    name: 'huggingface_token',
    pattern: /\bhf_[A-Za-z0-9]{20,}\b/g,
  },
  {
    name: 'groq_key',
    pattern: /\bgsk_[A-Za-z0-9]{20,}\b/g,
  },
  {
    name: 'telegram_bot_token',
    pattern: /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/g,
  },
  {
    name: 'private_key_header',
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  },
  {
    name: 'generic_secret_assignment',
    pattern:
      /\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|password)\s*[:=]\s*['"][^'"\s]{12,}['"]/gi,
  },
  {
    name: 'local_home_path',
    pattern: /(?:\/home\/|\/Users\/|[A-Za-z]:\\Users\\)[a-zA-Z0-9._-]+/g,
  },
  {
    name: 'private_lan_ip',
    pattern: /\b192\.168\.\d{1,3}\.\d{1,3}\b/g,
  },
  {
    name: 'tailscale_ip',
    pattern: /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/g,
  },
  {
    name: 'personal_email',
    pattern:
      /[a-zA-Z0-9._%+-]+@(?:gmail|hotmail|outlook|yahoo|icloud|yandex)\.[a-z]+/gi,
    skip: (value) => !isPersonalEmail(value),
  },
];

/** Kişisel e-posta alan adlarını yakalar. GitHub noreply ve example.com güvenlidir. */
export function isPersonalEmail(email) {
  if (typeof email !== 'string') return false;
  const clean = email.trim().toLowerCase();
  if (!clean) return false;
  if (SAFE_EMAIL_SUFFIXES.some((suffix) => clean.endsWith(suffix))) return false;
  return PERSONAL_EMAIL_PATTERN.test(clean);
}

/** Dosya adı gizli dosya veya kimlik bilgisi kalıbına uyuyor mu? */
export function isBlockedFilePath(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return false;

  const normalized = filePath
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
    .toLowerCase();

  for (const allowed of ALLOWED_BLOCKED_PATHS) {
    if (normalized === allowed || normalized.endsWith(`/${allowed}`)) return false;
  }

  const base = basename(normalized);

  if (base === '.env' || base.startsWith('.env.')) return true;
  if (/\.(?:pem|key|p12|pfx)$/.test(base)) return true;
  if (/^id_(?:rsa|ed25519)/.test(base)) return true;
  if (base.includes('credentials') || base.includes('secret')) return true;

  return false;
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let position = 0; position < index; position += 1) {
    if (text.charCodeAt(position) === 10) line += 1;
  }
  return line;
}

/**
 * Metni sır ve kişisel bilgi kurallarına göre tarar.
 * Sonuç yalnız dosya, satır ve kural adını taşır. Eşleşen değer döndürülmez.
 */
export function scanTextForSecrets(text, filePath = '<input>') {
  const source = typeof text === 'string' ? text : String(text ?? '');
  const violations = [];
  const seen = new Set();

  for (const rule of CONTENT_RULES) {
    const flags = rule.pattern.flags.includes('g')
      ? rule.pattern.flags
      : `${rule.pattern.flags}g`;
    const regex = new RegExp(rule.pattern.source, flags);
    let match;

    while ((match = regex.exec(source)) !== null) {
      const value = match[0];
      if (value.length === 0) {
        regex.lastIndex += 1;
        continue;
      }
      if (rule.skip && rule.skip(value)) continue;

      const line = lineNumberAt(source, match.index);
      const key = `${line}:${rule.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      violations.push({ filePath, line, rule: rule.name });
    }
  }

  return violations.sort((left, right) => left.line - right.line || left.rule.localeCompare(right.rule));
}

function isBinaryExtension(filePath) {
  return BINARY_EXTENSIONS.has(extname(filePath).toLowerCase());
}

function looksBinary(buffer) {
  return buffer.includes(0);
}

function scanBuffer(filePath, buffer, violations) {
  if (isBlockedFilePath(filePath)) {
    violations.push({ filePath, line: 0, rule: 'blocked_file_name' });
  }
  if (isBinaryExtension(filePath) || looksBinary(buffer)) return;
  violations.push(...scanTextForSecrets(buffer.toString('utf8'), filePath));
}

function listProjectFiles() {
  const files = [];

  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = join(directory, entry.name);

      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        visit(fullPath);
      } else if (entry.isFile()) {
        files.push(relative(ROOT, fullPath).split(sep).join('/'));
      }
    }
  };

  visit(ROOT);
  return files.sort();
}

function scanWorkingTree() {
  const violations = [];

  for (const filePath of listProjectFiles()) {
    let buffer;
    try {
      buffer = readFileSync(join(ROOT, filePath));
    } catch {
      // Dosya okunamadı. Taramaya devam et.
      continue;
    }
    scanBuffer(filePath, buffer, violations);
  }

  return { violations, scannedCount: listProjectFiles().length };
}

function isInsideGitRepo() {
  const result = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return result.status === 0 && result.stdout.trim() === 'true';
}

function scanStaged() {
  if (!isInsideGitRepo()) return { violations: [], scannedCount: 0, skipped: true };

  const diff = spawnSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });

  if (diff.status !== 0) {
    return { violations: [], scannedCount: 0, skipped: true };
  }

  const files = diff.stdout.split('\0').filter(Boolean);
  const violations = [];

  for (const filePath of files) {
    if (isBinaryExtension(filePath)) {
      if (isBlockedFilePath(filePath)) {
        violations.push({ filePath, line: 0, rule: 'blocked_file_name' });
      }
      continue;
    }

    const show = spawnSync('git', ['show', `:${filePath}`], {
      cwd: ROOT,
      maxBuffer: 64 * 1024 * 1024,
    });

    if (show.status !== 0 || !show.stdout) {
      if (isBlockedFilePath(filePath)) {
        violations.push({ filePath, line: 0, rule: 'blocked_file_name' });
      }
      continue;
    }

    scanBuffer(filePath, show.stdout, violations);
  }

  return { violations, scannedCount: files.length, skipped: false };
}

function checkAuthorEmail() {
  const result = spawnSync('git', ['config', '--get', 'user.email'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  const email = result.status === 0 ? result.stdout.trim() : '';

  if (!email) {
    return [{ filePath: 'git-author', line: 0, rule: 'author_email_missing' }];
  }
  if (isPersonalEmail(email)) {
    return [{ filePath: 'git-author', line: 0, rule: 'author_personal_email' }];
  }
  return [];
}

function formatViolation(violation) {
  return `${violation.filePath}:${violation.line} — ${violation.rule}`;
}

function main() {
  const args = new Set(process.argv.slice(2));
  const violations = [];
  let scannedCount = 0;
  let stagedSkipped = false;

  if (args.has('--staged')) {
    const staged = scanStaged();
    violations.push(...staged.violations);
    scannedCount += staged.scannedCount;
    stagedSkipped = staged.skipped;
  } else {
    const tree = scanWorkingTree();
    violations.push(...tree.violations);
    scannedCount = tree.scannedCount;
  }

  if (args.has('--check-author')) {
    violations.push(...checkAuthorEmail());
  }

  if (violations.length > 0) {
    for (const violation of violations) console.log(formatViolation(violation));
    console.error(`secret-check: ${violations.length} ihlal bulundu.`);
    process.exitCode = 1;
    return;
  }

  if (stagedSkipped) {
    console.log('secret-check: git deposu değil, sahne taraması atlandı.');
  } else {
    console.log(`secret-check: temiz (${scannedCount} dosya).`);
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (invokedPath && import.meta.url === invokedPath) {
  main();
}
