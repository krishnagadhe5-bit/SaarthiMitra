import { useCallback, useRef, type ComponentRef } from 'react';
import type { LayoutChangeEvent, ScrollView } from 'react-native';

/**
 * Keeps the focused field visible when the keyboard opens.
 *
 *   const { scrollRef, field } = useFormScroll();
 *   <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled">
 *     <View {...field('city').wrapper}> <Input {...field('city').input} /> </View>
 *
 * Each field wrapper reports its position; on focus the form scrolls so that field sits near the top of
 * the visible area, leaving the space below it (suggestions, keyboard) free. Nothing is hard-coded to a
 * keyboard height, so it works for any screen size.
 */
export function useFormScroll(topOffset = 12) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const ys = useRef<Record<string, number>>({});

  const scrollTo = useCallback((name: string) => {
    const y = ys.current[name];
    if (y == null) return;
    // wait one frame so the keyboard/layout change has been applied before measuring
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - topOffset), animated: true }));
  }, [topOffset]);

  const field = useCallback((name: string) => ({
    wrapper: { onLayout: (e: LayoutChangeEvent) => { ys.current[name] = e.nativeEvent.layout.y; } },
    onFocus: () => scrollTo(name),
  }), [scrollTo]);

  return { scrollRef, field };
}
