export const thinkingTool = {
  type: "function",
  function: {
    name: "thinking",
    description:
      // "Use this tool to log your internal reasoning process. Call this before providing your final answer to show your chain of thought.",
      "Use this as a scratch pad for collecting your thoughts, defining detailed next actions, collect important facts and data, remind yourself of specific rules to follow and of relevant information from the rest of the conversation that will apply to your next action. Use numbered lists as needed. Be thorough and specific. Written in the same language used by the user (English, Spanish, etc.). Markdown is supported.",
    parameters: {
      type: "object",
      properties: {
        thought: {
          type: "string",
          description: "Brief one-liner version of the thought you generated.",
        },
      },
      required: ["thought"],
    },
  },
  // Handler that executes when the tool is called
  handler: (args) => {
    return { thinking: args.thought };
  },
};
