# PDF Toolkit

A fast, privacy-first **PDF & Image-to-PDF** workbench that runs **100% locally in your web browser**. Merge, split, rotate, reorder, duplicate, insert blank pages, preview at high resolution, add page numbers/watermarks/metadata, and convert images to PDF with zero server uploads and no external CDN requests.

**Live Demo:** [pdftoolkitwebworker.netlify.app/](https://pdftoolkitwebworker.netlify.app/)

## Features

### Unified Workspace (PDF + Images + Blank Pages)

- **Mix documents & images freely** in a single visual grid (`.pdf`, `.jpg`, `.jpeg`, `.png`, `.webp`, `.avif`, `.gif`, and `.bmp`).
- **Insert Blank Pages** (`A4`, `Letter`, or `Match Page`, in `Portrait` or `Landscape`, 1–20 copies) at the start, end, or right after the last selected page.
- **Color-coded source badges** distinguish pages by parent file (`p.X`, `img`, or `blank`). Expandable source file chips let you select all pages from a file, remove a file, or remove all blank pages at once.
- **Drag-and-drop ingestion** across the entire workspace, alongside **+ Add PDF / Images**, **Insert Blank**, and **Clear All** controls.

### Organize, Preview & History

- **Drag-and-drop reordering** with left/right move buttons, **Reverse Order**, and filename sorting (**A→Z** / **Z→A**).
- **Duplicate pages** individually or in bulk, and **rotate** (`-90°` / `+90°`) per page, on selected pages, or across all pages.
- **High-resolution Zoom Lightbox**: renders a sharp single-page preview (up to `1400px`) on demand from the local file handle with Fit/Zoom toggle, Prev/Next navigation, Select, Rotate, Duplicate, and Remove actions.
- **Selection helpers & Undo/Redo**: `Shift+Click` range selection, **Select All / Deselect**, **Odd**, **Even**, **Invert**, **25-step Undo/Redo**, and **S / M / L** thumbnail grid density toggle.
- **Keyboard shortcuts**:
  - `R` / `Shift+R` — Rotate selected (or all) pages `+90°` / `-90°` (also rotates the active page inside the preview modal)
  - `D` — Duplicate selected pages
  - `Delete` / `Backspace` — Remove selected pages
  - `Ctrl+A` / `Cmd+A` — Toggle Select All
  - `Ctrl+Z` / `Cmd+Z` — Undo
  - `Ctrl+Y` / `Ctrl+Shift+Z` / `Cmd+Shift+Z` — Redo
  - `Esc` — Clear selection or close the open modal
  - `←` / `→` — Navigate pages inside the preview modal (or switch tabs inside tablists)

### Merge PDF & Flexible Split to ZIP

- **Merge PDF** — export all pages in the current grid order into one PDF, or **Extract Selected Only** when pages are selected.
- **Split ZIP** — bundle split outputs locally into a single `.zip` archive using `fflate` (`level: 0` store mode so already-compressed PDF streams are not wasted on re-compression):
  - **1 / PDF** — burst every page into individual PDF files.
  - **Every N** — chunk pages into fixed-size PDF documents.
  - **Ranges** — define exact output groups (e.g., `1-2, 3, 4-5`) with live validation and quick **Odd**, **Even**, and **Half & Half** presets.

### PDF Enhancements (Applied on Export)

- **Page Numbers**: 6 positions (`top`/`bottom` × `left`/`center`/`right`), 3 formats (`1`, `1 / 5`, `Page 1 of 5`), optional prefix, custom starting number, skip first page (cover), font size (`6–36 pt`), and color (`Slate`, `Black`, `Gray`).
- **Text Watermark**: custom text with quick presets (`CONFIDENTIAL`, `DRAFT`, `COPY`, `INTERNAL`), diagonal (`-45°`) or horizontal (`0°`), opacity (`5%–90%`), font size (`16–120 pt`), and color (`Gray`, `Red`, `Indigo`, `Slate`). Long text automatically scales down to stay within page bounds.
- **Rotation- & CropBox-aware layout**: page numbers and watermarks map coordinates against `/CropBox` bounds and `/Rotate` angles (`0°`, `90°`, `180°`, `270°`).
- **PDF Metadata**: populate `Title`, `Author`, `Subject`, and comma-separated `Keywords` (sets the modification date when any field is filled; empty fields are omitted).

### Image to PDF & Smart Compression

- **Magic-byte detection** preserves raw JPEG/PNG bytes untouched in `Original` mode when already upright.
- **Automatic EXIF orientation fix** decodes rotated camera photos upright before embedding (validating tags `1..8`).
- **Format normalization** converts `WebP`, `AVIF`, `GIF` (first frame), and `BMP` to PNG via `<canvas>` to preserve transparency.
- **Quality presets (default: `Compact`)**:
  - **Original** — preserves full embedded resolution.
  - **Compact** — JPEG `~80%`, max `1600px` side with white background and live size-savings indicator; falls back to the original buffer if not smaller.
  - **Small (Email)** — JPEG `~65%`, max `1200px` side re-encoded on demand at export time without overwriting the stored Original/Compact buffers in worker memory.
- **Grayscale (B&W)** toggle — shows a live preview filter in the grid and lightbox, and re-encodes image pages to black & white on export.
- **Page Layout Settings** *(image pages only; original PDF pages keep their native size)*: `A4` / `Letter` / `Fit to Image` (capped at A4 height points, `841.89 pt`), `Auto` / `Portrait` / `Landscape`, `None` / `Small` (`24pt`) / `Medium` (`42pt`) margins, and `Contain` / `Cover` fit.

### Privacy, Performance & UX Safeguards

- **100% client-side**: self-hosted `pdf.worker.min.mjs` resolves relative to SvelteKit's base path so subpath deployments work without external servers.
- **Non-blocking Web Worker with cooperative cancellation**: PDF assembly and ZIP packaging run sequentially in a dedicated worker queue (`taskQueue`), while `cancel-export` runs outside the queue using monotonic sequence counters and periodic event-loop yields—aborting long exports without discarding loaded files.
- **Worker error recovery**: `onerror` and `onmessageerror` handlers clear exporting/progress states cleanly instead of leaving stuck spinners.
- **Filename sanitization & navigation guard**: strips invalid characters from output filenames and prompts via an accessible confirmation modal before navigating away or unloading while workspace content is loaded.
- **Strict TypeScript & ESLint clean**: shared worker, panel, and modal contracts live in `src/lib/types/pdf.ts` so type-aware lint checks stay clean across Svelte 5 components.

## Tech Stack

- **[SvelteKit](https://svelte.dev) & Svelte 5 (Runes)** with `@sveltejs/adapter-static` (SPA prerendering)
- **TypeScript** (`strict: true`) & **Vite** (`worker: { format: 'es' }`)
- **[Tailwind CSS](https://tailwindcss.com)**
- **[pdf-lib](https://www.npmjs.com/package/pdf-lib)** (`MIT`) — client-side PDF assembly, page copying, rotation, blank pages, page numbers, watermarks, metadata, and image embedding
- **[pdfjs-dist](https://www.npmjs.com/package/pdfjs-dist)** (`Apache-2.0`) — local PDF thumbnail & high-res preview rendering onto `<canvas>`
- **[fflate](https://www.npmjs.com/package/fflate)** (`MIT`) — fast client-side ZIP archiving

## Getting Started

### Prerequisites

- **Node.js** `>= 22.18.0`
- **npm**

### Installation

```bash
git clone [https://github.com/bagassatriapambudi/Pdf-Toolkit.git](https://github.com/bagassatriapambudi/Pdf-Toolkit.git)
cd pdf-toolkit
npm install
```

### Copy / Update the Local PDF.js Worker

Whenever setting up from scratch without `static/pdf.worker.min.mjs` or after upgrading `pdfjs-dist`, copy the minified worker into `static/`:

**Windows (PowerShell):**

```powershell
copy node_modules\pdfjs-dist\build\pdf.worker.min.mjs static\pdf.worker.min.mjs
```

**macOS / Linux:**

```bash
cp node_modules/pdfjs-dist/build/pdf.worker.min.mjs static/pdf.worker.min.mjs
```

*(Keep `static/pdf.worker.min.mjs` excluded from ESLint parsing in `eslint.config.js` via `{ ignores: ['static/pdf.worker.min.mjs'] }`.)*

### Development & Verification

```bash
# Start dev server
npm run dev

# Format source files and README
npx prettier --write src README.md

# Type-check Svelte & TypeScript
npx svelte-check

# Lint codebase
npx eslint .

# Build static production bundle & preview
npm run build
npm run preview
```

## Project Structure

```text
pdf-toolkit/
├── src/
│   ├── lib/
│   │   ├── assets/
│   │   ├── components/
│   │   │   ├── ExportSidebar.svelte       # Tabbed Merge/Split sidebar & progress/cancel bar
│   │   │   ├── ImageSettingsPanel.svelte  # Image quality, grayscale & layout controls
│   │   │   ├── InsertBlankModal.svelte    # Modal to insert blank separator pages
│   │   │   ├── LeaveConfirmModal.svelte   # Navigation guard confirmation modal
│   │   │   ├── PageGrid.svelte            # Sortable, selectable thumbnail grid
│   │   │   ├── PagePreviewModal.svelte    # On-demand high-resolution zoom lightbox
│   │   │   ├── PdfEnhancePanel.svelte     # Page numbers, watermark & metadata controls
│   │   │   └── SourceFilesBar.svelte      # Top workspace bar & interactive source chips
│   │   ├── types/
│   │   │   └── pdf.ts                     # Shared types, UI/modal contracts & worker messages
│   │   ├── utils/
│   │   │   ├── format.ts                  # Sanitizers, byte/dimension formatters & path helpers
│   │   │   ├── imagePrep.ts               # EXIF fix, canvas conversion, Compact/Small/Grayscale
│   │   │   ├── pdfPreview.ts              # Progressive thumbnail & single-page high-res renderer
│   │   │   └── ranges.ts                  # Custom split range parser & Odd/Even/Half presets
│   │   └── workers/
│   │       └── pdf.worker.ts              # Web Worker PDF & ZIP engine (pdf-lib + fflate)
│   └── routes/
│       ├── about/
│       │   └── +page.svelte               # App overview & open-source credits
│       ├── +layout.svelte                 # Sticky header & navigation shell
│       ├── +layout.ts                     # Static prerender config (ssr = false)
│       ├── +page.svelte                   # Main unified workspace orchestrator
│       └── layout.css                     # Tailwind CSS entry
├── static/
│   ├── pdf.worker.min.mjs                 # Self-hosted PDF.js worker
│   └── robots.txt
├── eslint.config.js
├── package.json
├── prettier.config.js
├── tsconfig.json
└── vite.config.ts
```

## Notes & Current Limitations

- **Encrypted / password-protected PDFs** are not supported yet.
- **GIF files** embed only the first rendered frame.
- **Standard PDF fonts** (`Helvetica` / `Helvetica-Bold`) use WinAnsi encoding; emoji or unsupported non-Latin characters in page-number prefixes or watermarks are replaced with `?`.
- **Undo/Redo history** resets when adding new files, and removing a source file scrubs that source from existing undo/redo snapshots.
- **Memory usage**: all processing runs inside browser memory, so handling very large files depends on available device RAM.

## License

This project is licensed under the [MIT License](LICENSE) and uses open-source dependencies under their respective licenses (`pdf-lib`: MIT, `pdfjs-dist`: Apache-2.0, `fflate`: MIT).
