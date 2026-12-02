# AlgoVis

AlgoVis is an interactive algorithm language laboratory. It lets users write a small JavaScript-like algorithm language, execute it through a custom TypeScript interpreter, inspect runtime environments and call frames step by step, and visualize data structures on a PixiJS surface.

The project is a React + Vite application with an optional Tauri desktop shell.

## What It Does

AlgoVis is built around one observable execution pipeline:

```text
Editor source
  -> Lexer
  -> Parser
  -> AST
  -> Interpreter
  -> Runtime snapshots, step timeline, and execution events
  -> Visualization projector
  -> PixiJS renderer and runtime inspector
```

The interpreter is not the browser's JavaScript engine. The editor uses JavaScript syntax highlighting, but source code is tokenized, parsed, and executed by `src/core`.

## Current UI

The main screen has two workspace modes, switched from the header:

- **Edit**: the file explorer, code editor, execution toolbar, and bottom runtime panel are available. The visualization stage is not mounted.
- **Visualize**: only the code editor and live visualization are shown, and the editor keeps the current execution line in view automatically. File explorer and bottom panels are hidden.

The screen is built from six connected areas.

### 1. Project header

The header identifies the AlgoVis laboratory, reports core/lexer status, and provides the settings entry point reserved for future configuration.

### 2. Algorithm editor

`src/components/CodeEditor.tsx` wraps Monaco Editor.

It provides:

- JavaScript-like syntax highlighting.
- Monaco diagnostics and IntelliSense configuration.
- An AlgoVis dark theme.
- Line numbers, smooth scrolling, two-space tabs, and no minimap.
- A current-line decoration and gutter marker that follow the selected execution step.
- A compact source excerpt for the statement being executed.
- Parser/lexer and runtime errors displayed below the editor.
- Source line count and the `Algorithm.js` identity used by the UI.

The editor value is React state owned by `App.tsx`. Every source change creates a new lexer, parser, and interpreter instance.

### 3. Execution toolbar

The toolbar is implemented in `App.tsx` and provides:

- `Play` / `Pause`: animate through the recorded statement timeline at the selected speed.
- Previous / Next: move backward or forward one statement. Keyboard arrows do the same when focus is outside the editor.
- `Run to end`: execute the program and jump to the final step. Running again after completion restarts from the beginning.
- `Reset`: clear the interpreter and restore the initial `READY` snapshot.
- Speed slider: controls the playback interval from 900 ms to 150 ms per step.
- Timeline slider: scrub every recorded statement step, including nested loop and function statements.
- Status readout: current line, latest event type, and step position.
- Module status and reload control when the program imports source modules. Execution controls wait for imports to finish loading.

The step controls operate on `Interpreter.steps`, a pre-recorded timeline of `RuntimeSnapshot`s. Browsing the timeline does not mutate the interpreter state.

### 4. Live visualization

`src/components/VisualizationStage.tsx` hosts the PixiJS renderer.

Only bindings declared with `let vis` are projected; ordinary variables stay available to the interpreter and runtime inspector but do not appear on the stage. Destructuring is supported, so `let vis { root } = tree` marks each bound name. The full environment list is still projected so call frames and nested block scopes keep their parent chain; only the variable rows are filtered.

Plumbing helpers can be hidden from the visualization without changing execution:

```js
novis function swap(items, left, right) {
  let temp = items[left];
  items[left] = items[right];
  items[right] = temp;
}
```

`novis` is only valid before a `function` declaration. The helper still runs and mutates values normally; its call frame and local block scopes are simply omitted from the stage.

It displays:

- Nested environment blocks (global, module, function, and block scopes) with their visualized variable bindings. Ancestor scopes remain visible as dim context, so nested blocks read as blocks inside blocks.
- Arrays with indexed tiles and active-index highlighting.
- Generic objects and class instances as field panels. Linked nodes and other references are projected recursively and cycle-safely.
- A step number and active operation footer.

`Stack`, `Queue`, `LinkedList`, and other user classes use the same generic instance projection. There is no class-name special case in the projector; add a class-specific visual with the renderer registry when generic fields are not enough.

The canvas supports:

- Pointer dragging to pan.
- Wheel movement to pan.
- Fit visualization to reset the viewport manually.
- Fullscreen mode for the visualization surface.

The view fits itself once when the first visualized content appears. It no longer re-fits automatically on later steps or panel resizes, so manual panning and zooming stay under user control.

`src/core/visualization/PixiRenderer.ts` builds the PixiJS scene graph from the projected state. It does not read scopes or runtime values directly. `CanvasRenderer.ts` is retained as a flat Canvas 2D fallback. `VisualizationStage` accepts an optional `configureRenderer` callback so class-specific Pixi renderers can be registered during initialization.

