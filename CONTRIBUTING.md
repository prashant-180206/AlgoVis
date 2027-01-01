# Contributing to AlgoVis

Thanks for your interest in improving AlgoVis! Contributions of all sizes are welcome, including bug reports, documentation improvements, new example algorithms, visualization refinements, and core interpreter work.

Please read this guide before opening an issue or pull request.

## Code of Conduct

By participating in this project, you agree to follow our [Code of Conduct](CODE_OF_CONDUCT.md). Be respectful, constructive, and collaborative.

## Reporting Bugs and Requesting Features

- Search [existing issues](https://github.com/prashant-180206/AlgoVis/issues) before opening a new one.
- Use the issue templates when available.
- For bugs, include:
  - A clear description of the problem and expected behavior.
  - Steps to reproduce, including the algorithm source code if relevant.
  - Your operating system and whether you are using the browser app or the Tauri desktop app.
  - Screenshots or error messages where helpful.
- For security vulnerabilities, **do not open a public issue**. Follow [SECURITY.md](SECURITY.md) instead.

## Development Setup

### Prerequisites

- Node.js compatible with the current Vite/TypeScript toolchain.
- [pnpm](https://pnpm.io/) for browser development, builds, and Tauri workflows.
- Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) if you want to work on the desktop shell.

### Getting Started

```bash
pnpm install
pnpm dev
```

Vite serves the app at `http://localhost:1420`. The port is fixed because Tauri expects that URL, so stop any process already using port 1420 before starting the app.

Useful commands:

| Command | Description |
| --- | --- |
| `pnpm dev` | Start the Vite development server. |
| `pnpm build` | Type-check and build the production bundle in `dist/`. |
| `pnpm preview` | Preview the production build. |
| `pnpm tauri dev` | Run the desktop app with the Tauri shell. |

Run `pnpm build` before submitting a pull request that touches TypeScript, React, styles, or `src/core`.

## Project Layout

- `src/core/` — lexer, parser, AST, interpreter, runtime, modules, and visualization projector.
- `src/components/` and `src/App.tsx` — React UI, Monaco editor integration, timeline controls, and panels.
- `src/workspace/` — browser and Tauri workspace abstractions.
- `src/examples/` — example algorithm programs grouped by topic.
- `src-tauri/` — Tauri desktop shell.
- `docs/` — architecture documentation and PlantUML diagrams.

See the [README](README.md) and [architecture documentation](docs/architecture.md) for more detail.

## Development Guidelines

- Keep language behavior inside `src/core`; do not implement interpreter semantics in React components.
- Keep runtime state explicit and snapshot-safe.
- Add source locations to new AST nodes and parser errors.
- Add runtime copy support for every new mutable value type.
- Use stable object IDs in visualization data.
- Emit execution events for operations that need timeline or animation visibility.
- Record a `Runtime.recordStep()` entry for new statement types so the step debugger can pause there.
- Keep PixiJS and Canvas renderers independent from runtime classes.
- Do not special-case user class names in the projector; use `registerClassRenderer()` for class-specific visuals.
- Keep imported modules in source form and evaluate them through the AlgoVis interpreter. Never use host `eval` or dynamic JavaScript execution.
- Keep changes focused. Avoid unrelated formatting or refactoring in the same pull request.
- Follow the existing code style and naming conventions.

## Adding Examples

Example programs live under `src/examples/`, grouped by category. If you add a new example:

1. Place it in the most relevant category folder.
2. Register it in `src/examples/index.ts` if required.
3. Make sure it runs in the browser app and displays meaningful visualization steps.
4. Keep comments concise and educational.

## Commit and Pull Request Guidelines

- Use clear, descriptive commit messages.
- Rebase or merge the latest `main` branch before submitting if possible.
- Keep pull requests small and focused.
- Fill out the pull request template, describing what changed and how it was tested.
- Link related issues using `Closes #123` or `Fixes #123`.
- Update documentation when behavior, setup, or architecture changes.

## License

By contributing to AlgoVis, you agree that your contributions will be licensed under the [MIT License](LICENSE).
