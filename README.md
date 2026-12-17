# Dunder Mifflin — B2B Paper Supply Chain & Live Shipment Tracking

An end-to-end B2B paper supply chain and real-time shipment tracking platform with role-based interfaces for **Customers**, **Admins**, and **Delivery Personnel**.

## Tech Stack

- **Frontend (`client/`):** React, Vite, TypeScript, Tailwind CSS, shadcn/ui, React Router, TanStack Query, Socket.IO Client, Recharts
- **Backend (`server/`):** Node.js, Express, TypeScript, MongoDB, Mongoose, Socket.IO, JWT, bcrypt, Zod
- **Architecture:** Modular monolith with separate `client/` and `server/` directories

## Project Structure

```text
.
├── client/                     # React + Vite + TypeScript frontend
│   ├── src/
│   │   ├── components/         # Shared & shadcn/ui components
│   │   ├── contexts/           # React contexts (Auth, Socket)
│   │   ├── hooks/              # Custom React hooks
│   │   ├── layouts/            # Role-based layouts (Customer, Admin, Delivery)
│   │   ├── lib/                # Utilities, API, QueryClient, Socket setup
│   │   ├── pages/              # Route pages organized by role
│   │   ├── services/           # API service modules
│   │   ├── types/              # TypeScript interfaces & types
│   │   ├── App.tsx             # Application router shell
│   │   └── main.tsx            # Entry point
│   ├── components.json         # shadcn/ui configuration
│   ├── tailwind.config.ts      # Tailwind CSS configuration
│   └── vite.config.ts          # Vite configuration
├── server/                     # Node.js + Express + TypeScript backend
│   ├── src/
│   │   ├── common/             # Shared middleware, types, and utilities
│   │   ├── config/             # Environment, database, and Socket.IO config
│   │   ├── modules/            # Domain modules
│   │   │   ├── auth/
│   │   │   ├── deliveries/
│   │   │   ├── inventory/
│   │   │   ├── orders/
│   │   │   ├── products/
│   │   │   ├── shipments/
│   │   │   └── suppliers/
│   │   ├── app.ts              # Express app setup
│   │   └── server.ts           # HTTP & Socket.IO server entry point
│   └── tsconfig.json
├── .env.example
├── .gitignore
└── package.json
```

## Getting Started

### 1. Environment Setup

Copy the example environment files and fill in your values:

- Copy `server/.env.example` to `server/.env`
- Copy `client/.env.example` to `client/.env`

(Or reference the root `.env.example` for all required variables.)

### 2. Install Dependencies

```bash
npm run install:all
```

### 3. Run Development Servers

```bash
npm run dev
```

- Frontend runs on `http://localhost:5173`
- Backend runs on `http://localhost:5000`

### 4. Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Run both client and server in development mode |
| `npm run dev:client` | Run Vite dev server |
| `npm run dev:server` | Run Express dev server with watch mode |
| `npm run build` | Build both server and client for production |
| `npm run typecheck` | Run TypeScript typechecking across server and client |
