import { GoogleGenerativeAI } from "@google/generative-ai";

const apiKey = import.meta.env.VITE_GEMINI_API_KEY?.trim();
const genAI = apiKey ? new GoogleGenerativeAI(apiKey) : null;
const model = genAI?.getGenerativeModel({ model: "gemini-2.5-flash" });

function getModel() {
  if (!apiKey) {
    throw new Error(
      "Missing Gemini API key. Add VITE_GEMINI_API_KEY to .env.local and restart the Vite dev server.",
    );
  }

  if (!model) {
    throw new Error("Gemini client could not be initialized.");
  }

  return model;
}

function formatAIError(error, action) {
  const status = error?.status;
  const message = error?.message || "";

  if (status === 400) {
    return `Error: Gemini rejected the ${action} request. Check the model name and API configuration.`;
  }

  if (status === 401 || status === 403) {
    return "Error: Gemini access was denied. Check whether the API key is valid and allowed for this app.";
  }

  if (status === 404) {
    return "Error: The selected Gemini model was not found. Verify the configured model name.";
  }

  if (status === 429 || message.includes("429")) {
    return `Error: Gemini is rate-limiting the ${action} request. Please try again in a moment.`;
  }

  if (message) {
    return `Error: ${message}`;
  }

  return `Error: Could not ${action} with Gemini. Please try again.`;
}

async function callWithRetry(fn, retries = 1) {
  try {
    return await fn();
  } catch (error) {
    if (retries > 0 && (error?.status === 429 || error?.message?.includes("429"))) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return callWithRetry(fn, retries - 1);
    }

    throw error;
  }
}

function parseEvaluationResponse(rawText) {
  let cleanedText = rawText.trim();

  if (cleanedText.startsWith("```json")) {
    cleanedText = cleanedText.slice(7).trim();
  } else if (cleanedText.startsWith("```")) {
    cleanedText = cleanedText.slice(3).trim();
  }

  if (cleanedText.endsWith("```")) {
    cleanedText = cleanedText.slice(0, -3).trim();
  }

  const parsed = JSON.parse(cleanedText);

  return {
    isCorrect: Boolean(parsed.isCorrect),
    explanation:
      typeof parsed.explanation === "string" && parsed.explanation.trim()
        ? parsed.explanation.trim()
        : "Your answer was checked successfully.",
  };
}

export async function generateQuestion(subject) {
  try {
    const activeModel = getModel();
    const prompt = `You are a teacher evaluating a student.
Please ask a single, simple, viva-like question about ${subject}.
The question should be able to be answered in a few words.
Do not include any introductory text or formatting, just return the exact string of the question.`;

    const result = await callWithRetry(() => activeModel.generateContent(prompt));
    const generatedQuestion = result.response.text().trim();

    if (!generatedQuestion) {
      throw new Error("Gemini returned an empty question.");
    }

    return generatedQuestion;
  } catch (error) {
    console.error("Error generating question:", error);
    return formatAIError(error, "generate a question");
  }
}

export async function validateAnswer(question, answer, subject) {
  try {
    const activeModel = getModel();
    const prompt = `You are an encouraging and fair teacher for a ${subject} class.

The question you asked the student was: "${question}"
The student answered: "${answer}"

Evaluate the student's answer. Is it conceptually accurate and close enough to the real answer?
It doesn't have to be perfect, just demonstrate correct understanding.

Respond STRICTLY with a simple JSON object in exactly this format without markdown code blocks:
{
  "isCorrect": true,
  "explanation": "A short 1-2 sentence explanation of why it is correct or incorrect, being encouraging."
}`;

    const result = await callWithRetry(() => activeModel.generateContent(prompt));
    return parseEvaluationResponse(result.response.text());
  } catch (error) {
    console.error("Error validating answer:", error);
    return {
      isCorrect: false,
      explanation: formatAIError(error, "evaluate your answer"),
    };
  }
}
