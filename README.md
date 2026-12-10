# StarkBid

StarkBid is a MERN auction marketplace where sellers list timed lots, bidders compete in real time, and administrators review platform commissions and auction activity.

- **Bidder** · Browse scheduled and live lots, submit bids, and view bid history and results.
- **Auctioneer** · Create listings with an image, track auction runs and fees, and submit commission payment proof.
- **Super Admin** · Review auction and account activity, inspect restricted proof attachments, and record payment review decisions.

## Contents

- [Architecture](#architecture)
- [Local setup](#local-setup)
- [Try the marketplace](#try-the-marketplace)
- [Cloud configuration](#cloud-configuration)
- [Tests and CI](#tests-and-ci)
- [Docker sandbox](#docker-sandbox)
- [Assets and licensing](#assets-and-licensing)

## Architecture

React, React Router, TanStack Query, Redux Toolkit and Tailwind CSS power the Vite frontend. The Node.js API uses Express, Mongoose, MongoDB and Socket.IO. Cloudinary handles hosted media, Nodemailer handles SMTP, and EmailJS can handle the browser contact form.

```mermaid
flowchart LR
    Browser["React + Vite"] -->|HTTPS /api/v1| API["Express REST API"]
    API -->|Sessions and marketplace records| DB[("MongoDB replica set")]
    API -->|Bid and commission transactions| Engine["Auction engine + worker"]
    Engine -->|Jobs, revisions and outbox| DB
    Engine -->|Committed updates| Socket["Socket.IO"]
    Socket --> Browser
    API --> Media["Cloudinary or local storage"]
    Engine --> Mail["Nodemailer or local outbox"]
    API --> Mail
    Browser -->|Cloud contact form| EmailJS
```

The worker activates scheduled lots and closes them when their deadline arrives. Bid acceptance checks the current revision, auction window and price inside a MongoDB transaction. Request idempotency and unique indexes protect the bid ledger when requests overlap or are retried. After a commit, Socket.IO delivers updates to subscribers, and reconnecting clients can recover current state from the API. Signed, HTTP-only session cookies, role checks and resource ownership checks protect account actions.

New runs default to INR and a 5% commission on the winning bid. The engine records the amount in integer minor units. Auctioneers submit proof against the platform commission, and a Super Admin reviews it before settlement. Buyers and sellers arrange payment separately.

```text
backend/         Express API, engine, models, integrations, scripts and tests
frontend/        React source, static assets, browser tests and nginx example
docs/openapi.json
.github/workflows/quality.yml
compose.yaml
```

## Local setup

Use Node.js **22.23.5** (see [.nvmrc](.nvmrc)) with its bundled npm. Install MongoDB Server 8.0 and `mongosh` for native setup. The commands run from the repository root. On Windows PowerShell, use `npm.cmd` if execution policy blocks `npm.ps1`. Inside either app directory, omit `--prefix backend` or `--prefix frontend` respectively.

```sh
npm --prefix backend ci
npm --prefix frontend ci
```

For a fresh native setup, create an empty, private data directory outside the checkout. Start MongoDB in its own terminal, replacing the example path with that directory.

```sh
mongod --dbpath "<your-empty-data-directory>" --port 27018 --bind_ip localhost --replSet rs0
```

In another terminal, initialize the new replica set once and wait for a writable primary. For an existing local set, use its existing data directory and skip initialization.

```sh
mongosh "mongodb://localhost:27018/?directConnection=true" --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27018"}]})'
mongosh "mongodb://localhost:27018/?directConnection=true" --eval 'assert.soon(() => db.hello().isWritablePrimary, "rs0 primary unavailable")'
node backend/scripts/initLocalIndexes.js "mongodb://localhost:27018/starkbid_local?replicaSet=rs0"
```

The initializer creates schema indexes on the explicit local target and verifies the nine required engine index signatures. To recheck without writes, set `MONGO_URI` to the URI above and `MONGO_DB_NAME=starkbid_local`, then run `npm --prefix backend run inspect-db`. Look for `snapshotReadVerified: true` and `enginePreflight: "passed"`.

Create `frontend/.env.local` with these contents.

```dotenv
VITE_LOCAL_CONTACT=true
VITE_API_BASE_URL=/api/v1
STARKBID_DEV_API_TARGET=http://127.0.0.1:5000
```

Run each command in its own terminal and open `http://localhost:5173`.

```sh
npm --prefix backend run dev:local -- --engine
npm --prefix frontend run dev
```

The launcher targets `localhost:27018/starkbid_local`, enables local media and email, and starts the engine and worker after preflight passes. Without `--engine`, engine-backed writes and worker processing stay disabled. Check `http://localhost:5000/readyz` before bidding. Stop owned processes with Ctrl+C. If a port is occupied, identify the process before stopping it or reconfigure the API port, Vite target and allowed origin together. The local launcher expects browser origin `http://localhost:5173`.

The backend reads process variables first, then `backend/.env`, root `.env`, `backend/config/.env`, and `backend/config/config.env`. The launcher supplies an in-memory signing secret unless one is configured. Keep a persistent development secret in a private environment file if sessions need to survive restarts. The default ignored storage directory is `backend/uploads/`. Local email is written to its `mail/` subdirectory, and proof images are served through the protected administrator route. Set `LOCAL_UPLOAD_DIR` to use a separate private location.

### Create a local Super Admin

Use a private `backend/.env` with these local fields, plus a generated signing secret. Generate the secret with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`.

```dotenv
NODE_ENV=development
MONGO_URI=mongodb://localhost:27018/starkbid_local?replicaSet=rs0
MONGO_DB_NAME=starkbid_local
FRONTEND_URL=http://localhost:5173
MEDIA_MODE=local-storage
MAIL_MODE=local-outbox
JWT_SECRET_KEY=
```

Run `npm --silent --prefix backend run provision-admin` and supply one JSON object on standard input from a trusted secret source. The required fields are `userName`, `email`, `password`, `phone` (international format) and `address`. Use a distinct local identity and keep the password out of command arguments and shell history.

### Optional demo seed

Supply photos you have permission to use as JPEGs under the ignored root `demo-assets/` directory. The fixed basenames are `iphone`, `macbook`, `headphones`, `camera`, `smartwatch`, `gaming-console`, `luxury-watch`, `vintage-clock`, `painting`, `guitar`, `bicycle`, `chair`, `sneakers`, `handbag`, `profile-female`, and `profile-male`. Use the `.jpg` extension. A missing image stops a new seed before it creates demo accounts or lots.

```sh
npm --prefix backend run seed:demo
```

The command targets the same local replica set and requires passing index and transaction checks. The generated sign-in credentials are stored in `backend/uploads/demo-accounts.json` by default. Repeated runs reuse the existing batch. To remove that batch, stop the local backend and run `npm --prefix backend run seed:demo -- --cleanup`. Cleanup checks for external dependencies and removes tracked demo records and unreferenced demo media.

## Try the marketplace

1. Register an Auctioneer and a Bidder with synthetic details in separate browser sessions. Supply sample payout details for the Auctioneer. Both roles can register without a profile image. To try password recovery or verify a change of email address, open the corresponding link in the local mail outbox.
2. Sign in as the Auctioneer, create a listing with an image, and schedule a short auction. Open the lot in the Bidder session and place a bid once it is live.
3. Watch the price update in a second tab. When the worker closes the run, check the bidder and seller dashboards for the result and commission.
4. Submit a synthetic commission proof as the Auctioneer. Review it as Super Admin and confirm attachment access is restricted to the admin workflow. Use the Contact page to verify another local outbox entry.

## Cloud configuration

Start with [backend/.env.example](backend/.env.example) and [frontend/.env.example](frontend/.env.example). Set the Atlas URI and database name, a stable backend signing secret and exact HTTPS frontend origin. Set `NODE_ENV=production`, `MEDIA_MODE=cloudinary` and `MAIL_MODE=smtp`; supply the Cloudinary credentials and SMTP settings for the features being enabled. Configure EmailJS separately for the browser contact form. Its service ID, template ID and public key are build-time browser values. Keep provider secrets and JWT secrets on the backend.

Build the frontend with `npm --prefix frontend run build` and run the API with `npm --prefix backend start`. Prefer one HTTPS origin. Serve the SPA with a route fallback, proxy `/api/` and `/socket.io/`, and allow WebSocket upgrade. Set `TRUST_PROXY_HOPS` for the actual proxy chain. Keep production cookies Secure and HTTP-only. Configure `VITE_API_BASE_URL` and verify browser origin, CORS and cookie settings before using separate origins.

Start with both engine flags disabled when inspecting an existing database. Review legacy data and required indexes with the database operator before enabling `ENGINE_ENABLED=true` and `WORKER_ENABLED=true` together. This setup uses one worker and Socket.IO process. GitHub hosts the source. Running the full marketplace requires a Node.js service and MongoDB.

## Tests and CI

Backend and browser suites use synthetic accounts and isolated loopback MongoDB fixtures. Install `mongod` or set `STARKBID_TEST_MONGOD` to its executable. Local Playwright uses installed Chrome; CI installs managed Chromium. Keep port 4317 free for the browser fixture.

```sh
npm --prefix frontend run lint
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix frontend run test:e2e
npm --prefix backend audit --audit-level=high
npm --prefix frontend audit --audit-level=high
```

[The GitHub Actions workflow](.github/workflows/quality.yml) also checks backend JavaScript syntax, builds both container images and validates Compose configuration on pushes and pull requests. No deployment job is configured. The optional `npm --prefix frontend run test:load` uses Grafana k6 and its own local fixture.

## Docker sandbox

Generate a random signing secret and set it as `STARKBID_LOCAL_JWT` in your shell. Compose initializes its own MongoDB volume and serves the built app at `http://localhost:8080`. It starts with engine and worker disabled and leaves demo seeding explicit.

```sh
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps
docker compose down
```

`docker compose down` retains the named database and media volumes.

## Assets and licensing

The two WebP images under `frontend/public/editorial/` were generated for this project. Country flags come from the `flag-icons` package under its [MIT notice](frontend/public/third-party/flag-icons-LICENSE.txt). Demo photos are supplied by the operator. Maintained by [Anil Pagadala](https://github.com/anilpagadala). The backend package declares ISC. The repository has no project-wide license file.
