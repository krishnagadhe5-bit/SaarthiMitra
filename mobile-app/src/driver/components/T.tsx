import React from 'react';
import { Alert as RNAlert, Platform, Text as RNText, type AlertButton, type AlertOptions, type TextProps } from 'react-native';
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

/**
 * Web fallback (QA BUG-2): react-native-web's Alert.alert does nothing, so messages and confirmations were silent
 * in a browser. One button or none: window.alert, then that button's handler. Two or more: window.confirm;
 * OK runs the last non-cancel button, Cancel runs the cancel button (or onDismiss when there is none).
 * Three or more buttons: the browser only has OK/Cancel, so each non-cancel choice is offered in turn.
 */
function webAlert(title: string, message: string | undefined, buttons: AlertButton[] | undefined, options: AlertOptions | undefined) {
  const text = message ? `${title}\n\n${message}` : title;
  const list = buttons ?? [];
  if (list.length <= 1) {
    window.alert(text);
    list[0]?.onPress?.();
    return;
  }
  const cancel = list.find((b) => b.style === 'cancel');
  const primary = [...list].reverse().find((b) => b.style !== 'cancel');
  const choices = list.filter((b) => b.style !== 'cancel');
  if (choices.length > 1) {
    for (const b of choices) {
      if (window.confirm(`${text}

OK: ${b.text ?? 'Continue'}
Cancel: see other options`)) {
        b.onPress?.();
        return;
      }
    }
    if (cancel?.onPress) cancel.onPress();
    else options?.onDismiss?.();
    return;
  }
  if (window.confirm(text)) primary?.onPress?.();
  else if (cancel?.onPress) cancel.onPress();
  else options?.onDismiss?.();
}

/** Alert.alert with title, message and button labels translated. */
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    const tTitle = tx(alertLang, title);
    const tMessage = message ? tx(alertLang, message) : message;
    const tButtons = buttons?.map((b) => ({ ...b, text: b.text ? tx(alertLang, b.text) : b.text }));
    if (Platform.OS === 'web' && typeof window !== 'undefined') webAlert(tTitle, tMessage, tButtons, options);
    else RNAlert.alert(tTitle, tMessage, tButtons, options);
  },
};
