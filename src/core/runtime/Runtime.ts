import { SourceLocation } from "../language/SourceLocation";
import { ExecutionEvent, ExecutionTrace } from "../execution/ExecutionEvent";
import { Scope } from "./Scope";
import {
  ArrayValue,
  ArrayPointerValue,
  ClassValue,
  InstanceValue,
  ObjectValue,
  FunctionValue,
  PrimitiveValue,
  RuntimeObject,
  RuntimeValue,
} from "./Values";
import { RuntimeClassRegistry } from "./RuntimeClass";

export class CallFrame {
  public constructor(
    public readonly functionName: string,
    public readonly locals: Scope,
    public readonly callLocation?: SourceLocation,
  ) {}
}

export class Runtime {
  public readonly globals = new Scope();
  private readonly knownScopes = new Map<string, Scope>();
  public readonly classes = new RuntimeClassRegistry();
  public readonly callStack: CallFrame[] = [];
  public readonly frameHistory: FrameHistoryEntry[] = [];
  public readonly snapshots: RuntimeSnapshot[] = [];
  /** Coarse, line-oriented history used by the step debugger. */
  public readonly steps: RuntimeSnapshot[] = [];
  public readonly trace = new ExecutionTrace();
  private readonly activeBlockScopes = new Set<string>();
  private readonly moduleScopeIds = new Set<string>();
  public currentLocation?: SourceLocation;
  public stepIndex = 0;

  public constructor() {
    this.knownScopes.set(this.globals.id, this.globals);
    this.classes.registerBuiltins();
  }

  public registerScope(scope: Scope): Scope {
    this.knownScopes.set(scope.id, scope);
    return scope;
  }

  /** Registers a module's top-level scope and tags it for environment labels. */
  public registerModuleScope(scope: Scope): Scope {
    this.knownScopes.set(scope.id, scope);
    this.moduleScopeIds.add(scope.id);
    return scope;
  }

  /** Marks a block scope as currently executing so snapshots can show it. */
  public enterBlockScope(scope: Scope): void {
    this.activeBlockScopes.add(scope.id);
  }

  public leaveBlockScope(scope: Scope): void {
    this.activeBlockScopes.delete(scope.id);
  }

  public enterFrame(frame: CallFrame): void {
    this.callStack.push(frame);
    this.frameHistory.push({
      id: `frame-${this.frameHistory.length + 1}-${frame.locals.id}`,
      functionName: frame.functionName,
      environmentId: frame.locals.id,
      status: "active",
    });
  }

  public leaveFrame(): void {
    const frame = this.callStack.pop();
    if (!frame) return;
    for (let index = this.frameHistory.length - 1; index >= 0; index -= 1) {
      const history = this.frameHistory[index];
      if (
        history.environmentId === frame.locals.id &&
        history.status === "active"
      ) {
        history.status = "returned";
        break;
      }
    }
  }

  public resetExecution(): void {
    this.callStack.length = 0;
    this.frameHistory.length = 0;
    this.snapshots.length = 0;
    this.steps.length = 0;
    this.trace.clear();
    this.globals.clear();
    this.knownScopes.clear();
    this.knownScopes.set(this.globals.id, this.globals);
    this.activeBlockScopes.clear();
    this.moduleScopeIds.clear();
    this.currentLocation = undefined;
    this.stepIndex = 0;
  }

  public emit(event: ExecutionEvent): void {
    this.currentLocation = event.location;
    this.trace.record(event);
    this.stepIndex += 1;
    this.snapshots.push(this.snapshot());
  }

  public captureSnapshot(): RuntimeSnapshot {
    const snapshot = this.snapshot();
    this.snapshots.push(snapshot);
    return snapshot;
  }

  /**
   * Captures the state that should be shown before a statement runs.
   *
   * Event snapshots are intentionally fine-grained (one per READ, COMPARE,
   * etc.). `steps` is the playback timeline: one entry per statement, with
   * the source location of the statement that is about to execute.
   */
  public recordStep(location?: SourceLocation): RuntimeSnapshot {
    const previousLocation = this.currentLocation;
    this.currentLocation = location;
    const snapshot = this.snapshot();
    this.steps.push(snapshot);
    this.currentLocation = previousLocation;
    return snapshot;
  }