Well-known data-structure classes are visualized purely by class name through `src/core/visualization/ClassVisualizers.ts` — no interpreter built-ins or script registration needed. `Stack` (any casing) renders LIFO tiles with a TOP marker, `Queue`/`Deque` render front/rear tiles, `LinkedList`/`List` renders a node chain by reconstructing it from projected path labels (`<list>.head.next…`), `Heap`/`MinHeap`/`MaxHeap`/`PriorityQueue` render the backing array as a indexed tree, `Tree`/`BST`/`BinarySearchTree` renders an in-order binary tree layout from `<tree>.root.left…` paths, and `ListNode`/`TreeNode`/`Graph` have dedicated cards. Nested objects belonging to such an instance (its `items` array, its `root` nodes) are absorbed into the class card instead of being drawn as duplicate tiles. `VisualizationStage` registers these defaults before calling `configureRenderer`, so custom registrations can override any name. Only `let vis` bindings are projected, and the fit view button is manual after the first fit.

### 5. Runtime inspector

`src/components/RuntimeInspector.tsx` displays the runtime snapshot independently from the PixiJS stage.

It shows:

- The active environment forest, with nested blocks inside their parent scopes and an option to reveal retained scopes.
- Module, function, and block scope context, including inactive ancestors that own the bindings used by the active frame.
- Runtime types, formatted values, and object/class metadata.
- Variables changed by the previous step highlighted in amber.
- Host built-ins such as `console`, `Number`, `String`, and `Array`, hidden by default.
- Active call frames, locals, call-line information, and collapsible returned frames.
- Event count and current event step.

This panel is intended for precise inspection. The PixiJS stage is intended for spatial and structural understanding.

### 6. Execution feed

`src/components/ExecutionFeed.tsx` shows two synchronized views of the selected snapshot:

- Console output collected from `WRITE` events, with the source line for each entry.
- The most recent execution events (`STATEMENT`, `READ`, `COMPARE`, `CALL`, `RETURN`, `ERROR`, and `PROGRAM_FINISHED`).

Both views are cumulative up to the selected step, so scrubbing the timeline also rewinds console output and the event trace.

## Running the project

### Requirements

- Node.js compatible with the current Vite/TypeScript toolchain.
- pnpm for browser development, builds, and Tauri workflows.
- Rust and Tauri prerequisites for desktop development.

### Install dependencies

```powershell
pnpm install
```

The repository contains `pnpm-lock.yaml`. Keep it updated when dependency changes are made.

### Start the browser app

```powershell
pnpm dev
```

Vite serves the app at `http://localhost:1420`.

The port is intentionally strict because Tauri expects the fixed development URL. If port 1420 is already occupied, stop the existing Vite process before starting another one.

### Build the application

```powershell
pnpm build
```

This runs TypeScript checking first and then creates the Vite production bundle in `dist/`.

### Preview the production bundle

```powershell
pnpm preview
```

### Run Tauri

```powershell
pnpm tauri dev
```

The Tauri configuration starts the frontend using `pnpm dev`, loads `http://localhost:1420`, and packages the Vite `dist/` directory. Use the browser workflow when only frontend behavior is being developed; use Tauri when validating the desktop shell.

## Project structure

```text
AlgoVis/
├── docs/
│   ├── architecture.md       Core architecture and extension guide
│   └── ...
├── public/
│   └── modules/              Importable AlgoVis source modules
├── src/
│   ├── App.tsx               UI composition and execution coordination
│   ├── App.css               Application-level styling
│   ├── components/
│   │   ├── CodeEditor.tsx    Monaco editor surface
│   │   ├── ExecutionFeed.tsx Console output and event trace
│   │   ├── RuntimeInspector.tsx
│   │   ├── VisualizationStage.tsx
│   │   └── ui/               Reusable button, card, badge, separator UI
│   └── core/
│       ├── execution/        Events and execution trace
│       ├── interpreter/       AST evaluation, stepping, module evaluation
│       ├── language/          Lexer, parser, tokens, AST, locations
│       ├── modules/           Source-only module registry and URL resolution
│       ├── runtime/           Values, scopes, classes, snapshots
│       └── visualization/     Snapshot projection, environment trees, Pixi drawing
├── src-tauri/                Rust/Tauri desktop shell
├── index.html                Vite HTML entry point
├── package.json              Scripts and dependencies
├── tsconfig.json             TypeScript application config
├── vite.config.ts            Vite, React, Tailwind, and Tauri dev config
└── README.md                 This project guide
```

See [docs/architecture.md](docs/architecture.md) for the detailed core reference.

## Application logic

### Source parsing

`App.tsx` owns the editable source. The `useMemo` parsing boundary performs:

1. `new Lexer(source).tokenize()`.
2. `new Parser(tokens).parse()`.
3. `new Interpreter(program, new Runtime(), modules)`.

