/** Provider presets shown in the AI settings form (from Accord's providerPresets.ts). Safe for the browser. */
export type Preset = { id: string; label: string; baseUrl: string; model: string; hint?: string; needsKey?: boolean };

export const CHAT_PRESETS: Preset[] = [
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", needsKey: true },
  { id: "anthropic", label: "Anthropic (Claude)", baseUrl: "https://api.anthropic.com", model: "claude-sonnet-4-5", needsKey: true, hint: "Uses the native Anthropic Messages API." },
  { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", needsKey: true },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini", needsKey: true },
  { id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", needsKey: true },
  { id: "together", label: "Together AI", baseUrl: "https://api.together.xyz/v1", model: "meta-llama/Llama-3.3-70B-Instruct-Turbo", needsKey: true },
  { id: "mistral", label: "Mistral", baseUrl: "https://api.mistral.ai/v1", model: "mistral-large-latest", needsKey: true },
  { id: "ollama", label: "Ollama (self-hosted)", baseUrl: "http://host.docker.internal:11434/v1", model: "llama3.2", hint: "Needs AI_ALLOW_PRIVATE_URLS=true on the server." },
  { id: "custom", label: "Other OpenAI-compatible", baseUrl: "", model: "", hint: "Any server with /v1/chat/completions." },
  { id: "mock", label: "Mock (testing only)", baseUrl: "", model: "mock-chat", hint: "Returns canned text. No key, no cost." },
];

export const EMBEDDING_PRESETS: Preset[] = [
  { id: "builtin", label: "Built-in (free, runs on this server)", baseUrl: "", model: "bge-small-en-v1.5", hint: "English. Course text never leaves the server. Downloaded once (about 35 MB)." },
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "text-embedding-3-small", needsKey: true, hint: "Embedding a whole course costs about a cent. Course text is sent to OpenAI." },
  { id: "custom", label: "Other OpenAI-compatible", baseUrl: "", model: "", hint: "Any server with /v1/embeddings." },
  { id: "mock", label: "Mock (testing only)", baseUrl: "", model: "mock-embed-256" },
  { id: "off", label: "Off (keyword search only)", baseUrl: "", model: "" },
];

export const SEARCH_PRESETS: Preset[] = [
  { id: "off", label: "Off", baseUrl: "", model: "" },
  { id: "tavily", label: "Tavily", baseUrl: "https://api.tavily.com", model: "", needsKey: true },
  { id: "brave", label: "Brave Search API", baseUrl: "https://api.search.brave.com", model: "", needsKey: true },
  { id: "searxng", label: "SearXNG (self-hosted)", baseUrl: "", model: "", hint: "Your SearXNG address, with JSON output enabled." },
];

export const PROVIDER_IDS = new Set([...CHAT_PRESETS, ...EMBEDDING_PRESETS, ...SEARCH_PRESETS].map((p) => p.id));
