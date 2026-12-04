# Odysseus Web

A modern, multi-entry React 19 + TypeScript + Vite frontend architecture serving both public and authenticated customer application domains (`Website` and `Portal`) with zero-collision HTTP-only cookie authentication.

---

## 1. Architecture & Multi-Entry Architecture

The frontend is structured to support multiple sub-applications running from the same Vite development server or deployed independently:

```
web/
├── src/
│   ├── _Main/                     # Main entry points
│   │   ├── Website.tsx            # Public marketing / client application root
│   │   └── Portal.tsx             # Authenticated client portal application root
│   ├── _Pages/                    # HTML entry points for Vite multi-page builds
│   │   ├── Website/index.html     # Website mount
│   │   ├── Portal/index.html      # Portal mount
│   │   └── DevInfo/index.html     # LAN development entry selector
│   ├── API/                       # Strongly typed API transport layer
│   │   ├── ApiMethods.ts          # Fetch wrapper with credentials: 'include' & 403 retry
│   │   ├── ApiManager.ts          # Endpoint call definitions
│   │   ├── endPoints.ts           # REST endpoint path builder
│   │   ├── requests.interfaces.ts # Strongly typed request payloads
│   │   └── responses.interfaces.ts# Strongly typed API response structures
│   ├── Components/
│   │   ├── Common/                # Shared UI, forms, avatar, turnstile, session manager
│   │   ├── Website/               # Website-specific routes and dashboard
│   │   └── Portal/                # Portal-specific routes and dashboard
│   ├── Context/                   # AuthContext & global session providers
│   └── constants.ts               # Environment and API URL bindings
```

---

## 2. Authentication Flow (Vitalis Parity)

1. **Cookie-Based Transport**:
   - Every request made via `APIMethods` automatically passes `credentials: 'include'`.
   - The client never stores raw JWT access or refresh tokens in `localStorage` or `sessionStorage`.
2. **Minimal Login Payload**:
   - `POST /auth/login` validates credentials, sets HTTP-only cookies (`access_token`, `refresh_token`), and responds strictly with `{ id: user.id }`.
3. **Immediate Profile Verification**:
   - `AuthContext.login()` immediately triggers `APIManager.getProfile()`. This ensures the browser accepted and sent the HTTP-only cookies before setting the authenticated state and loading the user's full profile details.
4. **Transparent 403 Token Refresh & Deduplication**:
   - If an API request returns `403 Forbidden` (expired access token), `APIMethods.errorHandler` intercepts it.
   - Concurrent requests share a single `refreshPromise` to invoke `POST /auth/refresh` once.
   - On refresh success, `APIMethods.apiRequest` automatically repeats the original failed request once with the newly rotated access cookie.

---

## 3. Cloudflare Turnstile Captcha

- Component: `src/Components/Common/Auth/Turnstile.tsx`.
- Integrated into `LoginForm.tsx` (adaptive after failed login attempts) and `ForgotPasswordForm.tsx`.
- Configured via `VITE_CAPTCHA_SITE_KEY` in `web/.env`. When omitted or when backend `CAPTCHA_ENABLED=false`, verification is automatically bypassed for local testing.

---

## 4. Development & Scripts

```bash
# Start with Website landing
pnpm run dev-website

# Start with Portal landing
pnpm run dev-portal

# Production multi-entry build
pnpm run build

# Run TypeScript check and linter
pnpm run lint
```
