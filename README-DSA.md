# AlgoVis — Data Structures & Algorithms in the Core Execution Engine

This document catalogs every data structure and algorithm concept used in the **core execution engine** of AlgoVis (`src/core/`). It covers the interpreter, runtime, lexer, parser, scope system, value model, and visualization projector. It intentionally does **not** cover the user-facing algorithm examples (sorts, graphs, DP, etc.) in `src/examples/`.

---

## Table of Contents

1. [Pipeline Overview](#pipeline-overview)
2. [Data Structures in the Core](#data-structures-in-the-core)
3. [Algorithms in the Core](#algorithms-in-the-core)
4. [Key Design Patterns](#key-design-patterns)
5. [Complexity Notes](#complexity-notes)
6. [Core File Index](#core-file-index)

---

## Pipeline Overview

Source text flows through an immutable pipeline:

```
source → Lexer → Token[] → Parser → AST (Program) → Interpreter → RuntimeSnapshot → VisualizationProjector → PixiRenderer / CanvasRenderer
```

Each stage produces a concrete data structure consumed by the next. The runtime captures an immutable snapshot after every statement, enabling step-forward/back debugging and visualization.

---

## Data Structures in the Core

### 1. Abstract Syntax Tree (AST) — `src/core/language/Ast.ts`

**Structure:** Composite tree (Composite pattern)

The AST is a heterogeneous tree where every node extends `AstNode`:

- `Program` → `Statement[]` (root)
- Statements: `BlockStatement`, `IfStatement`, `WhileStatement`, `ForStatement`, `FunctionDeclaration`, `ClassDeclaration`, `VariableDeclarationStatement`, `AssignmentStatement`, `ExpressionStatement`, `ReturnStatement`, `BreakStatement`, `ContinueStatement`, `ImportDeclaration`
- Expressions: `IdentifierExpression`, `LiteralExpression`, `ArrayExpression`, `ObjectExpression`, `BinaryExpression`, `UnaryExpression`, `CallExpression`, `NewExpression`, `MemberExpression`, `IndexExpression`, `ThisExpression`
- Binding patterns: `IdentifierPattern`, `ObjectBindingPattern`, `ArrayBindingPattern` (for destructuring)
- `TypeReference` for generic type annotations (`Array<T>`)

**Concepts:** Tree traversal, Composite pattern, recursive node hierarchy.

### 2. Token Stream — `src/core/language/Token.ts`, `src/core/language/Lexer.ts`

**Structure:** Array-backed token list with a cursor

The `Lexer` performs a single left-to-right character scan over the source string, emitting `Token` objects. Each token carries its type, lexeme text, source location, and optional literal value.

**Key structures:**
- `TokenType` enum — discriminated union of all token kinds (keywords, operators, punctuation, literals, EOF)
- Keyword lookup table: `Readonly<Record<string, TokenType>>` (hash map for O(1) keyword recognition)
- Multi-character operator precedence: `===`, `!==`, `>=`, `<=`, `&&`, `||`, `++`, `--`, `+=`, etc. are matched before their single-character counterparts

**Concepts:** Linear scan, finite-state recognition, hash-map keyword table, longest-match operator lexing.

### 3. Parser State — `src/core/language/Parser.ts`

**Structure:** Token array with an integer cursor (pointer)

The `Parser` is a recursive-descent parser. It holds the token array and a mutable `cursor` index. Methods such as `peek()`, `advance()`, `match()`, and `consume()` manipulate the cursor to navigate the token stream.

**Concepts:** Cursor-based stream parsing, lookahead (1-token peek), recursive descent.

## Algorithms in the Core

### 1. Lexical Scanning — `Lexer.ts`

**Algorithm:** Single-pass character-by-character scan

```
while index < source.length:****
  switch character:
    whitespace → skip
    // or /* → consume comment
    digit → readNumber
    identifier start → readIdentifier (then keyword lookup)
    quote → readString
    otherwise → operatorAt (longest-match multi-char operator, then single char)
```

**Concepts:** Linear scan O(n), finite-state lexing, longest-match rule, keyword hash-map disambiguation.

### 2. Recursive Descent Parsing — `Parser.ts`

**Algorithm:** Grammar-driven recursive functions


### 4. Symbol Table / Scope — `src/core/runtime/Scope.ts`

**Structure:** Hash map + parent-pointer linked list (scope chain)

Each `Scope` instance is a symbol table:

- `bindings: Map<string, RuntimeValue>` — variable name → value (O(1) lookup/insert)
- `declaredTypes: Map<string, TypeReference>` — optional type annotations
- `builtins: Set<string>` — host-provided bindings flagged for the inspector
- `visualizedBindings: Set<string>` — `let vis` bindings flagged for visualization
- `parent?: Scope` — lexical parent pointer, forming a linked-list scope chain

Identifier lookup walks the parent chain (`get`, `has`, `declaredType`), implementing **lexical scoping**. Assignment walks up to find the nearest scope that already owns the name (`assign`).

**Concepts:** Hash map (dictionary), linked list (parent chain), lexical scoping, symbol table, shadowing via chain traversal.

### 5. Call Stack — `src/core/runtime/Runtime.ts`

**Structure:** Array-based stack (`CallFrame[]`)

`Runtime.callStack` holds `CallFrame` entries:

```ts
class CallFrame {
  functionName: string;
  locals: Scope;
  callLocation?: SourceLocation;
}
```

`enterFrame()` pushes; `leaveFrame()` pops. `frameHistory` is a parallel array recording each frame's lifecycle status (`"active"` → `"returned"`).

**Concepts:** Stack (LIFO), call-stack management, frame history (auxiliary array for visualization).

### 6. Runtime Values — `src/core/runtime/Values.ts`

**Structure:** Composite class hierarchy (Composite pattern)

All runtime values extend `RuntimeObject`:

| Class | Purpose |
|-------|---------|
| `PrimitiveValue` | Wraps `number \| string \| boolean \| null \| undefined` |
| `ArrayValue` | Dynamic array with `values: RuntimeValue[]` and `activeIndices: Set<number>` for step highlighting |
| `ArrayPointerValue` | Reference/pointer into an `ArrayValue` at a specific index |
| `ObjectValue` | Hash map (`Map<string, RuntimeValue>`) for object literals |
| `InstanceValue` | Extends `ObjectValue`; class instances with `className` and `methods` |
| `ClassValue` | Class definitions with constructor factory and method map |
| `FunctionValue` | First-class functions with `call` and optional `receiverCall` (method dispatch) |

`ArrayValue.activeIndices` uses a `Set<number>` to track which indices are currently "active" for the visualization's highlighting.

**Concepts:** Composite pattern, dynamic array, hash map (object properties), set (active indices), pointer/reference type, first-class functions/closures.
Each grammar rule maps to a method:
- `parse()` → `statement()` repeated until EOF
- `statement()` → dispatches on import/export/other keywords
- `expression()` → precedence-climbing binary expression parser
- `blockStatement()`, `ifStatement()`, `whileStatement()`, `forStatement()`, `functionDeclaration()`, `classDeclaration()`, etc.

**Precedence climbing** (`precedence()` table): binary operators are assigned precedence levels (1 = `||`, 2 = `&&`, 3 = equality, 4 = comparison, 5 = additive, 6 = multiplicative). The parser uses this to build correct AST associativity.

### 7. Cycle-Safe Deep Copy — `src/core/runtime/Runtime.ts` (`copyValue`)

**Structure:** Hash map (`Map<RuntimeObject, RuntimeValue>`) for object identity tracking

When snapshotting history, the runtime deep-copies mutable values. A `copies` map records already-copied object identities so that:

- Object graphs with shared references preserve identity (the same object is copied once)
- Circular structures do not cause infinite recursion

**Concepts:** Deep copy, object identity map, cycle detection, graph cloning.

### 8. Snapshot / Step History (Memento Pattern) — `src/core/runtime/Runtime.ts`

**Structure:** Immutable snapshot arrays

- `snapshots: RuntimeSnapshot[]` — full runtime state after every event
- `steps: RuntimeSnapshot[]` — coarse per-statement timeline for the step debugger

Each `RuntimeSnapshot` captures: step index, current location, call stack, environments, events, globals, frames, and frame history. Snapshots are immutable (read-only fields) and copied via `copyValue` for historical isolation.

**Concepts:** Memento pattern, immutable snapshots, time-travel debugging, array-based timeline.

### 9. Execution Trace — `src/core/execution/ExecutionEvent.ts`

**Structure:** Array-backed event log (`ExecutionEvent[]`)

`ExecutionTrace` records a chronological log of typed events:

```ts
enum ExecutionEventType {
  ProgramStarted, Statement, Read, Write, Compare, Call, Method, Return, Error, ProgramFinished
}
```

Each event carries a type, optional source location, and an optional payload record. The trace is append-only; `clear()` resets it.

**Concepts:** Event sourcing, append-only log, tagged union (enum-based event types).

### 10. Module Registry — `src/core/modules/ModuleRegistry.ts`

**Structure:** Hash map (`Map<string, string>`) keyed by normalized module URL

- `sources` stores module source text by absolute URL
- `resolveId()` uses the `URL` constructor to resolve relative specifiers against a parent or base URL
- `hasSource()`, `get size`, `resolve()` provide lookup

**Concepts:** Hash map (dictionary), URL normalization, relative path resolution.

**Concepts:** Recursive descent, precedence climbing, operator precedence parsing, context-free grammar implementation.

### 3. Tree-Walk Interpretation — `Interpreter.ts`

**Algorithm:** Direct AST evaluation (tree-walk interpreter)

The interpreter executes the AST directly without bytecode compilation:

```
execute(node, scope):
  VariableDeclaration → evaluate initializer, scope.define()
  Assignment → evaluate RHS, scope.assign() (walks parent chain)

### 11. Runtime Class Registry — `src/core/runtime/RuntimeClass.ts`

**Structure:** Hash map (`Map<string, RuntimeClassDefinition>`)

Maps class names to definitions containing:
- `methods: ReadonlyMap<string, RuntimeMethod>` — method name → implementation
- `isAssignable?` — optional type-check predicate (supports generics like `Array<T>` via recursive `registry.isAssignable`)

Built-in types (`Number`, `String`, `Boolean`, `Null`, `Undefined`, `Object`, `Class`, `Instance`, `ArrayPointer`, `Array`) are registered at startup.

**Concepts:** Hash map registry, virtual method dispatch, nominal/structural type checking, generic type recursion.

### 12. Environment Forest — `src/core/visualization/EnvironmentTree.ts`

**Structure:** Tree (forest) built from a flat list with parent IDs

`buildEnvironmentForest()` converts a flat `EnvironmentLike[]` (each with `id` and optional `parentId`) into a rooted forest of `EnvironmentTreeNode[]`:

- `byId: Map<string, T>` — index for O(1) parent lookup
- `included: Set<string>` — filtered set of environments to render
- Ancestor walking: environments whose parent is filtered out are re-parented to the nearest included ancestor (no orphaned subtrees)
- Root sorting ensures the global environment sorts first

**Concepts:** Tree construction from adjacency list, map-based lookup, set-based filtering, ancestor path compression/re-parenting, forest (multiple roots).

### 13. Visualization Projection — `src/core/visualization/VisualizationState.ts`

**Structure:** Projection from runtime snapshot to serializable visual state

`VisualizationProjector.project()` transforms `RuntimeSnapshot` → `VisualizationState`:

- `WeakSet<RuntimeObject>` (`seen`) — cycle-safe traversal of nested object/array/instance graphs (prevents infinite recursion on circular references)
- BFS/DFS-like recursive descent into nested arrays, objects, and instances
- Only `let vis` bindings (and non-builtins) are projected into variable rows
- `novis function` environments are kept in the parent chain but marked `hidden`

**Concepts:** Projection/mapper pattern, WeakSet cycle detection, recursive graph traversal, selective filtering.

### 14. Renderers — `src/core/visualization/PixiRenderer.ts`, `CanvasRenderer.ts`, `ClassVisualizers.ts`

**Structure:** Map-based renderer registry + scene graph

- `specialRenderers: Map<string, SpecialPixiInstanceRenderer>` — class-name → custom draw function (registry pattern, case-insensitive keys)
- `Container` hierarchy (PixiJS) — scene graph for display objects
- Spatial grid layout for environment cards (columns/rows computed from available width)
- Affine transform (translate) for pan/zoom navigation

**Concepts:** Registry pattern (map dispatch), scene graph, spatial hashing/grid layout, coordinate transform.
  If → evaluate condition; execute thenBranch else elseBranch
  While → loop while condition truthy; execute body each iteration
  For → init; while condition; body; increment
  Block → create child scope; execute statements sequentially
  FunctionDeclaration → scope.define(name, FunctionValue)
  CallExpression → create new Scope, bind arguments, enterFrame, execute body, leaveFrame
  Return → throw ReturnSignal (caught by nearest call)
  Break/Continue → throw BreakSignal/ContinueSignal (caught by nearest loop)
  BinaryExpression → evaluate left/right, apply operator
  Member/Index → read property or array element
  New → look up ClassValue, call construct, return InstanceValue
```

Control flow uses **exception-like signaling** (`ReturnSignal`, `BreakSignal`, `ContinueSignal`) thrown and caught at the appropriate frame/loop boundary — a common technique in tree-walk interpreters.

**Concepts:** Tree-walk interpretation, direct AST evaluation, lexical scope chain, exception-based control flow, call/return frame management, first-class functions.

### 4. Lexical Scoping with Closures — `Scope.ts` + `Interpreter.ts`

**Algorithm:** Parent-chain traversal for identifier resolution

- Identifier read: `scope.get(name)` → checks own `bindings`, then recurses to `parent`
- Identifier write: `scope.assign(name, value)` → updates nearest scope that already owns the name
- Closure capture: function values close over the scope at definition time; when called, a new child scope is created whose lexical parent is the definition scope

The interpreter also maintains an **environment parent** (`hierarchyParent`) separate from the lexical parent, so the visualization can render call-stack hierarchy while identifier lookup still follows lexical scope.

**Concepts:** Lexical scoping, scope chain, closure capture, environment vs lexical parent separation.

### 5. Step-by-Step Execution with Snapshotting — `Runtime.ts` + `Interpreter.ts`

**Algorithm:** Memento-based time-travel debugging

```
Runtime.emit(event):
  trace.record(event)
  stepIndex += 1
  snapshots.push(snapshot())   // deep copy of entire runtime state
  steps.push(snapshot())       // if statement boundary
```

`Interpreter.step()` executes one top-level statement, captures a snapshot before and after, and advances the cursor. The UI can step forward/back by indexing into `steps[]`.

**Concepts:** Memento pattern, immutable snapshots, step debugger, execution timeline.

### 6. Deep Copy with Cycle Detection — `Runtime.copyValue()`

**Algorithm:** Recursive cloning with identity map

```
copyValue(value, copies):
  if value is primitive → return value
  if copies has value → return copies[value]   // preserve identity, break cycles
  create new empty copy; copies.set(value, copy)
  for each child in value:
    copy.children.add(copyValue(child, copies))
  return copy
```

**Concepts:** Graph cloning, memoization (identity map), cycle detection, structural sharing preservation.

### 7. Environment Forest Construction — `buildEnvironmentForest()`

**Algorithm:** Convert flat parent-id list to rooted forest

```
1. Index all environments by id in a Map
2. Mark environments that pass shouldInclude() in a Set
3. Optionally walk ancestor chains and include matching ancestors
4. Create a node for each included environment
5. For each node, find its nearest included ancestor by walking parentIds
6. Attach as child, or add to roots if no included ancestor
7. Sort roots so the global root is first
```

**Concepts:** Tree from adjacency list, ancestor path traversal, orphan re-parenting, stable ordering.

### 8. Visualization Projection with Cycle-Safe Traversal — `VisualizationProjector`

**Algorithm:** Recursive descent into nested values with WeakSet

```
projectObject(label, value, objects, seen):
  if value in seen → return   // cycle guard
  seen.add(value)
  if ArrayValue → emit VisualArray; recurse into nested ArrayValue items
  if InstanceValue → emit VisualInstance; recurse into nested object fields
  if ObjectValue → emit VisualObject; recurse into nested object fields
```

**Concepts:** Depth-first traversal, WeakSet cycle detection, projection/mapping.

### 9. Type Assignability Checking — `RuntimeClassRegistry.isAssignable()`

**Algorithm:** Recursive structural/nominal type checking

```
isAssignable(value, type, registry):
  definition = registry.get(type.name)
  if definition.isAssignable → use it
  else → value.runtimeType === type.name
  For Array<T>: check every element recursively against T
```

**Concepts:** Recursive type checking, generics (`Array<T>`), nominal vs structural typing, double dispatch via registry.


### 10. Method Dispatch — `RuntimeClassRegistry.resolveMethod()`

**Algorithm:** Runtime type-based virtual dispatch

```
resolveMethod(receiver, name):
  definition = registry.get(receiver.runtimeType)
  method = definition.methods.get(name)
  return method
```

Method lookup is keyed by the receiver's runtime type string (e.g., `"Array"`, `"Instance"`), enabling polymorphic behavior for built-in runtime types.

---

## Key Design Patterns

| Pattern | Where | Purpose |
|---------|-------|---------|
| **Composite** | AST nodes, RuntimeObject hierarchy | Uniform treatment of leaf/composite nodes |
| **Memento** | Runtime snapshots | Time-travel debugging, immutable history |
| **Registry** | ModuleRegistry, RuntimeClassRegistry, special renderers | O(1) named lookup, extensibility |
| **Interpreter (tree-walk)** | Interpreter.ts | Direct AST execution |
| **Scope chain / Symbol table** | Scope.ts | Lexical scoping, shadowing, closures |
| **Call stack** | Runtime.callStack | Function call/return management |
| **Observer / Event log** | ExecutionTrace | Execution telemetry for UI |
| **Projection** | VisualizationProjector | Decouple runtime internals from rendering |
| **Cycle-safe traversal** | WeakSet in projector + copyValue | Handle circular object graphs |
| **Exception signaling** | ReturnSignal/BreakSignal/ContinueSignal | Non-local control flow in interpreter |

---

## Complexity Notes

| Operation | Structure | Complexity |
|-----------|-----------|------------|
| Variable lookup | Scope chain (Map + parent) | O(depth) — typically O(1) to O(scope nesting depth) |
| Keyword recognition | Hash map | O(1) average |
| Tokenization | Single pass | O(n) source length |
| Parsing | Recursive descent | O(n) tokens |
| Method dispatch | Map by runtime type | O(1) average |
| Snapshot capture | Deep copy with identity map | O(size of reachable object graph) |
| Environment forest build | Map + Set | O(n) environments |
| Projection traversal | WeakSet cycle-safe DFS | O(reachable objects) |

---

## Core File Index

```
core/
├── index.ts                  # Public re-exports
├── execution/
│   ├── ExecutionEvent.ts     # Event types + ExecutionTrace (event log)
│   └── ...
├── interpreter/
│   └── Interpreter.ts        # Tree-walk interpreter, snapshots, control-flow signals
├── language/
│   ├── Ast.ts                # AST composite tree
│   ├── Lexer.ts              # Character scanner, token stream
│   ├── Parser.ts             # Recursive descent + precedence climbing
│   ├── SourceLocation.ts     # Source position/location spans
│   └── Token.ts              # Token + TokenType enum
├── modules/
│   └── ModuleRegistry.ts     # Module source map + URL resolution
├── runtime/
│   ├── Runtime.ts            # Call stack, snapshots, steps, trace, copyValue
│   ├── RuntimeClass.ts       # Class registry, method dispatch, type checking
│   ├── Scope.ts              # Symbol table + scope chain
│   └── Values.ts             # Composite runtime value hierarchy
└── visualization/
    ├── CanvasRenderer.ts     # Canvas 2D fallback renderer
    ├── ClassVisualizers.ts   # Per-class renderers (Stack, Queue, List, Tree, Heap, Graph, Matrix)
    ├── EnvironmentTree.ts    # buildEnvironmentForest (flat→tree)
    ├── PixiRenderer.ts       # PixiJS renderer + scene graph
    └── VisualizationState.ts # Projection + VisualizationState DTOs
```

> This README describes the **core execution engine** only. User-submitted algorithms (sorting, graph traversal, dynamic programming, backtracking, etc.) live in `src/examples/` and are executed by this engine rather than implemented within it.