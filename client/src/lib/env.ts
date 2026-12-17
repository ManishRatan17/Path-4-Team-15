export const clientEnv = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:5000/api',
  socketUrl: import.meta.env.VITE_SOCKET_URL ?? 'http://localhost:5000',
} as const;
