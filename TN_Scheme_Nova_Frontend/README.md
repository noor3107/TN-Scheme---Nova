# TN Scheme-Nova — Frontend only (no backend)

## How to run
- Easiest: double-click `index.html` — it opens in your browser and works.
- Or in VS Code: right-click `index.html` → "Open with Live Server".

No Python, no FastAPI, no database needed.

## Folder structure
- `index.html` — home page
- `entrepreneurs.html` — Entrepreneur Schemes directory
- `tn-schemes.html` — Tamil Nadu Schemes directory
- `css/` — styles
- `js/schemes-data.js` — all 106 schemes (from the old data/schemes.json)
- `js/engine.js` — replaces the backend (stats, search, eligibility check, document analysis)
- `js/app.js` — UI code
- `assets/` — images

## Internet needed only for
- Google Fonts (page still works without it)
- Tesseract.js (OCR for images) and pdf.js (reading PDFs) in Document Assist

To edit schemes, change `js/schemes-data.js`.
