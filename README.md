
# 🌱 Fasal Mitra Pro

AI-powered multilingual agricultural assistant for farmers.

## Features

- AI-powered agricultural assistance
- Crop disease image analysis
- Camera and gallery image upload
- Multilingual farmer support
- Hindi, English, Kannada and other languages
- Google Gemini AI integration
- Secure server-side API key handling
- Responsive web interface
- Render deployment support

## Technology Stack

- Node.js 22+
- Express.js
- Google Gemini API
- HTML, CSS and JavaScript
- Render

## Project Structure

```text
Fasal-Mitra-Pro/
├── public/
│   └── index.html
├── server.js
├── package.json
├── render.yaml
├── .env.example
├── .gitignore
├── .npmrc
├── .nvmrc
└── README.md
```

## Installation

Clone the repository:

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
```

Open the project:

```bash
cd Fasal-Mitra-Pro
```

Install dependencies:

```bash
npm install
```

Create a `.env` file using `.env.example`.

Add your Gemini API key:

```env
GEMINI_API_KEY=your_actual_api_key
```

Start the application:

```bash
npm start
```

Open in your browser:

```text
http://localhost:3000
```

## API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /api/health | Server health |
| POST | /api/chat | AI chat |
| POST | /api/analyze | Crop image analysis |

## Deployment

1. Push the project to GitHub.
2. Connect the repository to Render.
3. Create a Web Service.
4. Add `GEMINI_API_KEY` in Environment Variables.
5. Deploy the application.
6. Test `/api/health`.

## Security

- Never upload your actual API key.
- Keep `.env` private.
- Store API keys in Render Environment Variables.
- Do not expose API credentials in frontend code.

## Disclaimer

AI-generated agricultural suggestions are informational.
Image-based disease identification is not guaranteed.
Consult a qualified agricultural expert before important
pesticide or chemical treatment decisions.

## Project

Fasal Mitra Pro
