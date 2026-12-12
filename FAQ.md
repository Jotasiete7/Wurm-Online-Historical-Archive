# Frequently Asked Questions (FAQ)

## 🕰️ Timezones & Temporal Integrity

### How does the archive handle logs from players in different timezones?
The archive follows a **Universal Anchor & Context Preservation** approach:

1. **Universal Anchor (UTC):** Ingestion timestamps and day-based coverage calculations use **UTC** so the global timeline is consistent and unaffected by daylight saving time (DST).
2. **Context Preservation:** Wurm Online writes log timestamps (`[HH:MM:SS]`) in each player's local system clock. We record the contributor's `browser_timezone` as public metadata alongside the fragment so future researchers can interpret local timestamps accurately.
3. **Faithful Restoration:** During **Bulk Restore**, fragments are merged by day (`Logging started YYYY-MM-DD`), deduplicating exact lines while sorting strictly by `[HH:MM:SS]` and **preserving the original relative order** of messages sent within the same second.

## 📊 Coverage Metrics

### How are Archive Coverage and Longest Gap calculated?
Coverage and gaps are measured in **days** (not months) starting from each corpus's official launch date through today:

- **NFI:** `2020-07-24` (Steam / Northern Freedom Isles launch)
- **SFI:** `2009-07-01` (Independence / Southern Freedom Isles era)
- **JACKAL:** `2026-10-20` (Jackal Round 2 launch)

The yearly and monthly timeline percentages also clamp their denominators to each corpus's active date range, so newly launched corpora like **JACKAL** reflect true coverage from launch day rather than dividing by an empty calendar year.

## 🛡️ Privacy & Public Records

### Are my private messages (PMs) archived?
**No.** The client-side splitter only extracts public Trade channel lines matching recognized cluster server prefixes (`NFI`, `SFI`, `JACKAL`) and their `<System>` channel headers. Private messages are ignored and never archived.

### Are uploaded logs public?
**Yes.** Wurm Online Trade chat is public in-game and written locally in `.txt` files on every online player's machine. Preserved fragments, original source files, and optional contributor aliases/timezones are intentionally public for community research and restoration.

### Can I delete a contribution?
In line with our **Archival Philosophy**, contributions are **append-only and immutable**. Once a fragment is recorded in the ledger, it cannot be modified or deleted by public clients.

## 📂 Data & Storage

### How are duplicate logs handled?
We compute **SHA-256 hashes** directly in your browser before uploading. If a fragment's hash already exists in the archive, it is skipped automatically without creating duplicates.
