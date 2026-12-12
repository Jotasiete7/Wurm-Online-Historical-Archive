# Wurm Online Historical Archive — *Archaeology of a Virtual World*

**Live Site:** https://wurm-online-historical-archive.pages.dev

## 📜 The Mission

Wurm Online is a world of stories, but those stories are often lost to time. Player logs are the primary source of historical truth, yet they are scattered across thousands of local hard drives, vulnerable to deletion and hardware failure.

The **Wurm Online Historical Archive** is a community-driven initiative dedicated to the immutable preservation of public Trade logs across **NFI**, **SFI**, and **JACKAL**. We treat player logs not as disposable data, but as **archaeological fragments** of a virtual civilization.

### Phase 0: Archival Preservation
Our current focus is strictly on the **Preservation Layer**—securing raw historical material before it disappears forever, with honest day-by-day coverage tracking and faithful bulk restoration.

---

## 🗺️ Covered Corpora & Launch Dates

| Corpus | Launch Date | Server Prefixes |
|---|---|---|
| **NFI** (Northern Freedom Isles) | `2020-07-24` | `Har`, `Mel`, `Cad`, `Def` |
| **SFI** (Southern Freedom Isles) | `2009-07-01` | `Ind`, `Del`, `Exo`, `Cel`, `Xan`, `Pri`, `Rel`, `Cha`, `Aff`, `Des`, `Ele`, `Ser` |
| **JACKAL** (Jackal Round 2) | `2026-10-20` | `Jac` |

---

## 🏛️ Key Capabilities

- **Automatic Session-Aware Splitting**: Drag & drop raw `_Trade` logs; NFI, SFI, and JACKAL sessions are detected and split automatically in the browser.
- **Honest Day-Based Coverage**: Archive Coverage and Longest Gap are calculated in **UTC days** from each corpus's official launch date.
- **Faithful Bulk Restoration**: Reconstruct merged `.txt` logs across selected months/years with exact-line deduplication and stable timestamp sorting (preserving original order within the same second).
- **Client-Side SHA-256 Deduplication**: Prevents duplicate storage uploads and database entries before sending data.
- **Immutable Ledger & Hardened Storage**: Append-only PostgreSQL RLS policies (`UPDATE`/`DELETE` denied), strict schema constraints, and a `text/plain` (50 MB max) Storage bucket.
- **Bilingual Interface**: Full English (`EN`) and Portuguese (`PT`) localization.

---

## 🛠️ Technology Stack

- **Frontend**: Vanilla JavaScript (ES Modules) & CSS (`Cinzel` + `Inter`).
- **Build & Tests**: Vite 8 + Vitest.
- **Hosting**: Cloudflare Pages (with security headers & CSP via `public/_headers`).
- **Backend**: Supabase (PostgreSQL 17 + Object Storage).

---

## 🚀 Local Development

```bash
npm install
cp .env.example .env   # Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev            # Start local Vite dev server
npm test               # Run Vitest unit tests
npm run build          # Build production bundle
```

---

## 📖 Documentation

- **[Frequently Asked Questions (FAQ)](FAQ.md)** — Timezones, day-based coverage, privacy, and deduplication.
- **[Contributing Guide](CONTRIBUTING.md)** — How to contribute logs or code.
- **[Infrastructure Reference](INFRA.md)** — Supabase project details, Storage setup, and Keep-Alive RPC.

---

*This project is an independent community initiative and is not affiliated with Code Club AB.*
