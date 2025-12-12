// @ts-nocheck
import { useState, useRef, useEffect } from "react";

const models = ["gpt-4.1-2025-04-14", "o3-2025-04-16", "gpt-4o-2024-08-06"];

// ThinkingBox component with expandable view and fade transitions
function ThinkingBox({ thinkingRounds }) {
  const [expanded, setExpanded] = useState(false);
  const [displayedThought, setDisplayedThought] = useState("");
  const [isTransitioning, setIsTransitioning] = useState(false);

  // Filter out empty rounds and get thoughts
  const thoughts = thinkingRounds.filter((t) => t && t.trim());
  const currentThought = thoughts[thoughts.length - 1] || "";
  const hasMultipleThoughts = thoughts.length > 1;

  // Fade transition when current thought changes
  useEffect(() => {
    if (currentThought !== displayedThought) {
      setIsTransitioning(true);
      const timeout = setTimeout(() => {
        setDisplayedThought(currentThought);
        setIsTransitioning(false);
      }, 150);
      return () => clearTimeout(timeout);
    }
  }, [currentThought, displayedThought]);

  if (!thoughts.length) return null;

  return (
    <div
      className={`mb-3 p-3 bg-gray-800 border-l-2 border-yellow-500 rounded text-sm text-gray-400 italic cursor-pointer transition-all duration-200 ${
        expanded ? "max-h-[500px]" : "max-h-32"
      } overflow-hidden`}
      onClick={() => setExpanded(!expanded)}
    >
      <div className="flex items-center justify-between text-xs text-yellow-500 font-semibold mb-1">
        <span>Thinking {hasMultipleThoughts && `(${thoughts.length} rounds)`}</span>
        <span className="text-gray-500">{expanded ? "▲ collapse" : "▼ expand"}</span>
      </div>
      {expanded ? (
        <div className="whitespace-pre-wrap overflow-y-auto max-h-[450px]">
          {thoughts.map((thought, idx) => (
            <div key={idx}>
              {idx > 0 && (
                <div className="my-2 border-t border-gray-600 pt-2 text-xs text-gray-500">
                  Round {idx + 1}
                </div>
              )}
              {idx === 0 && thoughts.length > 1 && (
                <div className="mb-1 text-xs text-gray-500">Round 1</div>
              )}
              {thought}
            </div>
          ))}
        </div>
      ) : (
        <div
          className={`whitespace-pre-wrap line-clamp-3 transition-opacity duration-150 ${
            isTransitioning ? "opacity-0" : "opacity-100"
          }`}
        >
          {displayedThought || currentThought}
        </div>
      )}
    </div>
  );
}

