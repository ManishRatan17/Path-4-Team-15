import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  FileSpreadsheet,
  MapPin,
  Moon,
  Package,
  ShieldCheck,
  Sun,
  Truck,
  UserCheck,
} from 'lucide-react';
import { Brand } from '@/components/Brand';
import { Button, Input } from '@/components';
import { useTheme } from '@/contexts/ThemeContext';
import { api } from '@/services';

type DemoRole = {
  role: 'admin' | 'customer' | 'delivery';
  label: string;
  subtitle: string;
  email: string;
  envPassword?: string;
  icon: typeof ShieldCheck;
};

const DEMO_ROLES: DemoRole[] = [
  {
    role: 'admin',
    label: 'Admin',
    subtitle: 'Control Tower & Fleet',
    email: 'admin@dunder.test',
    envPassword: import.meta.env.VITE_DEMO_ADMIN_PASSWORD,
    icon: ShieldCheck,
  },
  {
    role: 'customer',
    label: 'Customer',
    subtitle: 'Cedar Press · B2B Shop',
    email: 'customer@dunder.test',
    envPassword: import.meta.env.VITE_DEMO_CUSTOMER_PASSWORD,
    icon: Package,
  },
  {
    role: 'delivery',
    label: 'Delivery',
    subtitle: 'Ravi Kumar · Driver App',
    email: 'delivery@dunder.test',
    envPassword: import.meta.env.VITE_DEMO_DELIVERY_PASSWORD,
    icon: Truck,
  },
];

