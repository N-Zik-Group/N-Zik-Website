## BMad and shared workspace

- This website is a separate repository in the shared N-Zik workspace. Run website tests and Git commands here; Android, desktop and catalog changes belong in their owning repositories under their own instructions.
- Discover the nearest `_bmad/` by walking up from the working directory. In the standard layout, the enclosing workspace is the BMad root once initialized. Linked worktrees can use the main checkout or a configured `bmad.workspace` link. Reuse shared project settings rather than installing BMad again for each repository or IDE.
- Discover skills from the active tool's available skills and read their `SKILL.md`. Use `bmad` for setup, repair and routing, `bmad-build` for an implementation handed over end to end, `bmad-agent-ux-designer` for website design and UI audits, and `bmad-code-review` when a code review is requested. Follow the installed entry point and rendered workflow; do not copy old skill names or run workflow internals directly.
- Models and capabilities can have separate profiles for Codex, OpenCode and Antigravity. Use `bmad setup` in the active tool to inspect or configure that profile; do not assume another tool's models, integrations or subagents are available.
- Use `bmad setup` for BMad runtime maintenance and `bmad-customize` for BMad overrides. Do not manually edit generated internals. Resolve planning/output paths from configuration rather than assuming they are inside this website repository.
- Documentation-only maintenance can proceed directly within the authorized scope. Show the diff and checks, and obtain approval before committing or pushing unless the user already authorized that action.

Use N-Zik mobile's `AGENTS.md` and `rules/` as the reference when aligning agent conventions across the workspace. The website's own code and rules govern this repository's implementation and localization.
