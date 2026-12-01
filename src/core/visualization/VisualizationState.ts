import { ExecutionEventType } from "../execution/ExecutionEvent";
import { RuntimeSnapshot } from "../runtime/Runtime";
import {
  ArrayValue,
  displayValue,
  InstanceValue,
  ObjectValue,
  PrimitiveValue,
  RuntimeObject,
  RuntimeValue,
} from "../runtime/Values";
import { RecursionTreeNode } from "../runtime/Runtime";

export interface VisualVariable {
  readonly name: string;
  readonly value: string;
  readonly runtimeType?: string;
  readonly objectId?: string;
  readonly className?: string;
  readonly isObject?: boolean;
  readonly builtin?: boolean;
}

export interface VisualEnvironment {
  readonly id: string;
  readonly parentId?: string;
  readonly kind: "global" | "module" | "function" | "block";
  readonly active: boolean;
  /** `novis function` environments are kept for hierarchy but never drawn. */
  readonly hidden?: boolean;
  readonly variables: readonly VisualVariable[];
}

export interface VisualArray {
  readonly type: "array";
  readonly id: string;
  readonly label: string;
  readonly values: readonly string[];
  readonly activeIndices: readonly number[];
  readonly focusedIndices: readonly number[];
}

export interface VisualInstance {
  readonly type: "instance";
  readonly id: string;
  readonly label: string;
  readonly className: string;
  readonly fields: readonly VisualVariable[];
  readonly focusedFields: readonly string[];
  readonly focusedLabels: readonly string[];
}

export interface VisualObject {
  readonly type: "object";
  readonly id: string;
  readonly label: string;
  readonly fields: readonly VisualVariable[];
  readonly focusedFields: readonly string[];
  readonly focusedLabels: readonly string[];
}

export type VisualObjectNode = VisualArray | VisualInstance | VisualObject;

export interface VisualizationState {
  readonly environments: readonly VisualEnvironment[];
  readonly objects: readonly VisualObjectNode[];
  readonly activeOperation?: ExecutionEventType;
  readonly stepIndex: number;
  readonly rootEnvironmentId?: string;
  /** Current recursion depth (0 when not inside a rectraced function). */
  readonly recursionDepth: number;
  /** Roots of the recursion tree built by rectraced functions. */
  readonly recursionTree: readonly RecursionTreeNode[];
}

export class VisualizationProjector {
  public project(snapshot: RuntimeSnapshot): VisualizationState {
    // Keep every environment so the projected list still carries the full
    // parent chain (call stack + lexical nesting). Only the variable rows are
    // filtered down to `let vis` bindings; dropping environments here would
    // re-parent calls straight onto global and flatten the nest.
    const entries = snapshot.environments.map((environment) => {
      const hidden = environment.hiddenFromVisualization === true;
      const variables = hidden
        ? []
        : environment.variables.filter(
            (variable) =>
              !variable.builtin &&
              (variable.visualized || variable.isObject),
          );
      return { environment, hidden, variables };
    });

    const environments = entries.map(({ environment, hidden, variables }) => ({
      id: environment.id,
      parentId: environment.parentId,
      kind: environment.kind,
      active: environment.active,
      hidden,
      variables: variables.map((variable) =>
        this.projectVariable(variable.name, variable.value, variable),
      ),
    }));

    const objects: VisualObjectNode[] = [];
    const globalSeen = new WeakSet<RuntimeObject>();
    entries.forEach(({ environment, hidden, variables }) => {
      if (hidden) return;
      // Match the inspector's scope policy: only live, global, and module
      // bindings contribute data-structure cards.
      if (
        !environment.active &&
        environment.kind !== "global" &&
        environment.kind !== "module"
      )
        return;
      variables.forEach((variable) => {
        // Avoid duplicating standalone cards for alias variables (e.g. a
        // function parameter referencing an already-projected array or node),
        // while letting each unvisited root structure project its full nested
        // graph even if one of its child nodes was previously bound separately.
        if (
          variable.value instanceof RuntimeObject &&
          globalSeen.has(variable.value)
        )
          return;
        this.projectObject(
          variable.name,
          variable.value,
          objects,
          new WeakSet<RuntimeObject>(),
          globalSeen,
        );
      });
    });

    const lastEvent = snapshot.events[snapshot.events.length - 1];
    return {
      environments,
      objects,
      activeOperation: lastEvent?.type,
      stepIndex: snapshot.stepIndex,
      rootEnvironmentId: snapshot.globalEnvironmentId,
      recursionDepth: snapshot.recursionDepth,
      recursionTree: snapshot.recursionTree,
    };
  }