Any lexer or parser error is stored as a UI error and prevents execution controls from running an invalid program.

### Source modules

Programs can import reusable classes from JavaScript-like source files:

```js
import { Stack } from "./modules/structures.js";
import * as structures from "./modules/structures.js";
import "./modules/setup.js";
```

`App.tsx` scans the parsed program for import declarations, fetches each module, validates it with the AlgoVis parser, and recursively loads nested imports. Module URLs are resolved relative to the importing module, with the page URL as the base for the entry program. The sample structures live in `public/modules/structures.js`, so `./modules/structures.js` works in development and in the production bundle.

Imports are interpreted by AlgoVis; module source is never executed by the browser's JavaScript engine. All top-level module declarations are implicitly exported, and an optional `export` keyword is accepted for readability. Named imports, aliases, namespace imports, and side-effect imports are supported. Imported bindings are copied values rather than live bindings.

Module top-level execution suppresses timeline steps and execution events so module setup does not appear in the main program trace. Imported module scopes are retained and shown as `module` environments when they are active context for a frame. Use the module status/reload control in the header after editing a module file; playback is disabled while imports are loading.

### Execution, steps, and history

The interpreter owns a `Runtime`. It emits execution events, updates scopes and values, and records two synchronized histories:

- `Runtime.snapshots`: a fine-grained snapshot for every observable event (`READ`, `WRITE`, `COMPARE`, `CALL`, and so on).
- `Runtime.steps`: a statement-level playback timeline. One snapshot is captured before each statement executes, including statements nested in blocks, loops, and function bodies. Loop conditions add one entry per iteration, and the runtime records a final entry after completion or failure.

`Interpreter.steps` exposes the timeline. `App.tsx` stores the current snapshot and a cursor into it; play, pause, previous/next, and the timeline slider only move that cursor. The first `Next` action builds the full trace if needed and then advances one statement at a time. The selected snapshot's `currentLocation` drives the Monaco line highlight, while its events drive the console and execution-trace panels.

A snapshot contains:

- Global variables.
- All retained environments and parent links.
- Active call frames.
- Returned frame history.
- Event trace.
- Current source location.
- Step index.

### Visualization data flow

`VisualizationProjector` converts a `RuntimeSnapshot` into serializable `VisualizationState`:

```text
RuntimeSnapshot
  -> VisualEnvironment[] (nested with EnvironmentTree)
  -> VisualArray[] / VisualInstance[] / VisualObject[]
  -> PixiRenderer
```

The renderer receives no AST nodes, scopes, React state, or mutable runtime objects. Environment trees are built from parent IDs, and object projection is identity-based and cycle-safe, so shared references and linked structures do not recurse forever. This separation allows future Queue, LinkedList, Tree, or graph renderers to be added without changing the interpreter. Host bindings such as `console` are flagged as built-ins and filtered from the visualization.

### Adding class-specific visuals

Both renderers expose a class renderer registry:

```ts
renderer.registerClassRenderer("Queue", (context, object, x, y, width, height) => {
  // PixiRenderer: add Graphics or Text nodes to context.container.
});
```

Register it when the stage is created:

```tsx
<VisualizationStage
  visualization={visualization}
  stepIndex={stepIndex}
  stepCount={steps.length}
  configureRenderer={(renderer) => {
    renderer.registerClassRenderer("Queue", drawQueue);
  }}
/>
```

Runtime behavior belongs in `src/core/runtime` and `src/core/interpreter`. Drawing behavior belongs in `src/core/visualization`. User classes are never special-cased by name in the projector.

## Current language example

The starter program demonstrates imports, loops, arrays, instance fields, method calls, mutation, output, and `let vis`:

```js
import { Stack } from "./modules/structures.js";

let vis numbers = [5, 2, 9, 1, 7, 3];
let vis total = 0;

for (let index = 0; index < numbers.length; index++) {
  total += numbers[index];
  console.log("running total", total);
}

let vis stack = new Stack();
stack.push(10);
stack.push(20);
let top = stack.pop();
console.log("top", top, "total", total);
```

`vis` is a keyword that may only follow `let`. It marks the declared binding (or every name in a destructuring pattern) as visible in the visualization. Use it for the structures and values you want to watch; leave loop counters and temporary values unmarked to keep the stage focused. `novis function name(...) { ... }` is the function-level counterpart: the helper still executes normally, but its call frame and local scopes are omitted from the visualization.

`public/modules/structures.js` also provides `Queue`, `ListNode`, `LinkedList`, and `TreeNode` as examples for custom data-structure programs.

