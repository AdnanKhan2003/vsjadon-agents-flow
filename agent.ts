import {
  createAgent,
  todoListMiddleware,
  modelRetryMiddleware,
  toolRetryMiddleware,
} from "langchain";
import { createSubAgentMiddleware, StateBackend } from "deepagents";
import { MemorySaver } from "@langchain/langgraph";
import {
  searchRealEstateTool,
  discoverLinksTool,
  scrapePropertyTool,
} from "./agent-tools";

// ---------------------------------------------------------
// 1. Define Subagents
// ---------------------------------------------------------

// A specialized subagent that handles the entire pipeline
const propertyScraperSubagent = {
  name: "property_scraper",
  description:
    "Handles searching the web, extracting links, and scraping property details.",
  systemPrompt: `You are an expert real estate data assistant.
    Follow these steps in order:
    1. Use 'search_real_estate' to find search result pages.
    2. Use 'discover_property_links' on the URLs returned by the search tool.
    3. Use 'scrape_property_details' on the individual property links discovered.
    4. Provide a final summary of all the scraped properties.`,
  tools: [searchRealEstateTool, discoverLinksTool, scrapePropertyTool],
  model: "google-genai:gemini-3.5-flash",
  middleware: [],
};

// ---------------------------------------------------------
// 2. Build the Main Orchestrator Agent
// ---------------------------------------------------------

const backend = new StateBackend();
const checkpointer = new MemorySaver();

const orchestratorAgent = createAgent({
  model: "google-genai:gemini-3.5-flash",
  tools: [],
  checkpointer: checkpointer,
  middleware: [
    todoListMiddleware(),
    createSubAgentMiddleware({
      defaultModel: "google-genai:gemini-3.5-flash",
      defaultTools: [],
      subagents: [propertyScraperSubagent],
    }),
    modelRetryMiddleware({ maxRetries: 1 }),
    toolRetryMiddleware({ maxRetries: 1 }),
  ],
});

// ---------------------------------------------------------
// 3. Execution & Streaming Function
// ---------------------------------------------------------

async function runGeminiAgent() {
  console.log("Starting 3-Step Agentic Workflow...\n");

  const config = { configurable: { thread_id: crypto.randomUUID() } };

  const stream = await orchestratorAgent.stream(
    {
      messages: [
        {
          role: "user",
          content:
            "Please search for 1 BHK properties for sale in vashi. Find a search listing page, extract the individual property links, and then scrape their details to give me a final summary.",
        },
      ],
    },
    { ...config, streamMode: "values" },
  );

  for await (const chunk of stream) {
    const latestMessage = chunk.messages.at(-1) as any;

    if (latestMessage?.content) {
      console.log(`\n🤖 [Agent]: ${latestMessage.content}`);
    } else if (
      latestMessage?.tool_calls &&
      latestMessage.tool_calls.length > 0
    ) {
      const toolCallNames = latestMessage.tool_calls.map((tc: any) => tc.name);
      console.log(
        `\n⚙️  [Orchestrator Action]: Calling tools -> ${toolCallNames.join(", ")}`,
      );
    }
  }
}

// Run the script
runGeminiAgent().catch(console.error);
