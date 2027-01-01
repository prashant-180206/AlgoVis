# AlgoVis PlantUML Diagrams

## PlantUML Diagrams

All PlantUML source files live in `docs/diagrams/`. Install `plantuml.jar` at `~/plantuml.jar`, then render:

```powershell
java -jar ~/plantuml.jar "docs\diagrams\*.puml"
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