function App() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedModel, setSelectedModel] = useState(models[0]);
  const [modelParameters, setModelParameters] = useState({
    temperature: 1.0,
    top_p: 1.0,
    max_tokens: null,
    frequency_penalty: 0,
    presence_penalty: 0,
    seed: null,
  });
  const [systemPrompt, setSystemPrompt] = useState("");
  const [useStructuredOutput, setUseStructuredOutput] = useState(false);
  const [responseSchema, setResponseSchema] = useState("");
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!input.trim()) return;

    const userMessage = { role: "user", content: input };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setLoading(true);

    // Add assistant message with loading indicator that will be replaced with streaming content
    const assistantMessage = { role: "assistant", content: "..." };
    setMessages((prev) => [...prev, assistantMessage]);

    try {
      let parsedSchema = { name: "test_schema", schema: null };
      if (useStructuredOutput && responseSchema.trim()) {
        try {
          parsedSchema.schema = JSON.parse(responseSchema);
        } catch (err) {
          setMessages((prev) => {
            const updated = [...prev];
            updated[updated.length - 1] = {
              role: "system",
              content: "Error: Invalid JSON in response schema",
            };
            return updated;
          });
          setLoading(false);
          return;
        }
      }

      const response = await fetch("http://localhost:3001/api/chat/stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messages: [
            ...(systemPrompt
              ? [{ role: "system", content: systemPrompt }]
              : []),
            ...messages,
            userMessage,
          ],
          model: selectedModel,
          ...modelParameters,
          ...(parsedSchema
            ? {
                response_format: {
                  type: "json_schema",
                  json_schema: parsedSchema,
                },
              }
            : {}),
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let streamedContent = "";
      let thinkingRounds = [""]; // Array of thoughts per round
      let currentRound = 0;
      let buffer = "";

      const processSSEData = (data) => {
        if (data === "[DONE]") {
          reader.cancel();
          setLoading(false);
          return;
        }

        try {
          const parsed = JSON.parse(data);
          // Stream thinking chunks in real-time (organized by round)
          if (parsed.thinking_chunk !== undefined) {
            const round = parsed.thinking_round ?? currentRound;
            // Expand array if needed
            while (thinkingRounds.length <= round) {
              thinkingRounds.push("");
            }
            thinkingRounds[round] += parsed.thinking_chunk;
            currentRound = round;

            setMessages((prev) => {
              const updated = [...prev];
              updated[updated.length - 1] = {
                role: "assistant",
                content: streamedContent,
                thinkingRounds: [...thinkingRounds],
              };
              return updated;
            });
          }
          // Handle complete thinking (fallback for non-streaming)
          if (parsed.thinking) {
            thinkingRounds[currentRound] += parsed.thinking;
            setMessages((prev) => {
              const updated = [...prev];
              updated[updated.length - 1] = {
                role: "assistant",
                content: streamedContent,
                thinkingRounds: [...thinkingRounds],
              };
              return updated;
            });
          }
          if (parsed.content) {
            streamedContent += parsed.content;
            setMessages((prev) => {
              const updated = [...prev];
              updated[updated.length - 1] = {
                role: "assistant",
                content: streamedContent,
                thinkingRounds: [...thinkingRounds],
              };
              return updated;
            });
          }
          if (parsed.error) {
            throw new Error(parsed.error);
          }
        } catch (parseError) {
          console.error("Error parsing SSE data:", parseError);
        }
      };

      const readStream = async () => {
        try {
          const { value, done } = await reader.read();

          if (done) {
            if (buffer.trim()) {
              const line = buffer.trim();
              if (line.startsWith("data: ")) {
                processSSEData(line.slice(6));
              }
            }
            setLoading(false);
            return;
          }

          const chunk = decoder.decode(value, { stream: true });
          buffer += chunk;

          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          lines.forEach((line) => {
            const trimmedLine = line.trim();
            if (trimmedLine.startsWith("data: ")) {
              processSSEData(trimmedLine.slice(6));
            }
          });

          // Schedule next read
          readStream();
        } catch (error) {
          console.error("Stream reading error:", error);
          setLoading(false);
        }
      };

      // Start reading the stream
      readStream();
    } catch (error) {
      setMessages((prev) => {
        const updated = [...prev];
        updated[updated.length - 1] = {
          role: "system",
          content: `Error: ${error.message}`,
        };
        return updated;
      });
    } finally {
      setLoading(false);
    }
  };

  const clearChat = () => {
    setMessages([]);
  };

  return (
    <div className="h-screen flex flex-col bg-gray-900">
      <div className="flex-1 flex flex-col max-w-6xl mx-auto w-full p-5 overflow-hidden">
        <div className="bg-slate-950 text-white p-5 shadow-md flex-shrink-0">
          <div className="flex gap-4 items-center mb-4">
            <div>
              <label className="text-sm font-medium">Model:</label>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="ml-2 px-3 py-2 rounded border border-gray-600 bg-gray-800 text-gray-100 text-sm"
              >
                {models.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mb-4 pt-4 border-t border-gray-700">
            <label className="block text-sm text-gray-400 mb-2">
              System Prompt
            </label>
            <textarea
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="Enter a system prompt to set the assistant's behavior..."
              className="w-full px-3 py-2 text-sm bg-gray-700 text-gray-300 border border-gray-600 rounded resize-y min-h-[60px]"
            />
          </div>

          <div className="mb-4">
            <div className="flex items-center gap-2 mb-2">
              <input
                type="checkbox"
                id="structured-output"
                checked={useStructuredOutput}
                onChange={(e) => setUseStructuredOutput(e.target.checked)}
                className="w-4 h-4 text-blue-600 bg-gray-700 border-gray-600 rounded focus:ring-blue-500"
              />
              <label
                htmlFor="structured-output"
                className="text-sm text-gray-400"
              >
                Use Structured Output (JSON Schema)
              </label>
            </div>
            {useStructuredOutput && (
              <textarea
                value={responseSchema}
                onChange={(e) => setResponseSchema(e.target.value)}
                placeholder='{"name": "response", "schema": {"type": "object", "properties": {...}}}'
                className="w-full px-3 py-2 text-sm bg-gray-700 text-gray-300 border border-gray-600 rounded resize-y min-h-[80px] font-mono"
              />
            )}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Temperature: {modelParameters.temperature}
              </label>
              <input
                type="range"
                min="0"
                max="2"
                step="0.1"
                value={modelParameters.temperature}
                onChange={(e) =>
                  setModelParameters({
                    ...modelParameters,
                    temperature: parseFloat(e.target.value),
                  })
                }
                className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Top P: {modelParameters.top_p}
              </label>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={modelParameters.top_p}
                onChange={(e) =>
                  setModelParameters({
                    ...modelParameters,
                    top_p: parseFloat(e.target.value),
                  })
                }
                className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Max Tokens
              </label>
              <input
                type="number"
                placeholder="None"
                value={modelParameters.max_tokens || ""}
                onChange={(e) =>
                  setModelParameters({
                    ...modelParameters,
                    max_tokens: e.target.value
                      ? parseInt(e.target.value)
                      : null,
                  })
                }
                className="w-full px-2 py-1 text-sm bg-gray-700 text-gray-300 border border-gray-600 rounded"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Frequency Penalty: {modelParameters.frequency_penalty}
              </label>
              <input
                type="range"
                min="-2"
                max="2"
                step="0.1"
                value={modelParameters.frequency_penalty}
                onChange={(e) =>
                  setModelParameters({
                    ...modelParameters,
                    frequency_penalty: parseFloat(e.target.value),
                  })
                }
                className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Presence Penalty: {modelParameters.presence_penalty}
              </label>
              <input
                type="range"
                min="-2"
                max="2"
                step="0.1"
                value={modelParameters.presence_penalty}
                onChange={(e) =>
                  setModelParameters({
                    ...modelParameters,
                    presence_penalty: parseFloat(e.target.value),
                  })
                }
                className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">Seed</label>
              <input
                type="number"
                placeholder="None"
                value={modelParameters.seed || ""}
                onChange={(e) =>
                  setModelParameters({
                    ...modelParameters,
                    seed: e.target.value ? parseInt(e.target.value) : null,
                  })
                }
                className="w-full px-2 py-1 text-sm bg-gray-700 text-gray-300 border border-gray-600 rounded"
              />
            </div>
          </div>
        </div>

        <div className="flex-1 bg-gray-800 overflow-y-auto overflow-x-hidden p-5 shadow-md min-h-0 scrollbar-thin scrollbar-thumb-gray-600 scrollbar-track-gray-800">
          {messages.map((message, index) => (
            <div
              key={index}
              className={`inline-block mb-5 p-4 rounded-lg ${
                message.role === "user"
                  ? "bg-blue-500 text-white ml-auto"
                  : message.role === "assistant"
                  ? "bg-gray-700 text-gray-200 mr-auto"
                  : "bg-red-500 text-white mx-auto"
              }`}
              style={{
                display: "table",
                marginLeft: message.role === "user" ? "auto" : undefined,
                marginRight: message.role === "assistant" ? "auto" : undefined,
              }}
            >
              <div className="font-bold mb-1 text-xs uppercase">
                {message.role}
              </div>
              {message.thinkingRounds?.length > 0 && (
                <ThinkingBox thinkingRounds={message.thinkingRounds} />
              )}
              <div className="whitespace-pre-wrap break-words">
                {message.content || JSON.stringify(message.tool_calls, null, 2)}
              </div>
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex gap-3 p-5 bg-gray-800 shadow-md flex-shrink-0"
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder="Type your message... (Shift+Enter for new line)"
            disabled={loading}
            className="flex-1 p-3 border border-gray-600 bg-gray-700 text-gray-100 rounded resize-y min-h-[60px] text-sm"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-3 bg-blue-500 text-white rounded hover:bg-blue-600 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
          >
            Send
          </button>
          <button
            type="button"
            onClick={clearChat}
            className="px-6 py-3 bg-gray-500 text-white rounded hover:bg-gray-600 transition-colors"
          >
            Clear
          </button>
        </form>
      </div>
    </div>
  );
}

export default App;