The desktop app also ships a folder-wise example library: every example is a real `.js` file under `src/examples/` (grouped by concept — sorting, stacks & queues, linked lists, trees, graphs, dynamic programming, backtracking, math/matrix/vector), bundled with Vite's `?raw` import and exported by `src/examples/index.ts`. On startup it writes them as real `.js` files (paths keep their folder structure) into the app's AppData `examples` folder (`ensure_examples_dir` in `src-tauri/src/lib.rs`) and opens that folder as the default workspace, so every app user starts with a browsable, editable example tree. Files already on disk are preserved so user edits survive app updates. Classes are visualized by name — a `class Stack` renders as a stack card, `class MinHeap` as a heap tree, `class Graph` as a polygon of nodes and edges, `class Matrix` as a grid — via the registry in `src/core/visualization/ClassVisualizers.ts`; the interpreter has no data-structure builtins. Cards are sized to their content, wrap into rows instead of stretching into wide rectangles, and nested parts (a stack's items array, a graph's adjacency lists, matrix rows) are absorbed into their class card instead of taking up extra canvas space.

## Development conventions

- Keep language behavior inside `src/core`; do not implement interpreter semantics in React components.
- Keep runtime state explicit and snapshot-safe.
- Add source locations to new AST nodes and parser errors.
- Add runtime copy support for every new mutable value type.
- Use stable object IDs in visualization data.
- Emit events for operations that need timeline or animation visibility.
- Record a `Runtime.recordStep()` entry for new statement types so the step debugger can pause there.
- Keep PixiJS and Canvas renderers independent from runtime classes.
- Do not special-case user class names in the projector; use `registerClassRenderer()` for class-specific visuals.
- Keep imported modules in source form and evaluate them through the AlgoVis interpreter, never host `eval` or dynamic JavaScript execution.
- Prefer focused changes and run `pnpm build` after core or UI changes.

## Related documentation

- [Core architecture](docs/architecture.md)
- [Core module reference](src/core/README.md)
- [Tauri configuration](src-tauri/tauri.conf.json)
- [Package scripts and dependencies](package.json)
- [PlantUML diagrams](docs/diagrams/README.md)

## PlantUML Diagrams

All PlantUML source files live in `docs/diagrams/`. Install `plantuml.jar` at `~/plantuml.jar`, then render:

```powershell
java -jar ~/plantuml.jar "docs\diagrams\*.plantuml"
```

### 01. High-Level Architecture (Component)

```plantuml
@startuml
!theme cerulean

title AlgoVis High-Level Architecture

package "User Interface Layer" {
  rectangle "App.tsx\n(React + Vite)" as App
  rectangle "CodeEditor.tsx\n(Monaco Editor)" as CodeEditor
  rectangle "VisualizationStage.tsx\n(PixiJS Renderer)" as VisStage
  rectangle "RuntimeInspector.tsx" as RuntimeInspector
  rectangle "ExecutionFeed.tsx\n(Console + Event Trace)" as ExecutionFeed
  rectangle "FileExplorer.tsx" as FileExplorer
  rectangle "BottomPanel.tsx" as BottomPanel
  rectangle "Navbar.tsx\n(Workspace Mode Switch)" as Navbar
}

package "Core Language Engine (TypeScript)" {
  rectangle "Lexer\n(src/core/language/Lexer.ts)" as Lexer
  rectangle "Parser\n(src/core/language/Parser.ts)" as Parser
  rectangle "AST Nodes\n(src/core/language/Ast.ts)" as AST
  rectangle "Interpreter\n(src/core/interpreter/Interpreter.ts)" as Interpreter
  rectangle "Runtime\n(src/core/runtime/Runtime.ts)" as Runtime
  rectangle "Scope & Environments\n(src/core/runtime/Scope.ts)" as Scope
  rectangle "Runtime Values\n(src/core/runtime/Values.ts)" as Values
  rectangle "Runtime Classes\n(src/core/runtime/RuntimeClass.ts)" as RuntimeClasses
  rectangle "ModuleRegistry\n(src/core/modules/ModuleRegistry.ts)" as ModuleRegistry
  rectangle "ExecutionEvent & Trace\n(src/core/execution/ExecutionEvent.ts)" as Events
}

package "Visualization" {
  rectangle "VisualizationProjector\n(src/core/visualization/VisualizationState.ts)" as Projector
  rectangle "EnvironmentTree\n(src/core/visualization/EnvironmentTree.ts)" as EnvTree
  rectangle "PixiRenderer\n(src/core/visualization/PixiRenderer.ts)" as PixiRenderer
  rectangle "ClassVisualizers\n(src/core/visualization/ClassVisualizers.ts)" as ClassVisualizers
  rectangle "CanvasRenderer\n(src/core/visualization/CanvasRenderer.ts)" as CanvasRenderer
}

package "Desktop Shell (Tauri + Rust)" {
  rectangle "Tauri Window\n(src-tauri/src/main.rs)" as TauriWindow
  rectangle "Workspace Provider\n(src-tauri/src/lib.rs)" as WorkspaceProvider
  rectangle "Examples Library\n(ensure_examples_dir)" as ExamplesLib
}

package "External Assets" {
  folder "public/modules/*.js\n(Importable AlgoVis modules)" as Modules
  folder "src/examples/*.js\n(Bundled example library)" as Examples
}

App --> CodeEditor : owns source state
App --> VisStage : feeds VisualizationState
App --> RuntimeInspector : shows snapshot
App --> ExecutionFeed : shows events
App --> FileExplorer : workspace tree
App --> BottomPanel : inspector + feed
App --> Navbar : mode toggle

App --> Lexer : new Lexer(source).tokenize()
App --> Parser : new Parser(tokens).parse()
App --> Interpreter : new Interpreter(program, runtime, modules)
App --> ModuleRegistry : register module sources
App --> Projector : projector.project(snapshot)

Lexer --> AST : Token[]
Parser --> AST : Program AST
Interpreter --> Runtime : evaluates against
Interpreter --> ModuleRegistry : resolve imports
Interpreter --> Events : emit execution events
Interpreter --> Scope : create child scopes
Interpreter --> Values : instantiate values
Interpreter --> RuntimeClasses : class method dispatch

Runtime --> Scope : register scopes
Runtime --> Values : copy values for snapshots
Runtime --> Events : record trace
Runtime --> ClassVisualizers : class name lookup

Projector --> EnvTree : build nested environment forest
Projector --> PixiRenderer : render scene graph
Projector --> CanvasRenderer : flat 2D fallback
Projector --> ClassVisualizers : class-specific drawing

TauriWindow --> App : loads http://localhost:1420
WorkspaceProvider --> App : read/write workspace files
ExamplesLib --> Modules : write example .js files to AppData

Modules --> ModuleRegistry : fetch module source text
Examples --> ExamplesLib : bundled with Vite ?raw import

note right of App
  React owns UI state only.
  Core is framework-independent TypeScript.
  No host eval() or browser JS engine
  is used for AlgoVis source execution.
end note

@enduml
```

