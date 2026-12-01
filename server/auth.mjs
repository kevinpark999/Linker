import { betterAuth } from 'better-auth';
import { Pool } from 'pg';
import supabaseCA from './supabase-ca.mjs';

export const providers = { google: 'GOOGLE', kakao: 'KAKAO', naver: 'NAVER' };

export function authReady() {
  return Boolean(process.env.DATABASE_URL && process.env.BETTER_AUTH_URL &&
    process.env.BETTER_AUTH_SECRET?.length >= 32);
}

export function availableProviders() {
  return authReady() ? Object.entries(providers).filter(([, name]) =>
    process.env[name + '_CLIENT_ID'] && process.env[name + '_CLIENT_SECRET']).map(([id]) => id) : [];
}

let pool;
export function database() {
  if (!pool) {
    const connection = new URL(process.env.DATABASE_URL);
    let ssl;
    if (/(^|\.)pooler\.supabase\.com$|\.supabase\.co$/.test(connection.hostname)) {
      // pg treats TLS parameters in the URL as overriding the explicit options.
      for (const option of ['ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert']) {
        connection.searchParams.delete(option);
      }
      ssl = { ca: supabaseCA, rejectUnauthorized: true };
    } else if (process.env.BETTER_AUTH_URL.startsWith('https://')) {
      connection.searchParams.set('sslmode', 'verify-full');
    }
    pool = new Pool({ connectionString: connection.href, ssl, max: 2, connectionTimeoutMillis: 4000 });
    pool.on('error', error => console.error('Linker database idle connection', error?.code ?? error?.name));
  }
  return pool;
}

let instance;
export function auth() {
  if (!authReady()) throw new Error('Authentication configuration missing');
  instance ??= betterAuth({
    appName: 'Linker',
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    database: database(),
    socialProviders: Object.fromEntries(availableProviders().map(id => [id, {
      clientId: process.env[providers[id] + '_CLIENT_ID'],
      clientSecret: process.env[providers[id] + '_CLIENT_SECRET']
    }])),
    account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
    session: { expiresIn: 60 * 60 * 24 * 7 },
    advanced: { useSecureCookies: process.env.BETTER_AUTH_URL.startsWith('https://') }
  });
  return instance;
}
