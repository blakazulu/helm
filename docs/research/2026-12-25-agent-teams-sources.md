# Agent teams, swarms, and Claude with Codex: sources

Collected 2026-12-25. Stars, names and states (such as "archived") are from that day. Every link answered on 2026-12-29; what is behind it may have changed. What Nova built after reading them is in [DECISIONS.md](../DECISIONS.md#a-team-with-several-builders-round-95-a-the-user-2026-12-25).

## Claude and Codex talking to each other

- [openai/codex-plugin-cc](https://github.com/openai/codex-plugin-cc) (36k): OpenAI's official plugin, so Claude Code can ask Codex to review or take a task.
- [BeehiveInnovations/pal-mcp-server](https://github.com/BeehiveInnovations/pal-mcp-server) (12k): lets one agent call other models and tools.
- [raysonmeng/agent-bridge](https://github.com/raysonmeng/agent-bridge) (452): live two-way link between Claude Code and Codex.
- [zetbrush/multiagents](https://github.com/zetbrush/multiagents) (54): teams across Claude, Codex and Antigravity that message each other.
- [kanapitsas/duo-mcp](https://github.com/kanapitsas/duo-mcp) (0): each one consults the other.
- [goharanwar/claude-codex-review](https://github.com/goharanwar/claude-codex-review) (1): review rounds until approved.

## Apps and tools that run agent teams

- [ruvnet/ruflo](https://github.com/ruvnet/ruflo) (85k): swarms for Claude Code and Codex, formerly claude-flow.
- [BloopAI/vibe-kanban](https://github.com/BloopAI/vibe-kanban) (29k): task board for coding agents.
- [gastownhall/gastown](https://github.com/gastownhall/gastown) (19k): workspace for many agents.
- [gastownhall/beads](https://github.com/gastownhall/beads) (30k): task memory for coding agents.
- [OrchestratorInc/agent-orchestrator](https://github.com/OrchestratorInc/agent-orchestrator) (16k): from task to merged pull request.
- [smtg-ai/claude-squad](https://github.com/smtg-ai/claude-squad) (9k): several terminal agents side by side.
- [777genius/agent-teams-ai](https://github.com/777genius/agent-teams-ai) (2.7k): desktop app with roles and a team lead.
- [awslabs/cli-agent-orchestrator](https://github.com/awslabs/cli-agent-orchestrator) (2k): a supervisor over several agent command lines.
- [yohey-w/multi-agent-shogun](https://github.com/yohey-w/multi-agent-shogun) (1.4k): a chain of command in terminal panes.
- [Dicklesworthstone/claude_code_agent_farm](https://github.com/Dicklesworthstone/claude_code_agent_farm) (938): 20 or more Claude agents at once.
- [am-will/swarms](https://github.com/am-will/swarms) (259): planning skills that run tasks in parallel waves.
- [nwiizo/ccswarm](https://github.com/nwiizo/ccswarm) (158): repeatable workflows with a group review.

## General frameworks

- [FoundationAgents/MetaGPT](https://github.com/FoundationAgents/MetaGPT) (72k)
- [crewAIInc/crewAI](https://github.com/crewAIInc/crewAI) (62k)
- [openai/openai-agents-python](https://github.com/openai/openai-agents-python) (32k)
- [a2aproject/A2A](https://github.com/a2aproject/A2A) (27k): a protocol for agents to talk.
- [ag2ai/ag2](https://github.com/ag2ai/ag2) (5k)
- [microsoft/autogen](https://github.com/microsoft/autogen): archived.
- [openai/swarm](https://github.com/openai/swarm): a teaching example only.

## More lists

- [andyrewlee/awesome-agent-orchestrators](https://github.com/andyrewlee/awesome-agent-orchestrators)

## Official docs

- [Claude Code agent teams](https://code.claude.com/docs/en/agent-teams)
- [Codex subagents](https://developers.openai.com/codex/subagents)

## Articles and research

- [Cognition: Don't Build Multi-Agents](https://cognition.ai/blog/dont-build-multi-agents)
- [Cognition: Multi-Agents, What's Actually Working](https://cognition.ai/blog/multi-agents-working)
- [Anthropic: How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- [Anthropic: Building a C compiler with parallel Claudes](https://www.anthropic.com/engineering/building-c-compiler)
- [Claude: When to use multi-agent systems](https://claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them)
- [Cursor: Scaling long-running autonomous coding](https://cursor.com/blog/scaling-agents)
- [LangChain: How and when to build multi-agent systems](https://blog.langchain.com/how-and-when-to-build-multi-agent-systems)
- [Addy Osmani: Claude Code Swarms](https://addyosmani.com/blog/claude-code-agent-teams/)
- [Matthew Rocklin: Multi-Agent Workflows](https://matthewrocklin.com/ai-multi-agent/)
- [Microsoft: The Swarm Diaries](https://techcommunity.microsoft.com/blog/appsonazureblog/the-swarm-diaries-what-happens-when-you-let-ai-agents-loose-on-a-codebase/4501393)
- [Hacker News: lessons from running Claude Code swarms](https://news.ycombinator.com/item?id=48407998)
- [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657)
- [Why Do Agent Teams Fail Across Boundaries?](https://arxiv.org/abs/2610.19342)

## Found during the reading

- [Dicklesworthstone/mcp_agent_mail](https://github.com/Dicklesworthstone/mcp_agent_mail): mailboxes and file reservations for agents. Replaced by its Rust version.
- Vigil, fractal, hcom, Runner and ClawTeam: from awesome-agent-orchestrators, covered in the findings.

Findings from every source: [2026-12-25-agent-teams-findings.md](2026-12-25-agent-teams-findings.md)
