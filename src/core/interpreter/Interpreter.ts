import { ExecutionEvent, ExecutionEventType } from "../execution/ExecutionEvent";
import {
  ArrayBindingPattern,
  ArrayExpression,
  AssignmentStatement,
  BinaryExpression,
  BindingPattern,
  BlockStatement,
  BreakStatement,
  CallExpression,
  ClassDeclaration,
  ContinueStatement,
  Expression,
  ExpressionStatement,
  FocusStatement,
  ForStatement,
  FunctionDeclaration,
  IdentifierExpression,
  IdentifierPattern,
  IfStatement,
  ImportDeclaration,
  IndexExpression,
  LiteralExpression,
  MemberExpression,
  NewExpression,
  NoFocusStatement,
  ObjectBindingPattern,
  ObjectExpression,
  Program,
  ReturnStatement,
  Statement,
  ThisExpression,
  UnaryExpression,
  VariableDeclarationStatement,
  WhileStatement,
  bindingNames,
} from "../language/Ast";
import { Lexer } from "../language/Lexer";
import { Parser } from "../language/Parser";
import { ModuleRegistry } from "../modules/ModuleRegistry";
import { Runtime, RuntimeSnapshot } from "../runtime/Runtime";
import {
  ArrayValue,
  ClassValue,
  FunctionValue,
  InstanceValue,
  ObjectValue,
  PrimitiveValue,
  RuntimeValue,
} from "../runtime/Values";
import { displayValue } from "../runtime/Values";
import { Scope } from "../runtime/Scope";

export enum InterpreterStatus {
  Ready = "READY",
  Running = "RUNNING",
  Paused = "PAUSED",
  Finished = "FINISHED",
  Failed = "FAILED",
}
class ReturnSignal {
  public constructor(public readonly value: RuntimeValue) {}
}
class BreakSignal {}
class ContinueSignal {}

export class Interpreter {
  private cursor = 0;
  private objectId = 0;
  private skipFirstRecordedStep = false;
  private moduleDepth = 0;
  private readonly moduleIdStack: string[] = [];
  private readonly moduleCache = new Map<string, Scope>();
  /** The scope currently being executed, used to skip steps inside `novis` functions. */
  private currentScope?: Scope;
  public status = InterpreterStatus.Ready;
  public lastError?: Error;
  public readonly runtime: Runtime;
  public get history(): readonly RuntimeSnapshot[] {
    return this.runtime.snapshots;
  }
  /** One snapshot per executed statement, including nested block statements. */
  public get steps(): readonly RuntimeSnapshot[] {
    return this.runtime.steps;
  }
  public constructor(
    private readonly program: Program,
    runtime = new Runtime(),
    private readonly modules?: ModuleRegistry,
    /**
     * Module id of the entry program. Import specifiers in the entry file are
     * resolved relative to this id (for example a workspace:// path).
     */
    private readonly entryModuleId?: string,
  ) {
    this.runtime = runtime;
    this.installBuiltins();
    this.runtime.captureSnapshot();
    this.recordInitialStep();
  }
  public start(): RuntimeSnapshot {
    this.status = InterpreterStatus.Running;
    return this.step();
  }
  public step(): RuntimeSnapshot {
    if (
      this.status === InterpreterStatus.Finished ||
      this.cursor >= this.program.statements.length
    ) {
      this.status = InterpreterStatus.Finished;
      return this.recordSnapshot();
    }
    const statement = this.program.statements[this.cursor];
    try {
      this.emit({
        type: ExecutionEventType.Statement,
        location: statement.location,
        payload: { statementIndex: this.cursor },
      });
      this.execute(statement, this.runtime.globals);
      this.cursor += 1;
      this.status =
        this.cursor >= this.program.statements.length
          ? InterpreterStatus.Finished
          : InterpreterStatus.Paused;
      if (this.status === InterpreterStatus.Finished) {
        this.emit({
          type: ExecutionEventType.ProgramFinished,
          location: statement.location,
        });
        this.runtime.recordStep(statement.location);
      }
    } catch (error) {
      this.lastError =
        error instanceof Error ? error : new Error(String(error));
      this.status = InterpreterStatus.Failed;
      this.emit({
        type: ExecutionEventType.Error,
        location: statement.location,
        payload: { message: this.lastError.message },
      });
      this.runtime.recordStep(statement.location);
    }
    return this.recordSnapshot();
  }
  public run(): RuntimeSnapshot {
    if (this.status === InterpreterStatus.Ready)
      this.status = InterpreterStatus.Running;
    while (
      this.status === InterpreterStatus.Running ||
      this.status === InterpreterStatus.Paused
    )
      this.step();
    return this.history[this.history.length - 1] ?? this.recordSnapshot();
  }
  public pause(): void {
    if (this.status === InterpreterStatus.Running)
      this.status = InterpreterStatus.Paused;
  }
  public reset(): void {
    this.cursor = 0;
    this.status = InterpreterStatus.Ready;
    this.lastError = undefined;
    this.moduleDepth = 0;
    this.moduleIdStack.length = 0;
    this.moduleCache.clear();
    this.runtime.resetExecution();
    this.installBuiltins();
    this.runtime.captureSnapshot();
    this.recordInitialStep();
  }
  public get currentStatementIndex(): number {
    return this.cursor;
  }

