// @ts-nocheck
import { useState, useRef, useEffect } from "react";
import axios from "axios";

const models = ["gpt-4.1-2025-04-14", "o3-2025-04-16", "gpt-4o-2024-08-06"];

function App() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedModel, setSelectedModel] = useState(models[0]);
  const [tools, setTools] = useState("");
  const [toolChoice, setToolChoice] = useState("auto");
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
      let parsedTools = null;
      if (tools.trim()) {
        try {
          parsedTools = JSON.parse(tools);
        } catch (err) {
          setMessages((prev) => {
            const updated = [...prev];
            updated[updated.length - 1] = {
              role: "system",
              content: "Error: Invalid JSON in tools configuration",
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
          messages: [...messages, userMessage],
          model: selectedModel,
          tools: parsedTools,
          toolChoice:
            toolChoice === "auto" ? "auto" : parsedTools ? toolChoice : null,
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let streamedContent = "";
      let buffer = "";

      const processSSEData = (data) => {
        if (data === "[DONE]") {
          reader.cancel();
          setLoading(false);
          return;
        }

        try {
          const parsed = JSON.parse(data);
          if (parsed.content) {
            streamedContent += parsed.content;
            setMessages((prev) => {
              const updated = [...prev];
              updated[updated.length - 1] = {
                role: "assistant",
                content: streamedContent,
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

          lines.forEach(line => {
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
      <div className="flex-1 flex flex-col max-w-6xl mx-auto w-full p-5">
        <div className="bg-slate-950 text-white p-5 rounded-t-lg shadow-md">
          <div className="flex gap-4 items-center">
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
            <div>
              <label className="text-sm font-medium">Tool:</label>
              <select
                value={toolChoice}
                onChange={(e) => setToolChoice(e.target.value)}
                className="ml-2 px-3 py-2 rounded border border-gray-600 bg-gray-700 text-gray-100 text-sm"
              >
                <option value="none">none</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex-1 bg-gray-800 overflow-y-auto p-5 shadow-md">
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
              <div className="whitespace-pre-wrap break-words">
                {message.content || JSON.stringify(message.tool_calls, null, 2)}
              </div>
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex gap-3 p-5 bg-gray-800 rounded-b-lg shadow-md"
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