### 02. Execution Pipeline (Sequence)

```plantuml
@startuml
!theme cerulean

title AlgoVis Execution Pipeline

autonumber

actor "User" as User
participant "App.tsx" as App
participant "Lexer" as Lexer
participant "Parser" as Parser
participant "Interpreter" as Interpreter
participant "Runtime" as Runtime
participant "ModuleRegistry" as ModuleRegistry
participant "VisualizationProjector" as Projector
participant "PixiRenderer" as Pixi
participant "React State" as ReactState

User -> App : Edit source code in Monaco Editor
User -> App : Click Play / Step / Reset

App -> App : useMemo parsing boundary
App -> Lexer : new Lexer(source).tokenize()
Lexer --> App : Token[]
App -> Parser : new Parser(tokens).parse()
Parser --> App : Program AST

alt Parser/Lexer Error
  App --> App : Store UI error, disable controls
else Valid Program
  App -> Interpreter : new Interpreter(program, runtime, modules)
  
  loop Module Import Resolution
    App -> ModuleRegistry : resolve import URL
    ModuleRegistry --> App : module source text
    App -> Parser : parse module source
    App -> Interpreter : evaluate module in cached scope
  end

  User -> App : Play / Next / Previous / Timeline scrub
  
  alt First Play / Run to End
    App -> Interpreter : run()
  else Step Forward / Backward
    App -> Interpreter : step() (only on first call builds trace)
  end

  Interpreter -> Runtime : execute statement
  Interpreter -> Scope : create/update bindings
  Interpreter -> Values : instantiate runtime values
  Interpreter -> Runtime : emit ExecutionEvent
  Interpreter -> Runtime : recordStep() before statement
  Interpreter -> Runtime : captureSnapshot() after event
  Runtime --> Interpreter : RuntimeSnapshot
  
  Interpreter --> App : steps[] timeline, status
  
  App -> Projector : projector.project(snapshot)
  Projector -> Runtime : read environments, values
  Projector --> App : VisualizationState
  
  App -> ReactState : setSnapshot, setSteps, setStepCursor
  ReactState --> App : re-render UI
  
  App -> Pixi : feed VisualizationState
  Pixi --> App : render scene graph
  
  App --> RuntimeInspector : display snapshot
  App --> ExecutionFeed : display events + console
  App --> CodeEditor : highlight current line
end

@enduml
```

### 03. Interpreter State Machine (State)

