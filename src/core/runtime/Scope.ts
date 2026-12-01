import { RuntimeValue } from "./Values";
import { TypeReference } from "../language/Ast";

export class Scope {
  private static nextId = 0;
  public readonly id = `env-${++Scope.nextId}`;
  private readonly bindings = new Map<string, RuntimeValue>();
  private readonly declaredTypes = new Map<string, TypeReference>();
  private readonly builtins = new Set<string>();
  private readonly visualizedBindings = new Set<string>();
  private hiddenFromVisualization = false;

  public constructor(
    public readonly parent?: Scope,
    private readonly hierarchyParent?: Scope,
  ) {}

  public define(
    name: string,
    value: RuntimeValue,
    declaredType?: TypeReference,
    visualized = false,
  ): void {
    this.bindings.set(name, value);
    this.builtins.delete(name);
    if (declaredType) this.declaredTypes.set(name, declaredType);
    if (visualized) this.visualizedBindings.add(name);
    else this.visualizedBindings.delete(name);
  }

  /** Defines a host-provided binding that the inspector can hide. */
  public defineBuiltin(name: string, value: RuntimeValue): void {
    this.bindings.set(name, value);
    this.declaredTypes.delete(name);
    this.builtins.add(name);
    this.visualizedBindings.delete(name);
  }

  public isBuiltin(name: string): boolean {
    return this.builtins.has(name);
  }

  /** Whether this binding was declared with `let vis`. */
  public isVisualized(name: string): boolean {
    return this.visualizedBindings.has(name);
  }

  /** Marks a function's environment as omitted from the visualization. */
  public hideFromVisualization(): void {
    this.hiddenFromVisualization = true;
  }

  public isHiddenFromVisualization(): boolean {
    return this.hiddenFromVisualization;
  }

  public assign(name: string, value: RuntimeValue): void {
    if (this.bindings.has(name)) {
      this.bindings.set(name, value);
      return;
    }
    if (this.parent) {
      this.parent.assign(name, value);
      return;
    }
    throw new Error(`Cannot assign to undefined variable '${name}'.`);
  }

  public defineOrAssign(name: string, value: RuntimeValue): void {
    if (this.has(name)) this.assign(name, value);
    else this.define(name, value);
  }

  public declaredType(name: string): TypeReference | undefined {
    return this.declaredTypes.get(name) ?? this.parent?.declaredType(name);
  }

  public get(name: string): RuntimeValue {
    if (this.bindings.has(name)) return this.bindings.get(name)!;
    if (this.parent) return this.parent.get(name);
    throw new Error(`Undefined variable '${name}'.`);
  }

  public has(name: string): boolean {
    return this.bindings.has(name) || (this.parent?.has(name) ?? false);
  }

  /** Checks only the bindings declared directly in this scope. */
  public hasOwn(name: string): boolean {
    return this.bindings.has(name);
  }

  /** Reads a binding declared directly in this scope. */
  public getOwn(name: string): RuntimeValue | undefined {
    return this.bindings.get(name);
  }

  public entries(): readonly [string, RuntimeValue][] {
    return [...this.bindings.entries()];
  }

  public clear(): void {
    this.bindings.clear();
    this.declaredTypes.clear();
    this.builtins.clear();
    this.visualizedBindings.clear();
    this.hiddenFromVisualization = false;
  }
  /** Lexical parent used for identifier lookup. */
  public get parentScope(): Scope | undefined {
    return this.parent;
  }

  /**
   * Parent used by the environment visualization.
   *
   * This is normally the lexical parent. Call frames override it with the
   * caller's frame so nested calls render as a real call-stack hierarchy
   * while identifier lookup still follows lexical scope.
   */
  public get environmentParent(): Scope | undefined {
    return this.hierarchyParent ?? this.parent;
  }
}