  private recordInitialStep(): void {
    this.runtime.recordStep(this.program.statements[0]?.location);
    this.skipFirstRecordedStep = true;
  }

  private recordStep(statement: Statement): void {
    if (this.moduleDepth > 0) return;
    if (statement instanceof BlockStatement) return;
    // `novis function` bodies run normally but their intermediate steps are
    // not recorded: stepping over a `novis` call jumps directly to the state
    // after the function returns.
    if (this.currentScope?.isHiddenFromVisualization()) return;
    if (this.skipFirstRecordedStep) {
      this.skipFirstRecordedStep = false;
      return;
    }
    this.runtime.recordStep(statement.location);
  }

  private recordSnapshot(): RuntimeSnapshot {
    return this.history[this.history.length - 1] ?? this.runtime.captureSnapshot();
  }

  private execute(statement: Statement, scope: Scope): void {
    this.recordStep(statement);
    if (statement instanceof ImportDeclaration) {
      this.executeImport(statement, scope);
      return;
    }
    if (statement instanceof BlockStatement) {
      const blockScope = this.createScope(scope);
      this.runtime.enterBlockScope(blockScope);
      try {
        statement.statements.forEach((child) => this.execute(child, blockScope));
      } finally {
        this.runtime.leaveBlockScope(blockScope);
      }
      return;
    }
    if (statement instanceof VariableDeclarationStatement) {
      const value = statement.initializer
        ? this.evaluate(statement.initializer, scope)
        : new PrimitiveValue(undefined);
      const bindings = this.bindPattern(
        statement.pattern,
        value,
        scope,
        statement.visualized || statement.recursionVisible,
      );
      bindings.forEach(({ name, value: boundValue }) => {
        // Capture `let rec` values on the active rectrace node BEFORE the
        // snapshot is taken, so the displayed value is current for this step.
        if (statement.recursionVisible) {
          this.runtime.setRectraceVariable(name, boundValue);
        }
        this.writeEvent(statement, name, boundValue);
      });
      return;
    }
    if (statement instanceof AssignmentStatement) {
      const value = this.applyAssignment(statement, scope);
      this.writeEvent(statement, "assignment", value);
      return;
    }
    if (statement instanceof ExpressionStatement) {
      this.evaluate(statement.expression, scope);
      return;
    }
    if (statement instanceof FocusStatement) {
      this.applyFocus(statement.target, scope, true);
      return;
    }
    if (statement instanceof NoFocusStatement) {
      this.applyFocus(statement.target, scope, false);
      return;
    }
    if (statement instanceof IfStatement) {
      if (this.truthy(this.evaluate(statement.condition, scope)))
        this.execute(statement.thenBranch, scope);
      else if (statement.elseBranch) this.execute(statement.elseBranch, scope);
      return;
    }
    if (statement instanceof WhileStatement) {
      let iteration = 0;
      while (this.truthy(this.evaluate(statement.condition, scope))) {
        if (iteration > 0) this.runtime.recordStep(statement.location);
        iteration += 1;
        try {
          this.execute(statement.body, scope);
        } catch (signal) {
          if (signal instanceof BreakSignal) break;
          if (!(signal instanceof ContinueSignal)) throw signal;
        }
      }
      return;
    }
    if (statement instanceof ForStatement) {
      const loopScope = this.createScope(scope);
      this.runtime.enterBlockScope(loopScope);
      try {
        if (statement.initializer instanceof Statement)
          this.execute(statement.initializer, loopScope);
        else if (statement.initializer)
          this.evaluate(statement.initializer, loopScope);
        let iteration = 0;
        while (
          !statement.condition ||
          this.truthy(this.evaluate(statement.condition, loopScope))
        ) {
          if (iteration > 0) this.runtime.recordStep(statement.location);
          iteration += 1;
          try {
            this.execute(statement.body, loopScope);
          } catch (signal) {
            if (signal instanceof BreakSignal) break;
            if (!(signal instanceof ContinueSignal)) throw signal;
          }
          if (statement.increment)
            this.evaluate(statement.increment, loopScope);
        }
      } finally {
        this.runtime.leaveBlockScope(loopScope);
      }
      return;
    }
    if (statement instanceof FunctionDeclaration) {
      const closure = scope;
      scope.define(
        statement.name,
        new FunctionValue(
          statement.name,
          statement.parameters,
          statement.location,
          (...args) => this.invoke(statement, closure, args),
        ),
      );
      return;
    }
    if (statement instanceof ClassDeclaration) {
      const closure = scope;
      const methods = new Map(
        statement.methods.map(
          (method) =>
            [
              method.name,
              new FunctionValue(
                method.name,
                method.parameters,
                method.location,
                (...args) => this.invoke(method, closure, args),
                (receiver, args) =>
                  this.invoke(method, closure, args, receiver as InstanceValue),
              ),
            ] as const,
        ),
      );
      const classValue = new ClassValue(statement.name, methods, (args) => {
        const instance = new InstanceValue(statement.name, methods);
        const constructor = methods.get("constructor");
        if (constructor) this.invokeMethod(constructor, instance, args);
        return instance;
      });
      scope.define(statement.name, classValue);
      this.writeEvent(statement, statement.name, classValue);
      return;
    }
    if (statement instanceof ReturnStatement)
      throw new ReturnSignal(
        statement.value
          ? this.evaluate(statement.value, scope)
          : new PrimitiveValue(undefined),
      );
    if (statement instanceof BreakStatement) throw new BreakSignal();
    if (statement instanceof ContinueStatement) throw new ContinueSignal();
    throw new Error(
      `Statement '${statement.constructor.name}' is not executable.`,
    );
  }