```plantuml
@startuml
!theme cerulean

title Interpreter State Machine

state "Ready" as Ready <<initial>>
state "Running" as Running
state "Paused" as Paused
state "Finished" as Finished
state "Failed" as Failed

[*] --> Ready

Ready --> Running : start() / run()
Ready --> Running : step() (first call builds trace)
Running --> Paused : pause()
Running --> Finished : PROGRAM_FINISHED event
Running --> Failed : ERROR event
Paused --> Running : resume / stepForward()
Paused --> Ready : reset()
Finished --> Ready : reset() (restarts from beginning)
Failed --> Ready : reset()

note right of Running
  Each step emits STATEMENT event,
  executes the statement, updates status,
  and records a RuntimeSnapshot.
end note

note right of Finished
  Final step captured after completion.
  Running again restarts from step 0.
end note

note right of Failed
  ERROR event emitted.
  Runtime state preserved for inspection.
end note

@enduml
```

### 04. Runtime Class Diagram (Class)

```plantuml
@startuml
!theme cerulean

title Runtime Environment, Scope, and Value Hierarchy

skinparam classAttributeIconSize 0

abstract class RuntimeObject {
  + abstract runtimeType: string
}

class PrimitiveValue {
  + value: RuntimePrimitive
  + runtimeType: string
  + toString(): string
}

class ArrayValue {
  + id: string
  + values: RuntimeValue[]
  + activeIndices: Set<number>
  + focusedIndices: Set<number>
  + elementType?: TypeReference
  + copy(): ArrayValue
  + read(index): RuntimeValue
  + write(index, value): void
  + activate(...indices): void
  + length: number
}

class ObjectValue {
  + properties: Map<string, RuntimeValue>
  + focusedFields: Set<string>
  + focusedNested: Set<string>
  + focusField(field): void
  + focusNested(label): void
}

class InstanceValue {
  + className: string
  + methods: ReadonlyMap<string, FunctionValue>
}

class ClassValue {
  + name: string
  + methods: ReadonlyMap<string, FunctionValue>
  + construct(args): InstanceValue
}

class ArrayPointerValue {
  + array: ArrayValue
  + index: number
  + value: RuntimeValue
}

class FunctionValue {
  + name: string
  + parameters: (string | BindingPattern)[]
  + declarationLocation: SourceLocation
  + call(...args): RuntimeValue
  + receiverCall?(receiver, args): RuntimeValue
}

class Scope {
  + id: string
  + parentScope?: Scope
  + environmentParent?: Scope
  + define(name, value): void
  + defineBuiltin(name, value): void
  + assign(name, value): void
  + get(name): RuntimeValue
  + hasOwn(name): boolean
  + entries(): [string, RuntimeValue][]
  + isBuiltin(name): boolean
  + isVisualized(name): boolean
  + isHiddenFromVisualization(): boolean
}

class CallFrame {
  + functionName: string
  + locals: Scope
  + callLocation?: SourceLocation
}

class RuntimeClassRegistry {
  + registerBuiltins(): void
  + register(className, definition): void
}

class RuntimeClassDefinition {
  + typeName: string
  + methods: Map<string, (receiver, args, runtime) => RuntimeValue>
  + isAssignable?(other): boolean
}

class Runtime {
  + globals: Scope
  + callStack: CallFrame[]
  + frameHistory: FrameHistoryEntry[]
  + snapshots: RuntimeSnapshot[]
  + steps: RuntimeSnapshot[]
  + trace: ExecutionTrace
  + recursionDepth: number
  + recursionTree: RecursionTreeNode[]
  + registerScope(scope): Scope
  + registerModuleScope(scope): Scope
  + enterFrame(frame): void
  + leaveFrame(): void
  + recordStep(location): RuntimeSnapshot
  + snapshot(): RuntimeSnapshot
  + copyValue(value): RuntimeValue
  + resetExecution(): void
}

class RuntimeSnapshot {
  + stepIndex: number
  + currentLocation?: SourceLocation
  + callStack: CallFrame[]
  + environments: EnvironmentSnapshot[]
  + events: ExecutionEvent[]
  + globals: VariableSnapshot[]
  + globalEnvironmentId: string
  + frames: CallFrameSnapshot[]
  + frameHistory: FrameHistoryEntry[]
  + recursionDepth: number
  + recursionTree: RecursionTreeNode[]
}

class EnvironmentSnapshot {
  + id: string
  + parentId?: string
  + kind: "global" | "module" | "function" | "block"
  + active: boolean
  + hiddenFromVisualization: boolean
  + variables: VariableSnapshot[]
}

class VariableSnapshot {
  + name: string
  + value: RuntimeValue
  + environmentId?: string
  + runtimeType?: string
  + objectId?: string
  + className?: string
  + builtin: boolean
  + visualized: boolean
}

class ExecutionEvent {
  + type: ExecutionEventType
  + location?: SourceLocation
  + payload: any
}

class ExecutionTrace {
  + record(event): void
  + all(): ExecutionEvent[]
  + clear(): void
}

enum ExecutionEventType {
  PROGRAM_STARTED
  STATEMENT
  READ
  WRITE
  COMPARE
  CALL
  METHOD
  RETURN
  ERROR
  PROGRAM_FINISHED
}

RuntimeObject <|-- PrimitiveValue
RuntimeObject <|-- ArrayValue
RuntimeObject <|-- ObjectValue
RuntimeObject <|-- InstanceValue
RuntimeObject <|-- ClassValue
RuntimeObject <|-- ArrayPointerValue
RuntimeObject <|-- FunctionValue
ObjectValue <|-- InstanceValue

Runtime "1" *-- "1" globals : Scope
Runtime "1" *-- "*" callStack : CallFrame
Runtime "1" *-- "*" snapshots : RuntimeSnapshot
Runtime "1" *-- "*" steps : RuntimeSnapshot
Runtime "1" *-- "1" trace : ExecutionTrace
Runtime "1" *-- "*" knownScopes : Scope
Runtime "1" *-- "1" classes : RuntimeClassRegistry

CallFrame "1" -- "1" locals : Scope

Scope "1" o-- "0..1" parentScope : Scope
Scope "1" o-- "0..1" environmentParent : Scope

ClassValue "1" *-- "*" methods : FunctionValue
InstanceValue "1" *-- "*" methods : FunctionValue

ExecutionTrace "1" *-- "*" events : ExecutionEvent

note right of Scope
  Environment kinds: global, module,
  function, block. Parent IDs form a
  forest, not a flat list.
end note

note right of RuntimeSnapshot
  Snapshots copy mutable arrays and
  object fields so React history can
  safely retain them.
end note

@enduml
```

