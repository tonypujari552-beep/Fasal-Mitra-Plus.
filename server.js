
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

app.disable("x-powered-by");

app.use(helmet());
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

const API_KEY =
  process.env.GEMINI_API_KEY ||
  process.env.GOOGLE_API_KEY;

const PRIMARY_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.8-flash";

const FALLBACK_MODEL =
  process.env.GEMINI_FALLBACK_MODEL || "";

const ai = API_KEY
  ? new GoogleGenAI({ apiKey: API_KEY })
  : null;

const SYSTEM_PROMPT = `
You are Fasal Mitra Pro, an intelligent agricultural assistant.

YOUR RESPONSIBILITIES:

1. Help farmers understand crop diseases and plant health.
2. Analyze uploaded crop images carefully.
3. Explain possible pests, diseases and nutrient deficiencies.
4. Suggest practical and safe agricultural practices.
5. Help with irrigation, soil health and crop management.
6. Support Hindi, English, Kannada and other languages.
7. Always reply in the language used by the farmer.
8. Use simple language understandable to farmers.

IMAGE ANALYSIS:

When an image is provided:
- Carefully examine visible symptoms.
- Identify the crop if possible.
- Explain visible signs.
- Give the most likely possibilities.
- Mention uncertainty when the image is insufficient.
- Never claim a disease is confirmed from an image alone.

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
- Do not invent weather information.
- Do not recommend unsafe chemical mixtures.
- Do not invent pesticide dosages.
- Recommend consulting a local agricultural expert
  before applying pesticides or other chemicals.
- Be accurate, clear and helpful.
`;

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
    cleanBase64.length > 10_000_000 ||
    cleanBase64.length === 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)
  ) {
    throw new Error("Invalid or oversized image.");
  }

  return cleanBase64;
}

async function generateAIResponse(contents) {
  if (!ai) {
    throw new Error("API_KEY_MISSING");
  }

  const models = [
    PRIMARY_MODEL,
    ...(FALLBACK_MODEL && FALLBACK_MODEL !== PRIMARY_MODEL
      ? [FALLBACK_MODEL]
      : [])
  ];

  let lastError;

  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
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
      console.error(`Model ${model} failed:`, error.message);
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

// AI chat and image analysis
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
      message.length > 5000 ||
      message.trim().length === 0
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

    const contents = [
      {
        text: `
Farmer's language preference: ${selectedLanguage}

Farmer's question:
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

      contents.push({
        inlineData: {
          mimeType,
          data: cleanImage
        }
      });
    }

    const result = await generateAIResponse(contents);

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

    if (error.message === "Unsupported image format." ||
        error.message === "Invalid or oversized image.") {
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

app.post("/api/chat", handleAIRequest);
app.post("/api/analyze", handleAIRequest);

// Handle unknown API routes
app.use("/api", (req, res) => {
  res.status(404).json({
    success: false,
    error: "API endpoint not found."
  });
});

// Start server
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Fasal Mitra Pro running on port ${PORT}`);
});