  private executeImport(statement: ImportDeclaration, scope: Scope): void {
    const moduleScope = this.loadModule(statement.source);

    if (statement.namespace) {
      scope.define(
        statement.namespace,
        new ObjectValue(new Map(moduleScope.entries())),
      );
    }

    statement.specifiers.forEach((specifier) => {
      if (!moduleScope.hasOwn(specifier.imported))
        throw new Error(
          `Module '${statement.source}' does not export '${specifier.imported}'.`,
        );
      scope.define(specifier.local, moduleScope.getOwn(specifier.imported)!);
    });
  }

  private loadModule(specifier: string): Scope {
    if (!this.modules)
      throw new Error("Imports require a configured module registry.");

    const parentId =
      this.moduleIdStack[this.moduleIdStack.length - 1] ?? this.entryModuleId;
    const resolved = this.modules.resolve(specifier, parentId);
    if (!resolved)
      throw new Error(
        parentId
          ? `Cannot resolve module '${specifier}' from '${parentId}'.`
          : `Cannot resolve module '${specifier}'.`,
      );

    const cached = this.moduleCache.get(resolved.id);
    if (cached) return cached;

    let program: Program;
    try {
      program = new Parser(new Lexer(resolved.source).tokenize()).parse();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to parse module '${resolved.id}': ${message}`);
    }

    const moduleScope = this.runtime.registerModuleScope(
      new Scope(this.runtime.globals),
    );
    this.moduleCache.set(resolved.id, moduleScope);
    this.moduleDepth += 1;
    this.moduleIdStack.push(resolved.id);
    try {
      program.statements.forEach((statement) =>
        this.execute(statement, moduleScope),
      );
    } finally {
      this.moduleIdStack.pop();
      this.moduleDepth -= 1;
    }
    return moduleScope;
  }

  private emit(event: ExecutionEvent): void {
    if (this.moduleDepth > 0) return;
    this.runtime.emit(event);
  }

  private bindPattern(
    pattern: BindingPattern,
    value: RuntimeValue,
    scope: Scope,
    visualized = false,
  ): { name: string; value: RuntimeValue }[] {
    if (pattern instanceof IdentifierPattern) {
      scope.define(pattern.name, value, undefined, visualized);
      return [{ name: pattern.name, value }];
    }
    if (pattern instanceof ObjectBindingPattern) {
      return pattern.properties.flatMap((property) =>
        this.bindPattern(
          property.value,
          this.destructuredProperty(value, property.key),
          scope,
          visualized,
        ),
      );
    }
    if (pattern instanceof ArrayBindingPattern) {
      return pattern.elements.flatMap((element, index) =>
        element
          ? this.bindPattern(
              element,
              this.destructuredProperty(value, String(index)),
              scope,
              visualized,
            )
          : [],
      );
    }
    throw new Error("Unsupported binding pattern.");
  }
  private destructuredProperty(
    value: RuntimeValue,
    name: string,
  ): RuntimeValue {
    if (value instanceof ObjectValue)
      return value.properties.get(name) ?? new PrimitiveValue(undefined);
    if (value instanceof ArrayValue) {
      if (name === "length") return new PrimitiveValue(value.length);
      if (/^\d+$/.test(name)) {
        const index = Number(name);
        return index < value.length
          ? value.read(index)
          : new PrimitiveValue(undefined);
      }
      return new PrimitiveValue(undefined);
    }
    throw new Error(`Cannot destructure ${value.runtimeType} value.`);
  }

  /** Collects the `let vis` bindings visible in the scope chain, with their
   * current values, for display in recursion tree nodes. */
  private collectVisVariables(
    scope: Scope,
  ): readonly { name: string; value: RuntimeValue }[] {
    const names: string[] = [];
    const pairs: { name: string; value: RuntimeValue }[] = [];
    let current: Scope | undefined = scope;
    while (current) {
      for (const [name] of current.entries()) {
        if (current.isVisualized(name) && !names.includes(name)) {
          names.push(name);
          pairs.push({ name, value: current.getOwn(name)! });
        }
      }
      current = current.parentScope;
    }
    return pairs;
  }

  /** Statically collects names bound by `let rec` declarations inside a body,
   * so they appear in recursion tree nodes even though they are not yet
   * defined when the rectrace call node is created. */
  private collectRecDeclarations(body: BlockStatement): string[] {
    const names: string[] = [];
    const walk = (statement: Statement): void => {
      if (statement instanceof VariableDeclarationStatement) {
        if (statement.recursionVisible) {
          const bound = bindingNames(statement.pattern);
          for (const name of bound) {
            if (!names.includes(name)) names.push(name);
          }
        }
        return;
      }
      if (statement instanceof BlockStatement) {
        statement.statements.forEach(walk);
        return;
      }
      if (statement instanceof IfStatement) {
        walk(statement.thenBranch);
        if (statement.elseBranch) walk(statement.elseBranch);
        return;
      }
      if (statement instanceof WhileStatement) {
        walk(statement.body);
        return;
      }
      if (statement instanceof ForStatement) {
        walk(statement.body);
        return;
      }
    };
    body.statements.forEach(walk);
    return names;
  }
  private invoke(
    declaration: FunctionDeclaration,
    closure: Scope,
    args: readonly RuntimeValue[],
    receiver?: InstanceValue,
  ): RuntimeValue {
    // Bindings resolve through the lexical closure, but the environment tree
    // should mirror the call stack: the callee is nested inside its caller.
    const caller = this.runtime.callStack[this.runtime.callStack.length - 1];
    const locals = this.createScope(closure, caller?.locals ?? closure);
    if (receiver) locals.define("this", receiver);
    // `novis function` omits the call frame from the visualization only; the
    // scope is still created and executes normally.
    if (!declaration.visualized) locals.hideFromVisualization();
    declaration.parameters.forEach((parameter, index) =>
      this.bindPattern(
        parameter,
        args[index] ?? new PrimitiveValue(undefined),
        locals,
      ),
    );

    // `rectrace function`: notify the runtime before entering the body so the
    // recursion tree can be built.
    if (declaration.rectrace) {
      const parameterNames = declaration.parameters.flatMap((p) =>
        bindingNames(p),
      );
      const recNames = this.collectRecDeclarations(declaration.body);
      const visVariables: { name: string; value: RuntimeValue }[] = [];
      // Parameter values are bound already; capture them by value.
      for (const name of parameterNames) {
        const value = locals.getOwn(name) ?? new PrimitiveValue(undefined);
        visVariables.push({ name, value });
      }
      // `let rec` locals are assigned inside the body, so reserve them with an
      // undefined value until the assignment runs.
      for (const name of recNames) {
        if (!visVariables.some((entry) => entry.name === name)) {
          visVariables.push({ name, value: new PrimitiveValue(undefined) });
        }
      }
      // `let vis` bindings visible in the scope chain.
      for (const pair of this.collectVisVariables(locals)) {
        if (!visVariables.some((entry) => entry.name === pair.name)) {
          visVariables.push(pair);
        }
      }
      this.runtime.enterRectrace(
        declaration.name,
        declaration.location,
        visVariables,
      );
      this.emit({
        type: ExecutionEventType.RectraceCall,
        location: declaration.location,
        payload: { name: declaration.name, depth: this.runtime.recursionDepth },
      });
    }

    this.runtime.enterFrame({
      functionName: declaration.name,
      locals,
      callLocation: declaration.location,
    });
    this.emit({
      type: ExecutionEventType.Call,
      location: declaration.location,
      payload: { name: declaration.name, environmentId: locals.id },
    });
    let result = new PrimitiveValue(undefined) as RuntimeValue;
    let completed = false;
    try {
      this.currentScope = locals;
      this.execute(declaration.body, locals);
      result = new PrimitiveValue(undefined);
      completed = true;
    } catch (signal) {
      if (signal instanceof ReturnSignal) {
        result = signal.value;
        completed = true;
      }
      else throw signal;
    } finally {
      this.currentScope = undefined;
      this.runtime.leaveFrame();
      if (declaration.rectrace) {
        this.runtime.exitRectrace(declaration.location);
        this.emit({
          type: ExecutionEventType.RectraceReturn,
          location: declaration.location,
          payload: { name: declaration.name, depth: this.runtime.recursionDepth },
        });
      }
      if (completed) {
        this.emit({
          type: ExecutionEventType.Return,
          location: declaration.location,
          payload: { name: declaration.name, value: result },
        });
      }
    }
    return result;
  }
  private invokeMethod(
    method: FunctionValue,
    receiver: InstanceValue,
    args: readonly RuntimeValue[],
  ): RuntimeValue {
    return method.receiverCall
      ? method.receiverCall(receiver, args)
      : method.call(...args);
  }
  private evaluate(expression: Expression, scope: Scope): RuntimeValue {
    if (expression instanceof LiteralExpression)
      return new PrimitiveValue(expression.value);
    if (expression instanceof IdentifierExpression) {
      const value = scope.get(expression.name);
      this.emit({
        type: ExecutionEventType.Read,
        location: expression.location,
        payload: { name: expression.name, value },
      });
      return value;
    }
    if (expression instanceof ThisExpression) return scope.get("this");
    if (expression instanceof NewExpression) {
      const callee = this.evaluate(expression.callee, scope);
      const args = expression.argumentsList.map((argument) =>
        this.evaluate(argument, scope),
      );
      if (!(callee instanceof ClassValue))
        throw new Error("Only classes can be constructed with 'new'.");
      return callee.construct(args);
    }
    if (expression instanceof ArrayExpression)
      return new ArrayValue(
        `array-${++this.objectId}`,
        expression.elements.map((item) => this.evaluate(item, scope)),
      );
    if (expression instanceof ObjectExpression)
      return new ObjectValue(
        new Map(
          expression.properties.map((property) => [
            property.key,
            this.evaluate(property.value, scope),
          ]),
        ),
      );
    if (expression instanceof UnaryExpression)
      return this.evaluateUnary(expression, scope);
    if (expression instanceof BinaryExpression)
      return this.evaluateBinary(expression, scope);
    if (expression instanceof IndexExpression) {
      const object = this.evaluate(expression.object, scope);
      const index = this.primitive(this.evaluate(expression.index, scope));
      return this.readProperty(object, String(index));
    }
    if (expression instanceof MemberExpression)
      return this.member(expression, scope);
    if (expression instanceof CallExpression) {
      const callee = this.evaluate(expression.callee, scope);
      const args = expression.argumentsList.map((argument) =>
        this.evaluate(argument, scope),
      );
      if (!(callee instanceof FunctionValue))
        throw new Error("Only functions can be called.");
      return callee.call(...args);
    }
    throw new Error(
      `Expression '${expression.constructor.name}' is not executable.`,
    );
  }
  private evaluateUnary(
    expression: UnaryExpression,
    scope: Scope,
  ): RuntimeValue {
    if (expression.operator === "++" || expression.operator === "--") {
      const current = this.evaluate(expression.operand, scope);
      const next = new PrimitiveValue(
        this.number(current) + (expression.operator === "++" ? 1 : -1),
      );
      this.assign(expression.operand, next, scope);
      return expression.prefix ? next : current;
    }
    const value = this.evaluate(expression.operand, scope);
    if (expression.operator === "!")
      return new PrimitiveValue(!this.truthy(value));
    if (expression.operator === "-")
      return new PrimitiveValue(-this.number(value));
    if (expression.operator === "+")
      return new PrimitiveValue(this.number(value));
    throw new Error(`Unsupported unary operator '${expression.operator}'.`);
  }
  private evaluateBinary(
    expression: BinaryExpression,
    scope: Scope,
  ): RuntimeValue {
    if (expression.operator === "=") {
      const value = this.evaluate(expression.right, scope);
      this.assign(expression.left, value, scope);
      return value;
    }
    if (["+=", "-=", "*=", "/="].includes(expression.operator))
      return this.applyCompound(expression, scope);
    const left = this.evaluate(expression.left, scope);
    if (expression.operator === "&&")
      return this.truthy(left) ? this.evaluate(expression.right, scope) : left;
    if (expression.operator === "||")
      return this.truthy(left) ? left : this.evaluate(expression.right, scope);
    const right = this.evaluate(expression.right, scope);
    const leftValue = this.primitive(left);
    const rightValue = this.primitive(right);
    this.emit({
      type: ExecutionEventType.Compare,
      location: expression.location,
      payload: {
        operator: expression.operator,
        left: leftValue,
        right: rightValue,
      },
    });
    switch (expression.operator) {
      case "+":
        return new PrimitiveValue(
          typeof leftValue === "string" || typeof rightValue === "string"
            ? String(leftValue) + String(rightValue)
            : this.number(left) + this.number(right),
        );
      case "-":
        return new PrimitiveValue(this.number(left) - this.number(right));
      case "*":
        return new PrimitiveValue(this.number(left) * this.number(right));
      case "/":
        return new PrimitiveValue(this.number(left) / this.number(right));
      case "%":
        return new PrimitiveValue(this.number(left) % this.number(right));
      case "==":
      case "===":
        return new PrimitiveValue(leftValue === rightValue);
      case "!=":
      case "!==":
        return new PrimitiveValue(leftValue !== rightValue);
      case ">":
        return new PrimitiveValue(this.number(left) > this.number(right));
      case ">=":
        return new PrimitiveValue(this.number(left) >= this.number(right));
      case "<":
        return new PrimitiveValue(this.number(left) < this.number(right));
      case "<=":
        return new PrimitiveValue(this.number(left) <= this.number(right));
      case "in":
        return new PrimitiveValue(this.hasProperty(left, String(rightValue)));
      default:
        throw new Error(`Unsupported operator '${expression.operator}'.`);
    }
  }
  private applyCompound(
    expression: BinaryExpression,
    scope: Scope,
  ): RuntimeValue {
    const current = this.evaluate(expression.left, scope);
    const right = this.evaluate(expression.right, scope);
    const op = expression.operator[0];
    const value = this.evaluateBinary(
      new BinaryExpression(
        expression.location,
        new LiteralExpression(
          expression.left.location,
          this.primitiveValue(current),
        ),
        op,
        new LiteralExpression(
          expression.right.location,
          this.primitiveValue(right),
        ),
      ),
      scope,
    );
    this.assign(expression.left, value, scope);
    return value;
  }
  private applyAssignment(
    statement: AssignmentStatement,
    scope: Scope,
  ): RuntimeValue {
    if (statement.operator === "=") {
      const value = this.evaluate(statement.value, scope);
      this.assign(statement.target, value, scope);
      return value;
    }
    return this.applyCompound(
      new BinaryExpression(
        statement.location,
        statement.target,
        statement.operator,
        statement.value,
      ),
      scope,
    );
  }
  private assign(target: Expression, value: RuntimeValue, scope: Scope): void {
    if (target instanceof IdentifierExpression) {
      scope.defineOrAssign(target.name, value);
      return;
    }
    if (target instanceof MemberExpression) {
      const object = this.evaluate(target.object, scope);
      this.writeProperty(object, target.member, value);
      return;
    }
    if (target instanceof IndexExpression) {
      const object = this.evaluate(target.object, scope);
      const index = String(this.primitive(this.evaluate(target.index, scope)));
      this.writeProperty(object, index, value);
      return;
    }
    throw new Error("Invalid assignment target.");
  }
  private member(expression: MemberExpression, scope: Scope): RuntimeValue {
    const object = this.evaluate(expression.object, scope);
    if (object instanceof InstanceValue) {
      const field = object.properties.get(expression.member);
      if (field) return field;
      const method = object.methods.get(expression.member);
      if (method)
        return new FunctionValue(
          method.name,
          method.parameters,
          method.declarationLocation,
          (...args) => this.invokeMethod(method, object, args),
        );
    }
    if (object instanceof ArrayValue && expression.member === "length")
      return new PrimitiveValue(object.length);
    if (object instanceof ArrayValue && expression.member === "push")
      return new FunctionValue(
        "push",
        ["value"],
        expression.location,
        (...args) => {
          object.values.push(args[0] ?? new PrimitiveValue(undefined));
          return new PrimitiveValue(object.length);
        },
      );
    if (object instanceof ArrayValue && expression.member === "pop")
      return new FunctionValue(
        "pop",
        [],
        expression.location,
        () => object.values.pop() ?? new PrimitiveValue(undefined),
      );
    return this.readProperty(object, expression.member);
  }
  private readProperty(object: RuntimeValue, name: string): RuntimeValue {
    if (object instanceof ObjectValue)
      return object.properties.get(name) ?? new PrimitiveValue(undefined);
    if (object instanceof ArrayValue && /^\d+$/.test(name))
      return object.read(Number(name));
    if (
      object instanceof PrimitiveValue &&
      typeof object.value === "string"
    ) {
      const text = object.value;
      if (name === "length") return new PrimitiveValue(text.length);
      if (/^\d+$/.test(name) && Number(name) < text.length)
        return new PrimitiveValue(text[Number(name)]);
    }
    throw new Error(`Value has no member '${name}'.`);
  }

  /** Evaluates a focus/unfocus target expression and calls the runtime. */
  private applyFocus(
    target: Expression,
    scope: Scope,
    focus: boolean,
  ): void {
    if (target instanceof IndexExpression) {
      const obj = this.evaluate(target.object, scope);
      const indexValue = this.evaluate(target.index, scope);
      const key = indexValue instanceof PrimitiveValue
        ? String(indexValue.value)
        : String(indexValue);
      if (obj instanceof ArrayValue) {
        const index = Number(key);
        if (focus) obj.focus(index);
        else obj.unfocusIndex(index);
      } else if (obj instanceof ObjectValue) {
        if (focus) obj.focusField(key);
        else obj.unfocusField(key);
      } else {
        throw new Error("focus target must be an array index or object field.");
      }
      return;
    }
    if (target instanceof MemberExpression) {
      const object = this.evaluate(target.object, scope);
      if (!(object instanceof ObjectValue))
        throw new Error("focus target must be an object or instance field.");
      if (focus) object.focusField(target.member);
      else object.unfocusField(target.member);
      return;
    }
    throw new Error(
      "focus/unfocus target must be an array index (arr[i]) or field (obj.field).",
    );
  }
  private writeProperty(
    object: RuntimeValue,
    name: string,
    value: RuntimeValue,
  ): void {
    if (object instanceof ObjectValue) {
      object.properties.set(name, value);
      return;
    }
    if (object instanceof ArrayValue && /^\d+$/.test(name)) {
      object.write(Number(name), value);
      return;
    }
    throw new Error(`Cannot write property '${name}'.`);
  }
  private hasProperty(object: RuntimeValue, name: string): boolean {
    return object instanceof ObjectValue
      ? object.properties.has(name)
      : object instanceof ArrayValue &&
          (name === "length" || /^\d+$/.test(name));
  }
  private installBuiltins(): void {
    this.runtime.globals.defineBuiltin(
      "console",
      new ObjectValue(
        new Map([
          [
            "log",
            new FunctionValue(
              "console.log",
              [],
              this.program.location,
              (...args) => {
                this.emit({
                  type: ExecutionEventType.Write,
                  location: this.program.location,
                  payload: {
                    output: args
                      .map((value) => this.formatOutput(value))
                      .join(" "),
                  },
                });
                return new PrimitiveValue(undefined);
              },
            ),
          ],
        ]),
      ),
    );
    this.runtime.globals.defineBuiltin(
      "Number",
      new FunctionValue(
        "Number",
        ["value"],
        this.program.location,
        (value) => new PrimitiveValue(this.number(value)),
      ),
    );
    this.runtime.globals.defineBuiltin(
      "String",
      new FunctionValue(
        "String",
        ["value"],
        this.program.location,
        (value) => new PrimitiveValue(String(this.primitive(value))),
      ),
    );
    this.runtime.globals.defineBuiltin(
      "Array",
      new FunctionValue(
        "Array",
        [],
        this.program.location,
        () => new ArrayValue(`array-${++this.objectId}`, []),
      ),
    );
    this.runtime.globals.defineBuiltin(
      "Math",
      new ObjectValue(
        new Map<string, RuntimeValue>(
          [
            ["abs", (value: unknown) => Math.abs(Number(value))],
            ["floor", (value: unknown) => Math.floor(Number(value))],
            ["ceil", (value: unknown) => Math.ceil(Number(value))],
            ["round", (value: unknown) => Math.round(Number(value))],
            ["sqrt", (value: unknown) => Math.sqrt(Number(value))],
            [
              "min",
              (...values: unknown[]) => Math.min(...values.map(Number)),
            ],
            [
              "max",
              (...values: unknown[]) => Math.max(...values.map(Number)),
            ],
          ].map(
            ([name, implementation]) =>
              [
                name,
                new FunctionValue(
                  `Math.${name}`,
                  [],
                  this.program.location,
                  (...args) =>
                    new PrimitiveValue(
                      (
                        implementation as (
                          ...values: unknown[]
                        ) => number
                      )(...args.map((value) => this.primitive(value))),
                    ),
                ),
              ] as [string, RuntimeValue],
          ),
        ),
      ),
    );
  }
  private writeEvent(
    statement: Statement,
    name: string,
    value: RuntimeValue,
  ): void {
    this.emit({
      type: ExecutionEventType.Write,
      location: statement.location,
      payload: { name, value },
    });
  }
  private createScope(parent: Scope, environmentParent?: Scope): Scope {
    const scope = this.runtime.registerScope(new Scope(parent, environmentParent));
    // Block/loop/closure scopes inside a hidden function stay hidden too, so
    // `novis function` removes the whole local environment subtree without
    // affecting execution or calls it makes to other functions.
    if (parent.isHiddenFromVisualization()) scope.hideFromVisualization();
    return scope;
  }
  private primitive(value: RuntimeValue): unknown {
    if (value instanceof PrimitiveValue) return value.value;
    return value;
  }
  /** Console output formatting: primitives as-is, RuntimeObjects rendered. */
  private formatOutput(value: RuntimeValue): string {
    if (value instanceof PrimitiveValue) return String(value.value);
    return displayValue(value);
  }
  private primitiveValue(
    value: RuntimeValue,
  ): number | string | boolean | null | undefined {
    const primitive = this.primitive(value);
    if (
      primitive === null ||
      primitive === undefined ||
      typeof primitive === "number" ||
      typeof primitive === "string" ||
      typeof primitive === "boolean"
    )
      return primitive;
    throw new Error("Expected a primitive value.");
  }
  private number(value: RuntimeValue): number {
    const primitive = this.primitive(value);
    if (typeof primitive === "number") return primitive;
    if (typeof primitive === "string" && primitive.trim() !== "")
      return Number(primitive);
    throw new Error("Expected a number.");
  }
  private truthy(value: RuntimeValue): boolean {
    const primitive = this.primitive(value);
    return (
      primitive !== false &&
      primitive !== null &&
      primitive !== undefined &&
      primitive !== 0 &&
      primitive !== ""
    );
  }
}