### 05. Visualization Pipeline (Component)

```plantuml
@startuml
!theme cerulean

title Visualization Pipeline

package "Input" {
  class RuntimeSnapshot {
    + stepIndex: number
    + environments: EnvironmentSnapshot[]
    + callStack: CallFrame[]
    + events: ExecutionEvent[]
    + globals: VariableSnapshot[]
  }
}

package "Projection Layer" {
  class VisualizationProjector {
    + project(snapshot): VisualizationState
  }
  class VisualizationState {
    + environments: VisualEnvironment[]
    + objects: VisualObject[]
    + stepIndex: number
    + recursionDepth: number
    + recursionTree: RecursionTreeNode[]
  }
  class EnvironmentTree {
    + buildForest(snapshot): VisualEnvironment[]
  }
}

package "Visual Objects" {
  class VisualEnvironment {
    + id: string
    + parentId?: string
    + kind: "global" | "module" | "function" | "block"
    + active: boolean
    + hidden: boolean
    + variables: VisualVariable[]
  }
  class VisualVariable {
    + name: string
    + value: string
    + visualized: boolean
    + builtin: boolean
    + objectId?: string
    + className?: string
  }
  class VisualArray {
    + id: string
    + values: string[]
    + activeIndices: Set<number>
  }
  class VisualInstance {
    + id: string
    + className: string
    + fields: Map<string, string>
  }
  class VisualObject {
    + id: string
    + properties: Map<string, string>
  }
}

package "Rendering Layer" {
  class PixiRenderer {
    + app: Application
    + registerClassRenderer(name, callback): void
    + render(state): void
    + panBy(dx, dy): void
    + resetView(): void
  }
  class CanvasRenderer {
    + registerClassRenderer(name, callback): void
    + render(state): void
  }
  class ClassVisualizers {
    + Stack(): void
    + Queue(): void
    + LinkedList(): void
    + Heap(): void
    + Tree(): void
    + Graph(): void
  }
}

RuntimeSnapshot --> VisualizationProjector : project()
VisualizationProjector --> EnvironmentTree : build nested forest
VisualizationProjector --> VisualizationState : produce renderer-safe state
VisualizationProjector --> RuntimeSnapshot : read environments (read-only)
VisualizationProjector ..> WeakSet : identity-based deduplication

VisualizationState --> VisualEnvironment : contains
VisualizationState --> VisualObject : contains
VisualEnvironment --> VisualVariable : contains
VisualVariable ..> VisualArray : references
VisualVariable ..> VisualInstance : references
VisualVariable ..> VisualObject : references

VisualizationState --> PixiRenderer : feed state
VisualizationState --> CanvasRenderer : fallback feed
PixiRenderer --> ClassVisualizers : class-specific drawing
PixiRenderer ..> EnvironmentTree : nested panel layout

note right of VisualizationProjector
  Only let vis bindings are projected.
  novis function environments carry
  hidden: true and are skipped by renderer.
  Projection is cycle-safe via WeakSet.
end note

note right of PixiRenderer
  Rebuilds display list from projection
  each step. Never reads scopes, call
  frames, or mutable runtime values.
end note

@enduml
```

### 06. Tauri Desktop Shell Architecture (Deployment)

