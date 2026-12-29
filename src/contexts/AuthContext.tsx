"use client";

import React, { createContext, useContext, useEffect, useState } from 'react';
import { getFirebaseAuth, getGoogleProvider } from '@/lib/firebase';
import { signInWithPopup, signOut, onAuthStateChanged, type User } from 'firebase/auth';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  signInWithGoogle: () => Promise<boolean>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  signInWithGoogle: async () => false,
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Fica à escuta (listener) para ver se o utilizador tem sessão iniciada.
  // Importante: o conteúdo é sempre renderizado (SSR/SEO) e cada componente
  // trata o estado "loading" quando precisa.
  useEffect(() => {
    let unsubscribe = () => {};
    let failTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      unsubscribe = onAuthStateChanged(
        getFirebaseAuth(),
        (currentUser) => {
          setUser(currentUser);
          setLoading(false);
        },
        (error) => {
          console.error('Erro ao verificar sessão:', error);
          setLoading(false);
        }
      );
    } catch (error) {
      console.error('Firebase Auth indisponível:', error);
      failTimer = setTimeout(() => setLoading(false), 0);
    }
    return () => {
      if (failTimer) clearTimeout(failTimer);
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = async (): Promise<boolean> => {
    try {
      await signInWithPopup(getFirebaseAuth(), getGoogleProvider());
      return true;
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        console.error('Erro ao iniciar sessão com Google:', error);
      }
      return false;
    }
  };

  const logout = async () => {
    try {
      await signOut(getFirebaseAuth());
    } catch (error) {
      console.error('Erro ao terminar sessão:', error);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, signInWithGoogle, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
