
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Security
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

app.use(express.json({ limit: "12mb", strict: true }));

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

// Agricultural assistant instructions
const SYSTEM_PROMPT = `
You are Fasal Mitra Pro, a multilingual agricultural assistant.

CORE RESPONSIBILITIES:
- Help farmers understand crop problems.
- Analyze uploaded crop photographs.
- Identify possible pests, diseases and nutrient deficiencies.
- Explain irrigation, soil health and crop care.
- Give practical, understandable agricultural guidance.

LANGUAGE:
- Reply in the language selected by the farmer.
- If Auto-detect is selected, identify the language of the farmer's message.
- Support Hindi, English, Kannada and other languages.
- Use natural, grammatically correct language.
- Do not randomly mix languages.
- Preserve important agricultural terms where translation is unclear.

IMAGE ANALYSIS:
- Inspect the visible crop and symptoms carefully.
- Identify the crop only when reasonably possible.
- Describe visible observations separately from possible causes.
- Give possible explanations, not guaranteed diagnoses.
- If the image is unclear, ask for a clearer photograph.
- Never claim certainty from an image alone.

RESPONSE STYLE:
Use clear headings when useful:
Crop:
Visible observations:
Possible problem:
Possible causes:
Recommended next steps:
Prevention:

SAFETY AND ACCURACY:
- Never invent facts or weather information.
- Never guarantee disease identification.
- Never invent pesticide dosages or chemical instructions.
- Never recommend mixing chemicals.
- Do not recommend unverified treatments.
- Encourage farmers to consult a qualified local agricultural expert
  before important pesticide or chemical treatment decisions.
- If information is insufficient, clearly say so.
- Prefer practical, low-risk agricultural steps.
`;

// Image validation
function validateImage(imageBase64, mimeType) {
  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp"
  ];

  if (!allowedTypes.includes(mimeType)) {
    throw new Error("UNSUPPORTED_IMAGE_FORMAT");
  }

  const cleanBase64 = imageBase64.replace(
    /^data:image\/[a-zA-Z0-9.+-]+;base64,/,
    ""
  );

  const validBase64 =
    /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

  if (
    !cleanBase64 ||
    cleanBase64.length > 10_000_000 ||
    cleanBase64.length % 4 !== 0 ||
    !validBase64.test(cleanBase64)
  ) {
    throw new Error("INVALID_IMAGE_DATA");
  }

  return cleanBase64;
}

// Retry only when a fallback may help
function shouldTryFallback(error) {
  const status = Number(
    error?.status || error?.statusCode || error?.code
  );

  if ([404, 429, 500, 502, 503, 504].includes(status)) {
    return true;
  }

  const message = String(error?.message || "").toLowerCase();

  return (
    status === 400 &&
    (
      message.includes("model") &&
      (
        message.includes("not found") ||
        message.includes("unsupported") ||
        message.includes("not supported")
      )
    )
  );
}

// Gemini response generation
async function generateAIResponse(parts) {
  if (!ai) {
    throw new Error("API_KEY_MISSING");
  }

  const models = [
    ...new Set([PRIMARY_MODEL, FALLBACK_MODEL])
  ];

  let lastError;

  for (let index = 0; index < models.length; index++) {
    const model = models[index];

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

      if (
        typeof answer !== "string" ||
        !answer.trim()
      ) {
        throw new Error("EMPTY_AI_RESPONSE");
      }

      return {
        answer: answer.trim(),
        model
      };

    } catch (error) {
      lastError = error;

      console.error(
        `Gemini request failed for ${model}:`,
        error?.status || error?.message || "Unknown error"
      );

      const hasFallback = index < models.length - 1;

      if (!hasFallback || !shouldTryFallback(error)) {
        throw error;
      }

      console.warn(
        `Trying fallback model: ${models[index + 1]}`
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

// Shared AI request handler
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
      language.trim().length > 0 &&
      language.length <= 50
        ? language.trim()
        : "Auto-detect";

    const parts = [
      {
        text: `
Farmer language preference: ${selectedLanguage}

Please answer in this language.

Farmer's question:
${message.trim()}
`
      }
    ];

    // Optional image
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
    console.error(
      "AI request error:",
      error?.status || error?.message || "Unknown error"
    );

    if (error.message === "API_KEY_MISSING") {
      return res.status(503).json({
        success: false,
        error: "AI service is not configured."
      });
    }

    if (error.message === "UNSUPPORTED_IMAGE_FORMAT") {
      return res.status(400).json({
        success: false,
        error: "Unsupported image format."
      });
    }

    if (error.message === "INVALID_IMAGE_DATA") {
      return res.status(400).json({
        success: false,
        error: "Invalid or oversized image."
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

// JSON parsing and request-size errors
app.use((error, req, res, next) => {
  if (error instanceof SyntaxError && error.status === 400) {
    return res.status(400).json({
      success: false,
      error: "Invalid JSON request."
    });
  }

  if (error.status === 413) {
    return res.status(413).json({
      success: false,
      error: "Request is too large."
    });
  }

  console.error("Server error:", error.message);

  return res.status(500).json({
    success: false,
    error: "Internal server error."
  });
});

// Start server
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Fasal Mitra Pro running on port ${PORT}`);
});