  public snapshot(): RuntimeSnapshot {
    const environments = new Map<string, EnvironmentSnapshot>();
    const valueCopies = new Map<RuntimeObject, RuntimeValue>();
    const frameScopeIds = new Set(
      this.callStack.map((frame) => frame.locals.id),
    );
    const collect = (scope: Scope): void => {
      if (environments.has(scope.id)) return;
      const environmentParent = scope.environmentParent;
      if (environmentParent) collect(environmentParent);
      // Lexical scopes (closures, modules) still need to appear even when the
      // visualization parent points at a caller frame instead.
      if (scope.parentScope && scope.parentScope !== environmentParent)
        collect(scope.parentScope);
      // `this` is implicit receiver plumbing for method frames; the instance
      // itself is already visible as a data structure, so it stays internal.
      const entries = scope
        .entries()
        .filter(([name]) => name !== "this");
      environments.set(scope.id, {
        id: scope.id,
        parentId: environmentParent?.id,
        active:
          scope.id === this.globals.id ||
          frameScopeIds.has(scope.id) ||
          (this.activeBlockScopes.has(scope.id) && entries.length > 0),
        hiddenFromVisualization: scope.isHiddenFromVisualization(),
        kind:
          scope.id === this.globals.id
            ? "global"
            : this.moduleScopeIds.has(scope.id)
              ? "module"
              : frameScopeIds.has(scope.id)
                ? "function"
                : "block",
        variables: entries.map(([name, value]) =>
          this.describeVariable(scope, name, value, valueCopies),
        ),
      });
    };
    this.knownScopes.forEach((scope) => collect(scope));
    this.callStack.forEach((frame) => collect(frame.locals));
    const frames = this.callStack.map((frame, index) => ({
      id: `frame-${index}-${frame.locals.id}`,
      functionName: frame.functionName,
      environmentId: frame.locals.id,
      callLocation: frame.callLocation,
      variables: frame.locals
        .entries()
        .filter(([name]) => name !== "this")
        .map(([name, value]) =>
            this.describeVariable(frame.locals, name, value, valueCopies),
        ),
    }));
    return new RuntimeSnapshot(
      this.stepIndex,
      this.currentLocation,
      [...this.callStack],
      [...environments.values()],
      this.trace.all(),
      this.globals
        .entries()
        .map(([name, value]) =>
            this.describeVariable(this.globals, name, value, valueCopies),
        ),
      this.globals.id,
      frames,
      this.frameHistory.map((entry) => ({
        ...entry,
        variables: environments.get(entry.environmentId)?.variables ?? [],
      })),
    );
  }

  private describeVariable(
    scope: Scope,
    name: string,
    value: RuntimeValue,
    valueCopies: Map<RuntimeObject, RuntimeValue>,
  ): VariableSnapshot {
    const object = value instanceof RuntimeObject;
    return {
      name,
      value: this.copyValue(value, valueCopies),
      environmentId: scope.id,
      declaredType: scope.declaredType(name)?.toString(),
      runtimeType: value.runtimeType,
      objectId: this.objectId(value),
      className: value instanceof InstanceValue ? value.className : undefined,
      isObject: object && !(value instanceof PrimitiveValue),
      builtin: scope.isBuiltin(name),
      visualized: scope.isVisualized(name),
    };
  }

  private copyValue(value: RuntimeValue, copies: Map<RuntimeObject, RuntimeValue>): RuntimeValue {
    if (!(value instanceof RuntimeObject)) return value;
    const existing = copies.get(value);
    if (existing) return existing;
    if (value instanceof ArrayValue) {
      const copy = new ArrayValue(value.id, [], new Set(value.activeIndices), value.elementType);
      copies.set(value, copy);
      value.values.forEach((item) => copy.values.push(this.copyValue(item, copies)));
      return copy;
    }
    if (value instanceof ArrayPointerValue) {
      const copy = new ArrayPointerValue(this.copyValue(value.array, copies) as ArrayValue, value.index);
      copies.set(value, copy);
      return copy;
    }
    if (value instanceof InstanceValue) {
      const copy = new InstanceValue(value.className, value.methods, new Map());
      copies.set(value, copy);
      value.properties.forEach((item, key) => copy.properties.set(key, this.copyValue(item, copies)));
      return copy;
    }
    if (value instanceof ObjectValue) {
      const copy = new ObjectValue(new Map());
      copies.set(value, copy);
      value.properties.forEach((item, key) => copy.properties.set(key, this.copyValue(item, copies)));
      return copy;
    }
    if (value instanceof ClassValue || value instanceof FunctionValue) return value;
    return value;
  }

  private objectId(value: RuntimeValue): string | undefined {
    if (value instanceof ArrayValue) return value.id;
    if (value instanceof ArrayPointerValue) return value.array.id;
    return undefined;
  }
}

export class RuntimeSnapshot {
  public constructor(
    public readonly stepIndex: number,
    public readonly currentLocation: SourceLocation | undefined,
    public readonly callStack: readonly CallFrame[],
    public readonly environments: readonly EnvironmentSnapshot[],
    public readonly events: readonly ExecutionEvent[],
    public readonly globals: readonly VariableSnapshot[],
    public readonly globalEnvironmentId: string,
    public readonly frames: readonly CallFrameSnapshot[],
    public readonly frameHistory: readonly FrameHistoryEntry[],
  ) {}
}

export interface VariableSnapshot {
  readonly name: string;
  readonly value: RuntimeValue;
  readonly environmentId?: string;
  readonly declaredType?: string;
  readonly runtimeType?: string;
  readonly objectId?: string;
  readonly className?: string;
  readonly isObject?: boolean;
  readonly builtin?: boolean;
  readonly visualized?: boolean;
}
export interface EnvironmentSnapshot {
  readonly id: string;
  readonly parentId?: string;
  readonly kind: "global" | "module" | "function" | "block";
  readonly active: boolean;
  readonly hiddenFromVisualization?: boolean;
  readonly variables: readonly VariableSnapshot[];
}
export interface CallFrameSnapshot {
  readonly id: string;
  readonly functionName: string;
  readonly environmentId: string;
  readonly callLocation?: SourceLocation;
  readonly variables: readonly VariableSnapshot[];
}

export interface FrameHistoryEntry {
  readonly id: string;
  readonly functionName: string;
  readonly environmentId: string;
  status: "active" | "returned";
  variables?: readonly VariableSnapshot[];
}
