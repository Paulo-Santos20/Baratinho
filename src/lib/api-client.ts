import { getFirebaseAuth } from './firebase';

/**
 * fetch autenticado: envia o ID token do usuário logado no Firebase.
 * Usado nas rotas protegidas (admin, favoritos, comentários).
 */
export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  try {
    const token = await getFirebaseAuth().currentUser?.getIdToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  } catch (error) {
    console.error('Não foi possível obter o token do usuário:', error);
  }
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(input, { ...init, headers });
}

export const FAVORITES_CHANGED_EVENT = 'baratinho:favoritos-changed';

export function notifyFavoritesChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(FAVORITES_CHANGED_EVENT));
  }
}

export const NOTIFICACOES_CHANGED_EVENT = 'baratinho:notificacoes-changed';

export function notifyNotificationsChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NOTIFICACOES_CHANGED_EVENT));
  }
}
