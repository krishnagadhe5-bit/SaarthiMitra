import React, { createContext, useContext } from 'react';
import type { Lang } from '../types';

/** Small context holding only the current language, so text components re-render when it changes. */
const LangCtx = createContext<Lang>('en');

export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <LangCtx.Provider value={lang}>{children}</LangCtx.Provider>;
}

export const useLang = () => useContext(LangCtx);
