# Reference links (libraries and versions in use)

Rule (CLAUDE.md §4 "Libraries first"): record every library you use with its pinned version and
the docs for that version. Versions below are from `package-lock.json` (2026-11-28) unless marked
**to add** (named in a task brief, not installed yet: check npm for the current maintained version,
then update this row). "hoisted" = present in `node_modules` as a dependency of another package but
not yet declared by the workspace that needs it.

| Library | Version | Used by | Docs |
|---|---|---|---|
| TypeScript | 5.9.3 | all | https://www.typescriptlang.org/docs/handbook/2/objects.html#extending-types |
| vitest | 5.1.2 | all (tests, projects) | https://vitest.dev/guide/projects |
| tsx | 4.23.15 | engine CLI, agent, server dev | https://tsx.is |
| @types/node | 26.6.11 | all | https://www.npmjs.com/package/@types/node |
| zod | 4.6.7 | engine, agent, server | https://zod.dev (JSON Schema: https://zod.dev/json-schema) |
| openai | 6.49.0 (same version as the LiveKit plugin) | engine (LlmClient, analyzer) | https://github.com/openai/openai-node |
| dotenv | 18.0.10 | agent, server | https://github.com/motdotla/dotenv |
| @livekit/agents | 1.11.0 | agent | https://docs.livekit.io/agents/ · https://github.com/livekit/agents-js |
| @livekit/agents-plugin-openai | 1.11.0 | agent (STT, TTS) | https://github.com/livekit/agents-js |
| @livekit/agents-plugin-silero | 1.11.0 | agent (VAD) | https://github.com/livekit/agents-js |
| @livekit/agents-plugin-livekit | 1.11.0 | agent (turn detector) | https://github.com/livekit/agents-js |
| @livekit/rtc-node | 1.2.3 | agent (room, text streams) | https://github.com/livekit/node-sdks |
| livekit-server-sdk | 2.20.1 | server (AccessToken, RoomConfiguration, AgentDispatchClient) | https://github.com/livekit/node-sdks |
| livekit-server (binary) | not installed (`brew install livekit` or Docker) | local dev | https://github.com/livekit/livekit |
| fastify | 5.12.8 | server | https://fastify.dev/docs/latest/ |
| @fastify/cors | 11.4.3 | server | https://github.com/fastify/fastify-cors |
| @fastify/sse | to add (0.x) — or fastify-sse-v2 | server (SSE) | https://www.npmjs.com/package/@fastify/sse |
| fastify-sse-v2 | to add (4.x) — alternative | server (SSE) | https://www.npmjs.com/package/fastify-sse-v2 |
| pino | 10.4.0 (engine; LiveKit uses its own 8.x) | engine (turn logs) | https://getpino.io |
| fuse.js | 7.5.0 | engine (fuzzy keywords) | https://www.fusejs.io |
| compromise | to add (14.x), optional | engine (normalisation, questions) | https://github.com/spencermountain/compromise |
| wink-nlp | to add, alternative to compromise | engine | https://www.npmjs.com/package/wink-nlp |
| pure-rand | to add (8.x), only if needed | engine (seeded choice) | https://github.com/dubzzz/pure-rand |
| react / react-dom | 19.3.1 | web | https://react.dev |
| @types/react / @types/react-dom | 19.3.3 / 19.3.0 | web | https://www.npmjs.com/package/@types/react |
| vite | 8.4.0 | web | https://vite.dev/guide/ (proxy: https://vite.dev/config/server-options#server-proxy) |
| @vitejs/plugin-react | 6.3.0 | web | https://github.com/vitejs/vite-plugin-react |
| livekit-client | 2.25.0 | web | https://docs.livekit.io/reference/client-sdk-js/ · https://github.com/livekit/client-sdk-js |
| @livekit/components-react | 2.9.26 | web | https://docs.livekit.io/reference/components/react/ · https://github.com/livekit/components-js |
| @livekit/components-styles | 1.2.0 | web | https://github.com/livekit/components-js |
| @microsoft/fetch-event-source | to add (2.0.x) — or eventsource-parser | web (SSE over POST) | https://github.com/Azure/fetch-event-source |
| eventsource-parser | to add (3.x) — alternative | web | https://github.com/rexxars/eventsource-parser |
| jsdom + @testing-library/react | to add only for component tests | web | https://www.npmjs.com/package/@testing-library/react |
| Intl.Segmenter | built in (Node 22, browsers) | engine (sentences) | https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Segmenter |
| node:util parseArgs | built in (Node 22) | engine CLI | https://nodejs.org/api/util.html#utilparseargsconfig |
| node:readline | built in (Node 22) | engine CLI | https://nodejs.org/api/readline.html |
| OpenAI API (TTS `instructions`, STT models) | API | agent | https://platform.openai.com/docs/guides/text-to-speech · https://platform.openai.com/docs/guides/speech-to-text |
