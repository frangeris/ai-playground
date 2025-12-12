import { thinkingTool } from "./thinking.js";

// Registry of all available tools
const toolsRegistry = [thinkingTool];

// Get tool definitions for OpenAI API (without handlers)
export function getToolDefinitions() {
  return toolsRegistry.map(({ handler, ...toolDef }) => toolDef);
}

// Find and execute a tool by name
export function executeTool(name, args) {
  const tool = toolsRegistry.find((t) => t.function.name === name);
  if (!tool || !tool.handler) {
    console.error(`Tool not found or no handler: ${name}`);
    return null;
  }
  try {
    const parsedArgs = typeof args === "string" ? JSON.parse(args) : args;
    console.log("calling tool:", name, parsedArgs);
    return tool.handler(parsedArgs);
  } catch (e) {
    console.error(`Failed to execute tool ${name}:`, e);
    return null;
  }
}
