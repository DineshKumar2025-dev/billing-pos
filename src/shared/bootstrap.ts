import { createContext, createElement, useContext, useState, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';

/** Bootstrap 5 widths: phone under 768, tablet under 1200, then Windows and desktop. */
export const BOOTSTRAP = { sm: 576, md: 768, lg: 992, xl: 1200, xxl: 1400 };

export type BootstrapSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl';

export function bootstrapSize(width: number): BootstrapSize {
  if (width >= BOOTSTRAP.xxl) return 'xxl';
  if (width >= BOOTSTRAP.xl) return 'xl';
  if (width >= BOOTSTRAP.lg) return 'lg';
  if (width >= BOOTSTRAP.md) return 'md';
  if (width >= BOOTSTRAP.sm) return 'sm';
  return 'xs';
}

export function layoutFor(width: number, height: number) {
  const size = bootstrapSize(width);
  return {
    width,
    height,
    size,
    phone: width < BOOTSTRAP.md,
    tablet: width >= BOOTSTRAP.md && width < BOOTSTRAP.xl,
    desktop: width >= BOOTSTRAP.xl,
  };
}

export function useWindowBootstrap() {
  const { width, height } = useWindowDimensions();
  return layoutFor(width, height);
}

const PaneWidthContext = createContext(0);

/** Measures the content column so screens share one width on a phone, Windows, and the web. */
export function BootstrapFrame({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState(0);
  return createElement(
    PaneWidthContext.Provider,
    { value: width },
    createElement(
      View,
      {
        style: { flex: 1 },
        onLayout: (event: { nativeEvent: { layout: { width: number } } }) => {
          const next = Math.round(event.nativeEvent.layout.width);
          setWidth(current => (current === next ? current : next));
        },
      },
      children,
    ),
  );
}

export function useBootstrap() {
  const windowLayout = useWindowBootstrap();
  const pane = useContext(PaneWidthContext);
  if (pane > 0) {
    return layoutFor(pane, windowLayout.height);
  }
  return windowLayout;
}
