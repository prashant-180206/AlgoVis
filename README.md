# AlgoVis

AlgoVis is an interactive algorithm laboratory. Write JavaScript-like algorithm code, run it through a custom TypeScript interpreter, step through execution, inspect runtime state, and visualize data structures on a PixiJS canvas.

It is built with React + Vite and also ships as an optional Tauri desktop app.

![AlgoVis screenshot](docs/screenshot.png)

## Features

- **Custom interpreter** — lexer, parser, AST, runtime, and interpreter implemented in `src/core`.
- **Step-by-step debugging** — play, pause, scrub, and move backward or forward through recorded execution steps.
- **Live visualization** — arrays, objects, stacks, queues, linked lists, trees, heaps, graphs, and matrices rendered on a PixiJS canvas.
- **Runtime inspection** — scopes, call frames, variables, console output, and execution events.
- **Editable examples** — bundled data-structure and algorithm examples organized by topic.
- **Module imports** — import reusable source modules evaluated by the AlgoVis interpreter, never host JavaScript.
- **Browser and desktop** — run in the browser or package with Tauri.

## Quick Start

### Prerequisites

- Node.js compatible with the current Vite/TypeScript toolchain.
- [pnpm](https://pnpm.io/) for development and builds.
- Rust and [Tauri prerequisites](https://tauri.app/start/prerequisites/) for desktop development.

### Install and Run

```bash
pnpm install
pnpm dev
```

Open `http://localhost:1420`. The port is fixed because Tauri expects that URL.

### Build

```bash
pnpm build
```

### Desktop App

```bash
pnpm tauri dev
```

### Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Start the Vite development server. |
| `pnpm build` | Type-check and build the production bundle in `dist/`. |
| `pnpm preview` | Preview the production bundle. |
| `pnpm tauri dev` | Run the Tauri desktop app. |

## Project Structure

```text
AlgoVis/
├── docs/                  Architecture, guide, and PlantUML diagrams
├── public/modules/        Importable AlgoVis source modules
├── src/
│   ├── components/        React UI, editor, inspector, and visualization stage
│   ├── core/
│   │   ├── execution/     Execution events and trace
│   │   ├── interpreter/   AST evaluation and stepping
│   │   ├── language/      Lexer, parser, AST, tokens, source locations
│   │   ├── modules/       Source-only module registry and resolution
│   │   ├── runtime/       Values, scopes, classes, snapshots
│   │   └── visualization/ Projection, environment trees, renderers
│   └── examples/          Bundled example algorithms
├── src-tauri/             Tauri desktop shell
├── CONTRIBUTING.md
├── LICENSE
└── README.md
```

## Documentation

- [User and developer guide](docs/guide.md) — UI, application logic, language syntax, and examples.
- [Architecture](docs/architecture.md) — core architecture and extension guide.
- [PlantUML diagrams](docs/diagrams/README.md) — architecture, execution, runtime, and UI diagrams.
- [Core module reference](src/core/README.md)
- [DSA concepts in the core](README-DSA.md)
- [Tauri configuration](src-tauri/tauri.conf.json)

## Contributing

Contributions are welcome! Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, guidelines, and the pull request process. By participating, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

For security issues, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

Licensed under the [MIT License](LICENSE).
