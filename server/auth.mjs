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

export function emailAuthReady() {
  return authReady() && Boolean(process.env.RESEND_API_KEY?.trim() && process.env.AUTH_EMAIL_FROM?.trim());
}

async function sendAccountEmail(email, subject, description, url) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.AUTH_EMAIL_FROM, to: [email], subject,
      text: `${description}\n\n${url}\n\n요청하지 않았다면 이 메일을 무시해 주세요.` })
  });
  if (!response.ok) throw new Error(`Linker email delivery failed (${response.status})`);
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
    emailAndPassword: {
      enabled: emailAuthReady(), requireEmailVerification: true, minPasswordLength: 12,
      resetPasswordTokenExpiresIn: 1800, revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, url }) {
        const account = await database().query(`select 1 from public.account
          where "userId" = $1 and "providerId" = 'credential'`, [user.id]);
        if (!user.emailVerified || !account.rowCount) return;
        await sendAccountEmail(user.email, 'Linker 비밀번호 재설정', '아래 링크에서 30분 안에 새 비밀번호를 설정하세요.', url);
      }
    },
    emailVerification: {
      expiresIn: 3600, sendOnSignIn: false, autoSignInAfterVerification: false,
      async sendVerificationEmail({ user, url }) {
        const account = await database().query(`select 1 from public.account
          where "userId" = $1 and "providerId" = 'credential'`, [user.id]);
        if (!account.rowCount) return;
        await sendAccountEmail(user.email, 'Linker 이메일 주소 확인', '아래 링크에서 1시간 안에 가입을 확인하세요.', url);
      }
    },
    account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
    session: { expiresIn: 60 * 60 * 24 * 7 },
    advanced: { useSecureCookies: process.env.BETTER_AUTH_URL.startsWith('https://'),
      ipAddress: { ipAddressHeaders: ['x-vercel-forwarded-for'] } }
  });
  return instance;
}
