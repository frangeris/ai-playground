import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import OpenAI from "openai";
import { getToolDefinitions, executeTool } from "./tools/index.js";

dotenv.config();

const app = express();

// Simple loading indicator
const loader = {
  interval: null,
  start() {
    process.stdout.write("Waiting for OpenAI");
    this.interval = setInterval(() => process.stdout.write("."), 500);
  },
  stop() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
      console.log(" done");
    }
  },
};
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// Streaming chat endpoint
app.post("/api/chat/stream", async (req, res) => {
  try {
    const { messages, model, response_format, ...rest } = req.body;

    // Set headers for SSE
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    const tools = getToolDefinitions();
    const params = {
      model,
      messages,
      stream: true,
      tools,
      tool_choice: "auto",
    };

    if (response_format && response_format.json_schema?.schema) {
      params.response_format = response_format;
    }

    let conversationMessages = [...messages];
    let continueLoop = true;

    let thinkingRound = 0;

    while (continueLoop) {
      const toolCalls = {}; // Track multiple tool calls by index
      const streamedLengths = {}; // Track streamed thinking length per index
      let firstChunk = true;
      let sentThinkingStart = false;
      loader.start();

      const stream = await openai.chat.completions.create({
        ...params,
        messages: conversationMessages,
      });

      for await (const chunk of stream) {
        if (firstChunk) {
          loader.stop();
          firstChunk = false;
        }
        const answer = chunk.choices[0];
        const delta = answer?.delta;

        // Handle tool calls - collect all by index and stream thinking in real-time
        if (delta?.tool_calls) {
          for (const toolCall of delta.tool_calls) {
            const idx = toolCall.index;
            if (!toolCalls[idx]) {
              toolCalls[idx] = { id: null, name: "", arguments: "" };
            }
            if (toolCall.id) {
              toolCalls[idx].id = toolCall.id;
            }
            if (toolCall.function?.name) {
              toolCalls[idx].name = toolCall.function.name;
            }
            if (toolCall.function?.arguments) {
              toolCalls[idx].arguments += toolCall.function.arguments;

              // Stream thinking content in real-time as it's generated
              if (toolCalls[idx].name === "thinking") {
                // Send separator before new thinking round (not the first)
                if (!sentThinkingStart && thinkingRound > 0) {
                  res.write(`data: ${JSON.stringify({ thinking_separator: true })}\n\n`);
                  sentThinkingStart = true;
                }

                // Try to parse complete JSON first, fallback to regex extraction
                let text = "";
                try {
                  const parsed = JSON.parse(toolCalls[idx].arguments);
                  text = parsed.thought || "";
                } catch {
                  // Partial JSON - extract with regex
                  const args = toolCalls[idx].arguments;
                  const match = args.match(/"thought"\s*:\s*"([\s\S]*)/);
                  if (match) {
                    text = match[1].replace(/"\s*\}?\s*$/, "");
                    // Unescape JSON string characters
                    text = text
                      .replace(/\\n/g, "\n")
                      .replace(/\\t/g, "\t")
                      .replace(/\\"/g, '"')
                      .replace(/\\\\/g, "\\");
                  }
                }

                // Only send new content
                const lastLen = streamedLengths[idx] || 0;
                if (text.length > lastLen) {
                  const newChunk = text.slice(lastLen);
                  streamedLengths[idx] = text.length;
                  if (!sentThinkingStart) sentThinkingStart = true;
                  res.write(
                    `data: ${JSON.stringify({
                      thinking_chunk: newChunk,
                      thinking_round: thinkingRound
                    })}\n\n`
                  );
                }
              }
            }
          }
        }

        // When tool calls are complete, execute all in parallel
        if (answer?.finish_reason === "tool_calls") {
          const toolCallArray = Object.values(toolCalls);

          // Execute all tools in parallel
          const results = await Promise.all(
            toolCallArray.map(async (tc) => {
              const result = executeTool(tc.name, tc.arguments);
              // Send result to client (skip thinking - already streamed)
              if (result && tc.name !== "thinking") {
                res.write(`data: ${JSON.stringify(result)}\n\n`);
              }
              return { toolCall: tc, result };
            })
          );

          // Add assistant message with all tool calls
          conversationMessages.push({
            role: "assistant",
            tool_calls: toolCallArray.map((tc) => ({
              id: tc.id,
              type: "function",
              function: {
                name: tc.name,
                arguments: tc.arguments,
              },
            })),
          });

          // Add all tool results to conversation
          for (const { toolCall, result } of results) {
            conversationMessages.push({
              role: "tool",
              tool_call_id: toolCall.id,
              content: JSON.stringify(result || { success: true }),
            });
          }

          // Increment thinking round if thinking was used
          if (toolCallArray.some((tc) => tc.name === "thinking")) {
            thinkingRound++;
          }

          // Continue loop to get actual response
          break;
        }

        // Handle regular content
        const content = delta?.content || "";
        if (content) {
          res.write(`data: ${JSON.stringify({ content })}\n\n`);
        }

        // Send finish reason when streaming is done (not tool_calls)
        if (answer?.finish_reason && answer.finish_reason !== "tool_calls") {
          res.write(
            `data: ${JSON.stringify({ finish_reason: answer.finish_reason })}\n\n`
          );
          continueLoop = false;
        }
      }
    }

    res.write("data: [DONE]\n\n");
    res.end();
  } catch (error) {
    loader.stop();
    console.error("OpenAI API error:", error);
    res.write(`data: ${JSON.stringify({ error: error.message })}\n\n`);
    res.end();
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