```plantuml
@startuml
!theme cerulean

title Tauri Desktop Shell Architecture

package "Tauri Core (Rust)" {
  rectangle "main.rs\n(Tauri App Entry)" as Main
  rectangle "lib.rs\n(Workspace + Examples)" as Lib
  rectangle "Tauri Runtime" as TauriRuntime
  rectangle "Capabilities\n(default.json)" as Capabilities
}

package "Frontend (Vite + React)" {
  rectangle "index.html" as Index
  rectangle "App.tsx\n(React Root)" as App
  rectangle "Vite Dev Server\n(http://localhost:1420)" as ViteDev
  rectangle "Production Bundle\n(dist/)" as Dist
}

package "Desktop OS" {
  database "AppData Folder\n(examples + workspace)" as AppData
  rectangle "File System\n(workspace files)" as FileSystem
  rectangle "Window\n(800x600 default)" as Window
}

Main --> TauriRuntime : initialize
Main --> Capabilities : security permissions
Main --> Window : create window
TauriRuntime --> Window : render webview

Lib --> AppData : ensure_examples_dir()
Lib --> AppData : write example .js files
Lib --> FileSystem : read/write workspace
Lib --> App : invoke commands (Tauri IPC)
App --> Lib : openFolder, saveFile, readFile, etc.

ViteDev --> App : serve frontend
Dist --> App : production bundle

Index --> App : entry point

note right of Lib
  ensure_examples_dir() writes bundled
  example files to AppData on first launch.
  User edits survive app updates.
end note

note right of Capabilities
  CSP is null (development-friendly).
  Dialog and opener plugins enabled.
end note

@enduml
```

### 07. Module Import Resolution (Sequence)

```plantuml
@startuml
!theme cerulean

title Module Import Resolution

autonumber

actor "Program" as Program
participant "App.tsx" as App
participant "ModuleRegistry" as Registry
participant "Parser" as Parser
participant "Interpreter" as Interpreter
participant "HTTP / Workspace" as Fetcher

Program -> App : import { Stack } from "./modules/structures.js"
App -> Parser : scan program for ImportDeclaration
Parser --> App : ImportDeclaration[]

loop For each import
  App -> App : resolve URL relative to importing module\n(base URL = page URL for entry)
  alt Module already loaded
    App -> Registry : has(id)?
    Registry --> App : cached source
  else Module not loaded
    App -> Fetcher : fetch(id) or workspace.readFile(path)
    Fetcher --> App : module source text
    App -> Parser : parseProgram(moduleSource)
    Parser --> App : valid AST (or error)
    App -> Registry : setResolvedSource(id, source)
    App -> Interpreter : evaluate module once in cached scope
    Interpreter --> App : module scope registered (kind: module)
    alt Module has nested imports
      App -> Parser : scan module for imports
      loop Recursive resolution
        App -> Fetcher : fetch nested module
        ...
      end
    end
  end
end

Interpreter --> App : copied bindings into importing scope
App --> Program : imports available for use

note right of Interpreter
  Module initialization suppresses\nRuntime.recordStep() and events.\nModule setup does not pollute\nmain program trace.
end note

note left of Registry
  Source-only registry. Host fetches\ntext; interpreter parses and evaluates.\nNo host eval() or dynamic JS.
end note

@enduml
```

### 08. Timeline Playback State Machine (State)

```plantuml
@startuml
!theme cerulean

title Timeline Playback State Machine

state "READY" as Ready <<initial>>
state "PAUSED" as Paused
state "RUNNING" as Running
state "FINISHED" as Finished
state "FAILED" as Failed
state "INVALID" as Invalid

[*] --> Ready

Ready --> Running : Play / togglePlayback()
Ready --> PAUSED : Next / stepForward()
Ready --> INVALID : parse error
PAUSED --> Running : Play / togglePlayback()
PAUSED --> PAUSED : Previous / stepBackward()
PAUSED --> PAUSED : Timeline scrub / moveToStep()
PAUSED --> Ready : Reset / reset()
RUNNING --> PAUSED : Pause / togglePlayback()
RUNNING --> FINISHED : stepCursor >= last step
RUNNING --> FAILED : interpreter ERROR
FINISHED --> Ready : Run to End (restarts)
FINISHED --> FINISHED : Run to End (jump to last)
FAILED --> Ready : Reset / reset()
INVALID --> Ready : fix source / re-parse

note right of Running
  setInterval advances stepCursor\nat speedMs interval (150-900ms).
  Each step sets snapshot from\nsteps[stepCursor].
end note

note right of PAUSED
  Browsing timeline does not mutate\ninterpreter state. Cursor only moves\nover already-recorded snapshots.
end note

note right of Ready
  Initial READY snapshot shown\nbefore first execution.
end note

@enduml
```
