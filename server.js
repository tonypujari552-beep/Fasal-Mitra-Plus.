
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Security headers and frontend compatibility
app.disable("x-powered-by");

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        upgradeInsecureRequests: null
      }
    }
  })
);

app.use(express.json({ limit: "12mb" }));

app.use(
  "/api/",
  rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false
  })
);

app.use(express.static(path.join(__dirname, "public")));

// Gemini configuration
const API_KEY =
  process.env.GEMINI_API_KEY ||
  process.env.GOOGLE_API_KEY;

const PRIMARY_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.8-flash";

const FALLBACK_MODEL =
  process.env.GEMINI_FALLBACK_MODEL ||
  "gemini-3.5-flash-lite";

const ai = API_KEY
  ? new GoogleGenAI({ apiKey: API_KEY })
  : null;

// Agricultural system instructions
const SYSTEM_PROMPT = `
You are Fasal Mitra Pro, an intelligent agricultural assistant.

YOUR RESPONSIBILITIES:

1. Help farmers understand crop diseases.
2. Analyze uploaded crop images.
3. Identify possible pests and nutrient deficiencies.
4. Suggest practical agricultural practices.
5. Help with irrigation and soil health.
6. Support Hindi, English, Kannada and other languages.
7. Reply in the farmer's selected language.
8. Use simple language.

IMAGE ANALYSIS:

- Carefully inspect visible symptoms.
- Identify the crop if possible.
- Explain possible causes.
- Mention uncertainty.
- Never claim a confirmed diagnosis from an image alone.

RESPONSE FORMAT:

Crop:
Possible problem:
Visible symptoms:
Possible causes:
Recommended next steps:
Prevention:

IMPORTANT:

- Never invent facts.
- Never guarantee a diagnosis.
- Never invent weather information.
- Never recommend unsafe chemical mixtures.
- Never invent pesticide dosages.
- Recommend local agricultural expert advice
  before important chemical treatments.
- Give clear, practical answers.
`;

// Validate uploaded images
function validateImage(imageBase64, mimeType) {
  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp"
  ];

  if (!allowedTypes.includes(mimeType)) {
    throw new Error("Unsupported image format.");
  }

  const cleanBase64 = imageBase64.replace(
    /^data:image\/[a-zA-Z0-9.+-]+;base64,/,
    ""
  );

  if (
    !cleanBase64 ||
    cleanBase64.length > 10_000_000 ||
    cleanBase64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)
  ) {
    throw new Error("Invalid or oversized image.");
  }

  return cleanBase64;
}

// Generate AI response with fallback
async function generateAIResponse(parts) {
  if (!ai) {
    throw new Error("API_KEY_MISSING");
  }

  const models = [
    ...new Set([
      PRIMARY_MODEL,
      FALLBACK_MODEL
    ])
  ];

  let lastError;

  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts
          }
        ],
        config: {
          systemInstruction: SYSTEM_PROMPT,
          temperature: 0.3,
          maxOutputTokens: 2048
        }
      });

      const answer = response.text;

      if (!answer || !answer.trim()) {
        throw new Error("Empty AI response.");
      }

      return {
        answer: answer.trim(),
        model
      };

    } catch (error) {
      lastError = error;

      console.error(
        `Gemini model ${model} failed:`,
        error.message
      );
    }
  }

  throw lastError || new Error("AI_SERVICE_UNAVAILABLE");
}

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    service: "Fasal Mitra Pro",
    status: "online",
    aiConfigured: Boolean(ai)
  });
});

// Main AI handler
async function handleAIRequest(req, res) {
  try {
    const {
      message,
      imageBase64,
      mimeType,
      language
    } = req.body || {};

    if (
      typeof message !== "string" ||
      message.trim().length === 0 ||
      message.length > 5000
    ) {
      return res.status(400).json({
        success: false,
        error: "Please enter a valid message."
      });
    }

    if (!ai) {
      return res.status(503).json({
        success: false,
        error: "AI service is not configured."
      });
    }

    const selectedLanguage =
      typeof language === "string" &&
      language.length <= 50
        ? language
        : "Auto-detect";

    const parts = [
      {
        text: `
Farmer language preference: ${selectedLanguage}

Farmer question:
${message.trim()}
`
      }
    ];

    if (imageBase64 !== undefined) {
      if (
        typeof imageBase64 !== "string" ||
        typeof mimeType !== "string"
      ) {
        return res.status(400).json({
          success: false,
          error: "Invalid image data."
        });
      }

      const cleanImage = validateImage(
        imageBase64,
        mimeType
      );

      parts.push({
        inlineData: {
          mimeType,
          data: cleanImage
        }
      });
    }

    const result = await generateAIResponse(parts);

    return res.json({
      success: true,
      answer: result.answer,
      model: result.model
    });

  } catch (error) {
    console.error("AI request error:", error);

    if (error.message === "API_KEY_MISSING") {
      return res.status(503).json({
        success: false,
        error: "AI service is not configured."
      });
    }

    if (
      error.message === "Unsupported image format." ||
      error.message === "Invalid or oversized image."
    ) {
      return res.status(400).json({
        success: false,
        error: error.message
      });
    }

    return res.status(502).json({
      success: false,
      error: "AI service temporarily unavailable. Please try again."
    });
  }
}

// API endpoints
app.post("/api/chat", handleAIRequest);
app.post("/api/analyze", handleAIRequest);

// Unknown API routes
app.use("/api", (req, res) => {
  res.status(404).json({
    success: false,
    error: "API endpoint not found."
  });
});

// Start server
app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `Fasal Mitra Pro running on port ${PORT}`
  );
});