function RouteHeroIllustration() {
  const reduced = useReducedMotion();

  return (
    <div className="relative flex h-full flex-col justify-between overflow-hidden bg-navy-800 p-8 text-white lg:p-12">
      {/* Subtle geometric grid & ambient glow */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.28) 1px, transparent 0)',
          backgroundSize: '28px 28px',
        }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-signal/20 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-blue-500/20 blur-3xl"
        aria-hidden="true"
      />

      {/* Top Brand */}
      <div className="relative z-10 flex items-center justify-between">
        <Brand inverted />
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-amber-300 backdrop-blur">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          Live Supply Network
        </span>
      </div>

      {/* Animated Illustration: Floating Paper Reams & Route Line */}
      <div className="relative z-10 my-8 flex flex-col gap-6">
        <div className="space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
            B2B Paper Logistics Platform
          </p>
          <h2 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-white xl:text-4xl">
            From mill floor to loading dock, tracked to the metre.
          </h2>
          <p className="max-w-md text-sm leading-relaxed text-navy-100/85">
            Unified dispatch control, OSRM road telemetry, demand-driven
            inventory forecasting, and mobile driver handoffs across Bengaluru,
            Mumbai, and Chennai.
          </p>
        </div>

        {/* Visual Route + Floating Paper Cards */}
        <div className="relative rounded-2xl border border-white/15 bg-navy-900/75 p-5 shadow-elevated backdrop-blur-md">
          <div className="mb-4 flex items-center justify-between text-xs text-navy-200">
            <span className="inline-flex items-center gap-1.5 font-mono font-medium text-amber-300">
              <MapPin className="h-3.5 w-3.5" />
              BLR MILL → MUMBAI HUB
            </span>
            <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-semibold text-emerald-300">
              OSRM Telemetry
            </span>
          </div>

          {/* Animated SVG Route Track */}
          <div className="relative h-24 w-full" aria-hidden="true">
            <svg
              viewBox="0 0 420 90"
              className="h-full w-full overflow-visible"
              fill="none"
            >
              {/* Dashed base path */}
              <path
                d="M 24 62 C 110 12, 180 78, 265 34 C 315 8, 360 44, 396 28"
                stroke="rgba(255,255,255,0.2)"
                strokeWidth="3"
                strokeDasharray="6 6"
                strokeLinecap="round"
              />
              {/* Animated illuminated path */}
              <motion.path
                d="M 24 62 C 110 12, 180 78, 265 34 C 315 8, 360 44, 396 28"
                stroke="#F59E0B"
                strokeWidth="3.5"
                strokeLinecap="round"
                initial={reduced ? false : { pathLength: 0.15 }}
                animate={{ pathLength: [0.15, 0.92, 0.15] }}
                transition={{
                  duration: reduced ? 0 : 7,
                  repeat: Infinity,
                  ease: 'easeInOut',
                }}
              />
              {/* Origin node */}
              <circle cx="24" cy="62" r="6" fill="#10B981" stroke="#071426" strokeWidth="2.5" />
              {/* Mid hub node */}
              <circle cx="205" cy="48" r="5" fill="#38BDF8" stroke="#071426" strokeWidth="2" />
              {/* Destination node */}
              <circle cx="396" cy="28" r="6" fill="#F59E0B" stroke="#071426" strokeWidth="2.5" />
            </svg>

            {/* Animated truck gliding across track */}
            <motion.div
              className="absolute left-4 top-9 flex h-9 w-9 items-center justify-center rounded-full border-2 border-navy-900 bg-signal text-navy-900 shadow-lg"
              animate={
                reduced
                  ? undefined
                  : {
                      x: [0, 150, 325, 0],
                      y: [8, -14, -28, 8],
                    }
              }
              transition={{
                duration: 7,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
            >
              <Truck className="h-4 w-4" />
            </motion.div>
          </div>

          {/* Floating paper ream spec chips */}
          <div className="mt-2 grid grid-cols-2 gap-3">
            <motion.div
              animate={reduced ? undefined : { y: [0, -4, 0] }}
              transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
              className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-paper text-navy-800">
                <FileSpreadsheet className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-white">
                  A4 Copy Paper · 80 GSM
                </div>
                <div className="font-mono text-[11px] text-navy-200">
                  500 sheets / ream
                </div>
              </div>
            </motion.div>
            <motion.div
              animate={reduced ? undefined : { y: [0, 4, 0] }}
              transition={{
                duration: 4.5,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
              className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-400/20 text-emerald-300">
                <UserCheck className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-white">
                  Zero-Split Fulfillment
                </div>
                <div className="font-mono text-[11px] text-navy-200">
                  PIN &amp; Route Aware
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </div>

      {/* Footer stats */}
      <div className="relative z-10 grid grid-cols-3 gap-4 border-t border-white/10 pt-5 text-xs">
        <div>
          <div className="font-display text-lg font-bold text-white">3 Hubs</div>
          <div className="text-navy-200">BLR · BOM · MAA</div>
        </div>
        <div>
          <div className="font-display text-lg font-bold text-amber-300">
            Real-time
          </div>
          <div className="text-navy-200">Socket.IO &amp; GPS</div>
        </div>
        <div>
          <div className="font-display text-lg font-bold text-emerald-300">
            A–D Grade
          </div>
          <div className="text-navy-200">Supplier Scorecards</div>
        </div>
      </div>
    </div>
  );
}

export function Login() {
  const { resolved, toggle } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [demoHint, setDemoHint] = useState('');
  const passwordRef = useRef<HTMLInputElement>(null);

  const login = useMutation({
    mutationFn: (payload: { email: string; password: string }) =>
      api<{ token: string }>('/auth/login', 'POST', payload),
    onSuccess: ({ token }, vars) => {
      try {
        sessionStorage.setItem('dm-demo-pw:' + vars.email, vars.password);
      } catch {
        // Ignore storage error
      }
      sessionStorage.setItem('token', token);
      location.replace('/');
    },
  });

  function handleDemoSelect(demo: DemoRole) {
    setEmail(demo.email);
    setDemoHint('');
    login.reset();
    const cachedPw = (() => {
      try {
        return sessionStorage.getItem('dm-demo-pw:' + demo.email) || '';
      } catch {
        return '';
      }
    })();
    const candidatePw = demo.envPassword || cachedPw;
    if (candidatePw) {
      setPassword(candidatePw);
      login.mutate({ email: demo.email, password: candidatePw });
      return;
    }
    setPassword('');
    setDemoHint(
      `Selected ${demo.label} (${demo.email}). Enter the password printed by "npm --prefix server run seed" to sign in.`,
    );
    passwordRef.current?.focus();
  }

  return (
    <div className="min-h-screen bg-background text-foreground grid lg:grid-cols-12">
      {/* Left Split Hero */}
      <div className="hidden lg:block lg:col-span-6 xl:col-span-7">
        <RouteHeroIllustration />
      </div>

      {/* Right Sign-in Panel */}
      <main className="relative flex flex-col justify-center px-6 py-10 sm:px-12 lg:col-span-6 xl:col-span-5 bg-paper-grid">
        <div className="absolute right-5 top-5 flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={toggle}
            aria-label={
              resolved === 'dark'
                ? 'Switch to light theme'
                : 'Switch to dark theme'
            }
          >
            {resolved === 'dark' ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </Button>
        </div>

        <div className="mx-auto w-full max-w-md space-y-6">
          <div className="lg:hidden">
            <Brand />
          </div>

          <div className="rounded-2xl border border-border/90 bg-card p-7 shadow-elevated sm:p-8">
            <div className="space-y-1.5">
              <small className="block text-[11px] font-bold uppercase tracking-[0.16em] text-amber-600 dark:text-amber-400">
                Paper supply network
              </small>
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                Shipment tracking
              </h1>
              <p className="text-sm text-muted-foreground">
                Sign in to access your Dunder Mifflin operations workspace.
              </p>
            </div>

            <form
              className="mt-6 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                login.mutate({
                  email: String(fd.get('email') ?? email),
                  password: String(fd.get('password') ?? password),
                });
              }}
            >
              <label className="block space-y-1.5 text-sm font-semibold text-foreground">
                <span>Work email</span>
                <Input
                  type="email"
                  name="email"
                  autoComplete="username"
                  placeholder="name@dunder.test"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>

              <label className="block space-y-1.5 text-sm font-semibold text-foreground">
                <span>Password</span>
                <Input
                  ref={passwordRef}
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>

              {demoHint && (
                <p
                  role="status"
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-200"
                >
                  {demoHint}
                </p>
              )}

              {login.error && (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                >
                  {login.error.message}
                </p>
              )}

              <Button
                type="submit"
                variant="accent"
                size="lg"
                className="w-full font-bold"
                disabled={login.isPending}
              >
                {login.isPending ? 'Signing in…' : 'Sign in →'}
                {!login.isPending && <ArrowRight className="h-4 w-4" />}
              </Button>
            </form>

            {/* Quick Demo Login Buttons */}
            <div className="mt-6 border-t border-border/80 pt-5">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Demo login
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Quick role switch
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {DEMO_ROLES.map((demo) => {
                  const Icon = demo.icon;
                  const active = email === demo.email;
                  return (
                    <button
                      key={demo.role}
                      type="button"
                      onClick={() => handleDemoSelect(demo)}
                      className={`group flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        active
                          ? 'border-signal bg-amber-50/80 dark:bg-amber-950/40'
                          : 'border-border bg-background/60 hover:border-navy-300 hover:bg-muted/60 dark:hover:border-navy-600'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                        <Icon className="h-3.5 w-3.5 text-signal" />
                        {demo.label}
                      </span>
                      <span className="line-clamp-1 text-[10px] text-muted-foreground">
                        {demo.subtitle}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <p className="text-center text-xs text-muted-foreground">
            Dunder Mifflin Paper Company · Scranton &amp; India Logistics Network
          </p>
        </div>
      </main>
    </div>
  );
}
