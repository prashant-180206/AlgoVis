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