  private projectObject(
    label: string,
    value: RuntimeValue,
    objects: VisualObjectNode[],
    seen: WeakSet<RuntimeObject>,
    globalSeen: WeakSet<RuntimeObject>,
  ): void {
    if (value instanceof ArrayValue) {
      if (seen.has(value)) return;
      seen.add(value);
      globalSeen.add(value);
      objects.push(this.projectArray(label, value));
      // Arrays of arrays (matrix rows, weighted graph edge pairs) surface as
      // their own projected rows so class renderers can draw them individually.
      // Nested object arrays (such as tree `children`) also project elements so
      // tree/node visualizers can walk all child nodes.
      const nestedArray = label.includes(".");
      value.values.forEach((item, index) => {
        if (item instanceof ArrayValue)
          this.projectObject(`${label}.${index}`, item, objects, seen, globalSeen);
        else if (nestedArray)
          this.projectNested(`${label}.${index}`, item, objects, seen, globalSeen);
      });
      return;
    }
    if (value instanceof InstanceValue) {
      if (seen.has(value)) return;
      seen.add(value);
      globalSeen.add(value);
      objects.push({
        type: "instance",
        id: `${value.className}:${label}`,
        label,
        className: value.className,
        fields: [...value.properties.entries()].map(([name, item]) =>
          this.projectVariable(name, item),
        ),
        focusedFields: [...value.focusedFields],
        focusedLabels: [...value.focusedNested],
      });
      value.properties.forEach((item, name) =>
        this.projectNested(`${label}.${name}`, item, objects, seen, globalSeen),
      );
      return;
    }
    if (value instanceof ObjectValue) {
      if (seen.has(value)) return;
      seen.add(value);
      globalSeen.add(value);
      objects.push({
        type: "object",
        id: `object:${label}`,
        label,
        fields: [...value.properties.entries()].map(([name, item]) =>
          this.projectVariable(name, item),
        ),
        focusedFields: [...value.focusedFields],
        focusedLabels: [...value.focusedNested],
      });
      value.properties.forEach((item, name) =>
        this.projectNested(`${label}.${name}`, item, objects, seen, globalSeen),
      );
    }
  }

  private projectNested(
    label: string,
    value: RuntimeValue,
    objects: VisualObjectNode[],
    seen: WeakSet<RuntimeObject>,
    globalSeen: WeakSet<RuntimeObject>,
  ): void {
    if (
      value instanceof ArrayValue ||
      value instanceof InstanceValue ||
      value instanceof ObjectValue
    )
      this.projectObject(label, value, objects, seen, globalSeen);
  }

  private projectArray(label: string, value: ArrayValue): VisualArray {
    return {
      type: "array",
      id: value.id,
      label,
      values: value.values.map((item) => this.display(item)),
      activeIndices: [...value.activeIndices],
      focusedIndices: [...value.focusedIndices],
    };
  }

  private projectVariable(
    name: string,
    value: RuntimeValue,
    snapshot?: {
      runtimeType?: string;
      objectId?: string;
      className?: string;
      isObject?: boolean;
      builtin?: boolean;
    },
  ): VisualVariable {
    return {
      name,
      value: this.display(value),
      runtimeType: snapshot?.runtimeType ?? value.runtimeType,
      objectId: snapshot?.objectId,
      className:
        snapshot?.className ??
        (value instanceof InstanceValue ? value.className : undefined),
      isObject: snapshot?.isObject ?? !(value instanceof PrimitiveValue),
      builtin: snapshot?.builtin,
    };
  }

  private display(value: RuntimeValue): string {
    return displayValue(value);
  }
}
