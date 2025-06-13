import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import OpenAI from "openai";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// Regular chat endpoint (non-streaming)
app.post("/api/chat", async (req, res) => {
  try {
    const { messages, model, tools, toolChoice } = req.body;

    const completion = await openai.chat.completions.create({
      model,
      messages,
      // tools,
      // tool_choice: toolChoice,
    });

    res.json(completion);
  } catch (error) {
    console.error("OpenAI API error:", error);
    res.status(500).json({ error: error.message });
  }
});

// Streaming chat endpoint
app.post("/api/chat/stream", async (req, res) => {
  try {
    const { messages, model, tools, toolChoice } = req.body;

    // Set headers for SSE
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    const stream = await openai.chat.completions.create({
      model,
      messages,
      stream: true,
      // tools,
      // tool_choice: toolChoice,
    });

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content || "";
      if (content) {
        res.write(`data: ${JSON.stringify({ content })}\n\n`);
      }
      
      // Send finish reason when streaming is done
      if (chunk.choices[0]?.finish_reason) {
        res.write(`data: ${JSON.stringify({ finish_reason: chunk.choices[0].finish_reason })}\n\n`);
      }
    }

    res.write("data: [DONE]\n\n");
    res.end();
  } catch (error) {
    console.error("OpenAI API error:", error);
    res.write(`data: ${JSON.stringify({ error: error.message })}\n\n`);
    res.end();
  }
});

app.post("/api/models", async (req, res) => {
  try {
    const models = await openai.models.list();
    res.json(models);
  } catch (error) {
    console.error("Error fetching models:", error);
    res.status(500).json({ error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});