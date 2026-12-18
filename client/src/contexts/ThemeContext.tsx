import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

type ColorScheme = 'light' | 'dark' | 'system';

type ThemeContextValue = {
  scheme: ColorScheme;
  resolved: 'light' | 'dark';
  setScheme: (next: ColorScheme) => void;
  toggle: () => void;
};

const STORAGE_KEY = 'dm-color-scheme';

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getSystemScheme(): 'light' | 'dark' {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function readStoredScheme(): ColorScheme {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    // Ignore storage restriction
  }
  return 'system';
}

function applyScheme(scheme: ColorScheme, resolved: 'light' | 'dark') {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', scheme === 'system' ? 'light dark' : scheme);
  }
  document.documentElement.classList.toggle('dark', resolved === 'dark');
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [scheme, setSchemeState] = useState<ColorScheme>(readStoredScheme);
  const [system, setSystem] = useState<'light' | 'dark'>(getSystemScheme);

  const resolved = scheme === 'system' ? system : scheme;

  useEffect(() => {
    applyScheme(scheme, resolved);
  }, [scheme, resolved]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onMedia = () => setSystem(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', onMedia);

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        setSchemeState(readStoredScheme());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      mq.removeEventListener('change', onMedia);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setScheme = useCallback((next: ColorScheme) => {
    setSchemeState(next);
    try {
      if (next === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage restriction
    }
  }, []);

  const toggle = useCallback(() => {
    const target: 'light' | 'dark' = resolved === 'dark' ? 'light' : 'dark';
    if (target === system) {
      setScheme('system');
    } else {
      setScheme(target);
    }
  }, [resolved, system, setScheme]);

  return (
    <ThemeContext.Provider value={{ scheme, resolved, setScheme, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
