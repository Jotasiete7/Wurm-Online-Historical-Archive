# Wurm Online Historical Archive — *Archaeology of a Virtual World*

## 📜 The Mission

Wurm Online is a world of stories, but those stories are often lost to time. Player logs are the primary source of historical truth, yet they are scattered across thousands of local hard drives, vulnerable to deletion and hardware failure.

The **Wurm Online Historical Archive** is a community-driven initiative dedicated to the immutable preservation of these records across **NFI**, **SFI**, and **Jackal**. We treat player logs not as mere data, but as **archaeological fragments** of a virtual civilization.

### Phase 0: Archival Preservation
Our current focus is strictly on the **Preservation Layer**. We aim to secure raw historical material before it disappears forever. Interpretation and analytics will be addressed in future phases.

---

## 🏛️ Design Philosophy: *Digital Archaeology*

Unlike modern analytics dashboards or SaaS platforms, this archive is built with an **archival aesthetic** focused on trust, permanence, and calm.

### 1. Meaningful Absence
The gaps in our "Historical Coverage" represent **lost history**. Coverage and gaps are measured in **days** from each corpus's launch date so the community has an honest view of what is preserved and what is still missing.

### 2. Fragmented Reconstruction
Our visuals reflect the process of **reconstructing fragments**:
- **Restoration Intensity**: Opacity and color intensity reflect hourly density per day.
- **Faithful Merging**: Restored logs deduplicate identical lines while preserving original message order within the same second.

### 3. Archival Trust
- **No Accounts Required**: Historical contribution should be frictionless.
- **Client-Side Integrity**: SHA-256 calculation in the browser ensures deduplication and data integrity.
- **Public Records**: We preserve public Trade logs that are already written locally by every online player's client.

---

## 🛠️ Technology Stack

- **Core**: Vanilla JavaScript & CSS (for longevity).
- **Build & Test**: Vite + Vitest.
- **Backend**: Supabase (PostgreSQL + Storage).
- **Typeface**: Cinzel (Serif) & Inter (Sans-serif).

---

## 🤝 How to Contribute

1. **Locate your logs**: Find your local Wurm Online `_Trade` log files.
2. **Drag & Drop**: Drag your logs into the vault on the homepage — clusters (**NFI**, **SFI**, **Jackal**) are detected and split automatically.
3. **Preserve**: Your contribution becomes a permanent part of the collective history.

---

## 📖 Learn More

For technical details on how we handle timezones, privacy, and deduplication, check out our **[Frequently Asked Questions (FAQ)](FAQ.md)**.

---

*This project is an independent community initiative and is not affiliated with Code Club AB.*
