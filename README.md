# Dwelve 🔍

> **Dwelve** is a full-featured academic research tool designed to extract, resolve, and export all cited DOIs and bibliography references from any scientific paper, DOI, URL, arXiv identifier, or raw text bibliography.

![License](https://img.shields.io/badge/license-ISC-blue.svg)
![Node](https://img.shields.io/badge/node-%3E%3D18.0.0-green.svg)
![Coverage](https://img.shields.io/badge/DOI%20Coverage-95%25%2B-emerald.svg)

---

## ✨ Key Features

- **Multi-Source DOI Extraction Engine**:
  - Direct DOIs (`10.1038/...`, `https://doi.org/...`)
  - arXiv Papers (`https://arxiv.org/abs/...`, `1706.03762`) with automatic citation graph resolution via OpenAlex
  - PubMed Central & Europe PMC (`PMC...`, PMID)
  - Direct Publisher Web Pages (via Highwire Press metadata & HTML scrapers)
- **Multi-Engine Resolution Hierarchy**:
  1. **OpenAlex API** (Primary high-fidelity citation graph)
  2. **arXiv API + OpenAlex Search**
  3. **Semantic Scholar Graph API**
  4. **CrossRef REST API**
  5. **Europe PMC References API**
- **Raw Text & Bibliography Extractor**:
  - Paste any unstructured bibliography section to parse embedded DOIs (`10.xxxx/...`) and enrich metadata (authors, year, title, venue).
  - 1-click Crossref search for citations that lack explicit DOIs.
- **Interactive Modern UI**:
  - Dark & light glassmorphic interface with persistent preferences.
  - Live search filter by title, author, venue, and DOI presence.
  - Sortable citation table.
- **Multi-Format Citation Export**:
  - 📄 **BibTeX** (`.bib`)
  - 📊 **CSV** (`.csv`)
  - 📑 **RIS / EndNote / Zotero** (`.ris`)
  - 📦 **JSON** (`.json`)
  - 📝 **Plain DOI List** (`.txt`)
  - 📋 One-click clipboard copy for individual DOIs or batch export.

---

## 🚀 Quick Start

### Prerequisites
- Node.js >= 18.0.0

### Installation

```bash
# Clone the repository
git clone https://github.com/your-username/Dwelve.git
cd Dwelve

# Install dependencies
npm install
```

### Running Locally

```bash
# Start the web server
npm start
```
Open [http://localhost:8085](http://localhost:8085) in your browser.

### Configuration (Gemini Citation Analysis)

Clicking any cited paper row—or clicking **Analyze All** for batched processing—analyzes its role in the original paper and its importance for supporting the paper's claims using the Gemini API configured on the server:

```bash
cp .env.example .env
# Then set GEMINI_API_KEY in .env (and optionally GEMINI_MODEL, default: gemini-3.5-flash-lite)
```

You can also provide `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) as a system environment variable. Users never need to enter an API key in the browser.

---

## ☁️ Cloud Run Deployment & Two-Project GCP Architecture

Dwelve is deployed on **Google Cloud Run** (`me-west1`) using **two separate GCP projects** intentionally:

| GCP Project | Billing Enabled? | Purpose |
| :--- | :--- | :--- |
| **`dwelve-2026`** | **No (Unbilled)** | Owns the Gemini API (`generativelanguage.googleapis.com`) and the restricted `GEMINI_API_KEY`. Keeping this project unbilled keeps Gemini API calls on the **Free Tier** ($0), because linking a billing account to the project that owns the API key automatically upgrades that key to the Paid Tier. |
| **`dwelve-app`** | **Yes** | Hosts the Cloud Run service (`dwelve`), Cloud Build, and Artifact Registry (scaling to zero on Cloud Run's Always Free tier). Receives `dwelve-2026`'s `GEMINI_API_KEY` via Cloud Run environment variables. |

> **Why this split?** On Google Cloud, Cloud Run requires a linked billing account, while Gemini API tiering (Free vs. Paid) is tied to whether the *project owning the API key* has billing enabled. Splitting hosting and the Gemini key across two projects keeps both Cloud Run and Gemini within free tiers, at the minor cost of managing two GCP projects.

### Redeploying to Cloud Run

```bash
# Deploy code updates to dwelve-app (existing Cloud Run env vars like GEMINI_API_KEY are preserved)
gcloud run deploy dwelve --project=dwelve-app --region=me-west1 --source=.

# To update environment variables explicitly later:
gcloud run services update dwelve --project=dwelve-app --region=me-west1 --update-env-vars="GEMINI_MODEL=gemini-3.5-flash-lite"
```

---

## 🧪 Testing

```bash
# Run unit tests
npm test
```

---

## 📂 Project Structure

```
Dwelve/
├── server.js               # Express API and static file server
├── package.json            # Manifest & ES module configuration
├── lib/
│   ├── extractor.js        # Multi-engine academic reference & DOI extractor
│   ├── url_parser.js       # Academic URL & identifier normalizer
│   └── text_parser.js      # Raw text DOI regex parser & Crossref search
├── public/
│   ├── index.html          # Semantic HTML5 frontend interface
│   ├── style.css           # Glassmorphic dark/light design system
│   └── app.js              # Table virtualizer, filtering, sorting, export generators
└── tests/
    ├── extractor.test.js   # Tests for URL parsing and paper scanning
    └── text_parser.test.js # Tests for raw text parsing & Crossref search
```

---

## 📄 License
ISC License.
