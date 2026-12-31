import { describe, expect, it } from 'vitest';
import {
  isBlockedFilePath,
  isPersonalEmail,
  scanTextForSecrets,
} from './secret-check.mjs';

// Sentetik değerler parçalardan birleştirilir. Böylece test dosyası kendini yakalamaz.
const concat = (...parts: string[]) => parts.join('');
const joinWith = (separator: string, ...parts: string[]) => parts.join(separator);
const windowsSeparator = String.fromCharCode(92);

describe('scanTextForSecrets', () => {
  it('OpenAI, Anthropic ve OpenRouter anahtarlarını yakalar', () => {
    const body = [
      concat('sk-', 'proj-', 'A1b2C3d4E5f6G7h8I9j0K1l2'),
      concat('sk-', 'ant-', 'api03-Z9y8X7w6V5u4T3s2R1q0P9o8'),
      concat('sk-', 'or-', 'v1-abcdefghijklmnopqrstuvwxyz123456'),
    ].join('\n');

    const violations = scanTextForSecrets(body, 'ornek.ts');
    expect(violations.length).toBe(3);
    expect(violations.every((item) => item.rule === 'openai_anthropic_openrouter_key')).toBe(true);
    expect(violations.map((item) => item.line)).toEqual([1, 2, 3]);
  });

  it('Google, GitHub, AWS, Slack, Stripe, HuggingFace, Groq ve Telegram anahtarlarını yakalar', () => {
    const body = [
      concat('AI', 'za', 'SyA1234567890abcdefghijklmnopqrstuv'),
      concat('gh', 'p_', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4'),
      concat('github', '_pat_', '11ABCDE1234567890_abcdefghijklmnop'),
      concat('AK', 'IA', 'IOSFODNN7EXAMPLE'),
      concat('xo', 'xb-', '1234567890-abcdefghijklmnop'),
      concat('sk', '_live_', '51AbCdEfGhIjKlMnOpQrStUv'),
      concat('hf', '_', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4'),
      concat('gs', 'k_', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4'),
      concat('123456789:', 'AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawX'),
    ].join('\n');

    const violations = scanTextForSecrets(body, 'ornek.ts');
    expect(violations.map((item) => item.rule)).toEqual([
      'google_gemini_api_key',
      'github_token',
      'github_token',
      'aws_access_key',
      'slack_token',
      'stripe_live_key',
      'huggingface_token',
      'groq_key',
      'telegram_bot_token',
    ]);
  });

  it('PEM özel anahtar başlığını ve genel gizli atamasını yakalar', () => {
    const pem = concat('-----BEGIN ', 'RSA PRIVATE KEY-----');
    const assignment = concat('api_', 'key = "', 'superGizliDeger12345', '"');
    const body = `${pem}\n${assignment}`;

    const violations = scanTextForSecrets(body, 'ayar.ts');
    expect(violations.map((item) => item.rule)).toEqual([
      'private_key_header',
      'generic_secret_assignment',
    ]);
    expect(JSON.stringify(violations)).not.toContain('superGizliDeger12345');
  });

  it('Yerel ev dizini yollarını yakalar', () => {
    const linuxPath = joinWith('/', '', 'home', 'alice', 'project', 'src');
    const macPath = joinWith('/', '', 'Users', 'bob', 'Desktop');
    const winPath = joinWith(windowsSeparator, 'C:', 'Users', 'carol', 'Documents');

    expect(scanTextForSecrets(`const a = '${linuxPath}';`, 'a.ts')[0]?.rule).toBe('local_home_path');
    expect(scanTextForSecrets(`const b = '${macPath}';`, 'b.ts')[0]?.rule).toBe('local_home_path');
    expect(scanTextForSecrets(`const c = '${winPath}';`, 'c.ts')[0]?.rule).toBe('local_home_path');
  });

  it('Özel yerel ağ ve Tailscale adreslerini yakalar', () => {
    const lanIp = joinWith('.', '192', '168', '1', '50');
    const tailscaleIp = joinWith('.', '100', '100', '10', '5');

    expect(scanTextForSecrets(`host: ${lanIp}`, 'net.ts')[0]?.rule).toBe('private_lan_ip');
    expect(scanTextForSecrets(`host: ${tailscaleIp}`, 'net.ts')[0]?.rule).toBe('tailscale_ip');
  });

  it('Kişisel e-postayı yakalar, GitHub noreply ve example.com adreslerini bırakır', () => {
    const personal = joinWith('@', 'reader', 'gmail.com');
    const body = [
      `mail: ${personal}`,
      'noreply: 123+user@users.noreply.github.com',
      'demo: someone@example.com',
    ].join('\n');

    const violations = scanTextForSecrets(body, 'iletisim.md');
    expect(violations.length).toBe(1);
    expect(violations[0]?.rule).toBe('personal_email');
    expect(violations[0]?.line).toBe(1);
  });

  it('Temiz kaynak kodunu ve genel bağlantıları işaretlemez', () => {
    const clean = [
      "import { useState } from 'react';",
      "const url = 'https://fatihyuxel.github.io/kutuphanem/';",
      "const author = '202637747+fatihyuxel@users.noreply.github.com';",
      "const gauge = '100.5';",
      "const settings = { password: '' };",
      'const titles = ["Nutuk", "İnce Memed 1"];',
    ].join('\n');

    expect(scanTextForSecrets(clean, 'temiz.ts')).toEqual([]);
  });
});

describe('isPersonalEmail', () => {
  it('kişisel alan adlarını doğru sınıflandırır', () => {
    expect(isPersonalEmail(joinWith('@', 'someone', 'gmail.com'))).toBe(true);
    expect(isPersonalEmail(joinWith('@', 'someone', 'hotmail.com'))).toBe(true);
    expect(isPersonalEmail(joinWith('@', 'someone', 'outlook.com'))).toBe(true);
    expect(isPersonalEmail(joinWith('@', 'someone', 'yandex.com'))).toBe(true);
  });

  it('GitHub noreply, example.com ve boş değeri reddeder', () => {
    expect(isPersonalEmail('123+user@users.noreply.github.com')).toBe(false);
    expect(isPersonalEmail('someone@example.com')).toBe(false);
    expect(isPersonalEmail('')).toBe(false);
    expect(isPersonalEmail('dev@company.dev')).toBe(false);
  });
});

describe('isBlockedFilePath', () => {
  it('gizli dosya ve kimlik bilgisi adlarını engeller', () => {
    expect(isBlockedFilePath('.env')).toBe(true);
    expect(isBlockedFilePath('.env.production')).toBe(true);
    expect(isBlockedFilePath('config/server.pem')).toBe(true);
    expect(isBlockedFilePath('config/server.KEY')).toBe(true);
    expect(isBlockedFilePath('keys/id_rsa')).toBe(true);
    expect(isBlockedFilePath('keys/id_ed25519.pub')).toBe(true);
    expect(isBlockedFilePath('backup/credentials.json')).toBe(true);
    expect(isBlockedFilePath('client_secret.json')).toBe(true);
    expect(isBlockedFilePath('cert.p12')).toBe(true);
  });

  it('tarama betiklerine ve normal dosyalara izin verir', () => {
    expect(isBlockedFilePath('scripts/secret-check.mjs')).toBe(false);
    expect(isBlockedFilePath('scripts/secret-check.test.ts')).toBe(false);
    expect(isBlockedFilePath('src/App.tsx')).toBe(false);
    expect(isBlockedFilePath('docs/screenshot-evening.png')).toBe(false);
  });
});
