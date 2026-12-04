import React from 'react';
import { Alert as RNAlert, Text as RNText, type AlertButton, type AlertOptions, type TextProps } from 'react-native';
import { useLang } from '../i18n/LangContext';
import { tx } from '../i18n/phrases';
import type { Lang } from '../types';

/**
 * Drop-in replacement for react-native's Text that translates its content into the selected language.
 * Children made only of strings/numbers are joined and looked up in the phrase tables (i18n/phrases.ts).
 * Anything else (nested elements) is rendered untouched.
 */
export function Text({ children, ...rest }: TextProps) {
  const lang = useLang();
  if (lang === 'en') return <RNText {...rest}>{children}</RNText>;
  const parts = React.Children.toArray(children);
  const plain = parts.length > 0 && parts.every((c) => typeof c === 'string' || typeof c === 'number');
  return <RNText {...rest}>{plain ? tx(lang, parts.join('')) : children}</RNText>;
}

/** The language used by Alert, which is not a component and cannot read context. Kept in sync by LangSync. */
let alertLang: Lang = 'en';
export function setAlertLanguage(l: Lang) {
  alertLang = l;
}

/** Alert.alert with title, message and button labels translated. */
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    RNAlert.alert(
      tx(alertLang, title),
      message ? tx(alertLang, message) : message,
      buttons?.map((b) => ({ ...b, text: b.text ? tx(alertLang, b.text) : b.text })),
      options,
    );
  },
};
