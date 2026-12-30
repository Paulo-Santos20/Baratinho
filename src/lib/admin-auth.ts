import { NextResponse } from 'next/server';
import { getAdminAuth } from './firebase-admin';

export function getAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || process.env.NEXT_PUBLIC_ADMIN_EMAIL || 'crossbrasil2018@gmail.com')
    .trim()
    .toLowerCase();
}

export function isAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === getAdminEmail());
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') || '';
  if (header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim() || null;
  }
  return null;
}

export type VerifiedUser = { uid: string; email?: string; name?: string; picture?: string };

/** Verifica o ID token do Firebase enviado pelo cliente. */
export async function verifyUser(request: Request): Promise<VerifiedUser | null> {
  const token = extractBearerToken(request);
  if (!token) return null;
  try {
    const decoded = await getAdminAuth().verifyIdToken(token);
    return {
      uid: decoded.uid,
      email: decoded.email,
      name: (decoded.name as string | undefined) || undefined,
      picture: (decoded.picture as string | undefined) || undefined,
    };
  } catch {
    return null;
  }
}

export async function requireAdmin(request: Request): Promise<VerifiedUser | NextResponse> {
  const user = await verifyUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  }
  if (!isAdminEmail(user.email)) {
    return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 });
  }
  return user;
}

/**
 * Valida chamadas de cron/sync.
 * A Vercel envia automaticamente "Authorization: Bearer <CRON_SECRET>" quando a env existe.
 */
export function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== 'production';
  const header = request.headers.get('authorization') || '';
  if (header === `Bearer ${secret}`) return true;
  return request.headers.get('x-cron-secret') === secret;
}

export function unauthorizedCronResponse() {
  return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
}

/**
 * Autoriza rotas de sync: cron (CRON_SECRET) ou admin autenticado via Firebase.
 * O painel usa o ID token do admin para forçar uma sincronização.
 */
export async function isAuthorizedSyncRequest(request: Request): Promise<boolean> {
  if (isAuthorizedCron(request)) return true;
  const user = await verifyUser(request);
  return Boolean(user && isAdminEmail(user.email));
}
