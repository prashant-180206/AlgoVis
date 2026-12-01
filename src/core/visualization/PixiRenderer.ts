import { Application, Container, Graphics, Text } from "pixi.js";
import {
  buildEnvironmentForest,
  type EnvironmentTreeNode,
} from "./EnvironmentTree";
import type {
  VisualArray,
  VisualEnvironment,
  VisualInstance,
  VisualObjectNode,
  VisualVariable,
  VisualizationState,
} from "./VisualizationState";
import { classCardHeight } from "./ClassVisualizers";
import { RecursionTreeNode } from "../runtime/Runtime";
import { PrimitiveValue, displayValue } from "../runtime/Values";

const FONT_FAMILY = "DM Mono, IBM Plex Mono, monospace";

const ENVIRONMENT_FILLS = [0x141d16, 0x19241b, 0x1e2b20, 0x233226] as const;
const ENVIRONMENT_STROKES = [0x7d9168, 0x687c58, 0x56694a, 0x485a40] as const;

const COLORS = {
  card: 0x18241c,
  cardInactive: 0x151b17,
  cardStroke: 0x526456,
  cardStrokeActive: 0x8aa65f,
  title: 0xd8f27a,
  muted: 0x5f7162,
  text: 0xd7e2d6,
  value: 0xc6d8a9,
  tile: 0x253229,
  tileStroke: 0x526456,
  tileActive: 0xd7f56b,
  tileActiveStroke: 0xeaff9b,
  tileActiveText: 0x172014,
  tileFocus: 0x3d5044,
  tileFocusStroke: 0x8aa65f,
  panel: 0x18241c,
} as const;

interface Point {
  x: number;
  y: number;
}

interface EnvironmentLayout {
  readonly node: EnvironmentTreeNode<VisualEnvironment>;
  readonly variables: readonly VisualVariable[];
  readonly children: readonly EnvironmentLayout[];
  readonly height: number;
}

export interface PixiTextOptions {
  size?: number;
  color?: number;
  bold?: boolean;
  anchorX?: number;
}

export interface PixiRenderContext {
  readonly container: Container;
  /** Every projected object node, so class renderers can pull nested arrays. */
  readonly objects: readonly VisualObjectNode[];
  addText: (
    value: string,
    x: number,
    y: number,
    options?: PixiTextOptions,
  ) => Text;
}

export type SpecialPixiInstanceRenderer = (
  context: PixiRenderContext,
  object: VisualInstance,
  x: number,
  y: number,
  width: number,
  height: number,
) => void;

/**
 * PixiJS renderer for the projected visualization state.
 *
 * The renderer owns a Pixi Application plus one world container. Panning moves
 * the world; every `render(state)` call rebuilds the display list from the
 * immutable projection, so a step change is always a complete, safe redraw.
 */
export class PixiRenderer {
  private app?: Application;
  private host?: HTMLElement;
  private resizeObserver?: ResizeObserver;
  private readonly world = new Container();
  private readonly content = new Container();
  private readonly specialRenderers = new Map<string, SpecialPixiInstanceRenderer>();
  private state?: VisualizationState;
  private removedListeners?: () => void;
  private destroyed = false;
  private dragging = false;
  private lastPointer?: Point;
  /** Fits once when the first visualized content appears, then leaves the view alone. */
  private hasFitted = false;

  public registerClassRenderer(
    className: string,
    renderer: SpecialPixiInstanceRenderer,
  ): void {
    // Class names arrive in any casing (Stack vs stack), so lookup keys are
    // normalized to lowercase once, at registration and lookup time.
    this.specialRenderers.set(className.toLowerCase(), renderer);
  }

  public async init(host: HTMLElement): Promise<void> {
    if (this.app || this.destroyed) return;
    this.host = host;
    const app = new Application();
    await app.init({
      width: Math.max(1, host.clientWidth),
      height: Math.max(1, host.clientHeight),
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      powerPreference: "high-performance",
    });
    if (this.destroyed) {
      app.destroy(
        { removeView: true, releaseGlobalResources: true },
        { children: true },
      );
      return;
    }
    this.app = app;
    app.canvas.style.display = "block";
    app.canvas.style.width = "100%";
    app.canvas.style.height = "100%";
    app.canvas.style.touchAction = "none";
    host.appendChild(app.canvas);

    this.world.addChild(this.content);
    app.stage.addChild(this.world);
    this.installPointerHandlers(app.canvas);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
  }

  public render(state: VisualizationState): void {
    this.state = state;
    this.draw();
    if (!this.hasFitted && this.hasContent()) {
      this.hasFitted = true;
      this.fitToView();
    }
  }

  private hasContent(): boolean {
    if (!this.state) return false;
    return (
      this.state.objects.length > 0 ||
      this.state.environments.some(
        (environment) => environment.variables.length > 0,
      )
    );
  }

  /** Labels nested under a special-rendered instance, drawn inside its card. */
  private absorbedNestedPrefixes(): readonly string[] {
    return this.state?.objects
      .filter(
        (object) =>
          object.type === "instance" &&
          this.hasSpecialRenderer(object.className),
      )
      .map((object) => `${object.label}.`) ?? [];
  }

  /**
   * Keyword-aware renderer lookup. Exact class-name match wins; otherwise
   * fall back to keyword matching so user-defined classes like `TraversalTree`,
   * `MyGraph`, or `CustomList` still get a dedicated visualization instead of
   * a plain fields panel.
   */
  private hasSpecialRenderer(className: string): boolean {
    const key = className.toLowerCase();
    if (this.specialRenderers.has(key)) return true;
    if (key.includes("treenode") || (key.includes("tree") && key.includes("node")))
      return this.specialRenderers.has("treenode");
    if (key.includes("listnode") || (key.includes("list") && key.includes("node")))
      return this.specialRenderers.has("listnode");
    if (key.includes("graph")) return this.specialRenderers.has("graph");
    if (key.includes("list")) return this.specialRenderers.has("linkedlist");
    if (key.includes("tree")) return this.specialRenderers.has("tree");
    return false;
  }

  /** Resolves a special renderer for a class name, with keyword fallback. */
  private resolveSpecialRenderer(
    className: string,
  ): SpecialPixiInstanceRenderer | undefined {
    const key = className.toLowerCase();
    const exact = this.specialRenderers.get(key);
    if (exact) return exact;
    if (key.includes("treenode") || (key.includes("tree") && key.includes("node")))
      return this.specialRenderers.get("treenode");
    if (key.includes("listnode") || (key.includes("list") && key.includes("node")))
      return this.specialRenderers.get("listnode");
    if (key.includes("graph")) return this.specialRenderers.get("graph");
    if (key.includes("list")) return this.specialRenderers.get("linkedlist");
    if (key.includes("tree")) return this.specialRenderers.get("tree");
    return undefined;
  }

  public panBy(deltaX: number, deltaY: number): void {
    this.world.x += deltaX;
    this.world.y += deltaY;
  }

  /** Toolbar zoom step in (+1) or out (-1), centered on the visible canvas. */
  public zoom(step: 1 | -1): void {
    const canvas = this.app?.canvas;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    this.zoomAt(
      step > 0 ? 1.2 : 1 / 1.2,
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
  }

  /**
   * Zoom so the canvas point under (clientX, clientY) stays put while the
   * world scales — zoom towards the cursor. Scale is clamped so content
   * can neither vanish nor blow past readable sizes.
   */
  private zoomAt(factor: number, clientX: number, clientY: number): void {
    const canvas = this.app?.canvas;
    if (!canvas) return;
    const current = this.world.scale.x;
    const scale = Math.min(4, Math.max(0.15, current * factor));
    if (scale === current) return;
    const rect = canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const worldX = (localX - this.world.x) / current;
    const worldY = (localY - this.world.y) / current;
    this.world.scale.set(scale);
    this.world.x = localX - worldX * scale;
    this.world.y = localY - worldY * scale;
  }

  public resetView(): void {
    this.hasFitted = true;
    this.fitToView();
  }

  /**
   * Scale and translate the world so the drawn content fits the visible
   * canvas on both axes. This runs automatically only for the first content,
   * and on demand from the toolbar; later steps and resizes leave the
   * user-controlled viewport alone.
   */
  private fitToView(): void {
    if (!this.app) return;
    const width = Math.max(1, this.app.screen.width);
    const height = Math.max(1, this.app.screen.height);
    const bounds = this.content.getLocalBounds();
    const contentWidth = Math.max(1, bounds.width);
    const contentHeight = Math.max(1, bounds.height);
    const margin = 26;
    const scale = Math.min(
      (width - margin * 2) / contentWidth,
      (height - margin * 2) / contentHeight,
      1,
    );
    const clamped = Math.max(0.05, scale);
    this.world.scale.set(clamped);
    this.world.x =
      (width - contentWidth * clamped) / 2 - bounds.x * clamped;
    this.world.y =
      (height - contentHeight * clamped) / 2 - bounds.y * clamped;
  }

  public destroy(): void {
    this.destroyed = true;
    this.removedListeners?.();
    this.removedListeners = undefined;
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    const app = this.app;
    this.app = undefined;
    this.state = undefined;
    if (app) {
      app.destroy(
        { removeView: true, releaseGlobalResources: true },
        { children: true },
      );
    }
  }

  private resize(): void {
    if (!this.app || !this.host) return;
    const width = Math.max(1, Math.floor(this.host.clientWidth));
    const height = Math.max(1, Math.floor(this.host.clientHeight));
    this.app.renderer.resize(width, height);
    this.draw();
  }

  private draw(): void {
    if (!this.app || !this.state) return;
    this.clearContent();
    const width = this.app.screen.width;
    const height = this.app.screen.height;
    const hasVisualizedVariables = this.state.environments.some(
      (environment) => environment.variables.length > 0,
    );
    if (!hasVisualizedVariables && this.state.objects.length === 0) {
      this.addText(
        "Declare a value with `let vis name = ...` to visualize it",
        width / 2,
        height / 2,
        { size: 13, color: 0x8d9c90, anchorX: 0.5 },
      );
      return;
    }
    const forest = buildEnvironmentForest(this.state.environments, {
      shouldInclude: (environment) => !environment.hidden && environment.active,
      includeAncestors: (environment) =>
        !environment.hidden &&
        (environment.kind === "global" ||
          environment.active ||
          environment.variables.some((variable) => !variable.builtin)),
      rootId: this.state.rootEnvironmentId,
    });
    let y = 22;
    y = this.drawEnvironmentForest(forest, width, y);
    if (this.state.objects.length > 0) {
      y += 18;
      this.addText("DATA STRUCTURES", 26, y, {
        size: 10,
        color: COLORS.muted,
        bold: true,
      });
      y += 20;
      // Children of a specially visualized instance (say a stack's items
      // array) live inside that instance's card, so they are not repeated
      // as standalone tiles beneath it.
      const absorbed = this.absorbedNestedPrefixes();
      const drawable = this.state.objects.filter(
        (object) =>
          !absorbed.some((prefix) => object.label.startsWith(prefix)),
      );
      // Cards wrap into rows instead of stretching into oversized
      // rectangles on wide canvases. Flex rule: once the laid-out stack of
      // rows becomes taller than two canvas widths (height/width > 2), the
      // packing relaxes the 470px card cap and reflows into extra columns
      // so the stage stays compact instead of turning into a tall sliver.
      const cardGap = 16;
      const rowGap = 18;
      const available = width - 48;
      const maxCardWidth = 470;
      const minCardWidth = 220;
      const heightOf = (object: (typeof drawable)[number]): number =>
        object.type === "array"
          ? 92
          : object.type === "object"
            ? Math.max(
                90,
                Math.min(300, 46 + object.fields.length * 22),
              )
            : classCardHeight(object, this.state?.objects ?? []);

      const pack = (columns: number) => {
        const cardWidth = Math.floor(
          (available - (columns - 1) * cardGap) / columns,
        );
        const rows = Array.from(
          { length: Math.ceil(drawable.length / columns) },
          (_, rowIndex) =>
            drawable.slice(
              rowIndex * columns,
              rowIndex * columns + columns,
            ),
        );
        const height = Math.max(
          0,
          rows.reduce(
            (total, row) =>
              total + Math.max(...row.map(heightOf), 0) + rowGap,
            -rowGap,
          ),
        );
        return { rows, cardWidth, height };
      };

      const widthBasedColumns = Math.max(
        1,
        Math.floor((available + cardGap) / (maxCardWidth + cardGap)),
      );
      const maxColumns = Math.min(
        drawable.length,
        Math.max(
          1,
          Math.floor((available + cardGap) / (minCardWidth + cardGap)),
        ),
      );
      let layout = pack(Math.min(drawable.length, widthBasedColumns));
      const aspectLimit = 2 * width;
      if (layout.height > aspectLimit) {
        for (let columns = widthBasedColumns + 1; columns <= maxColumns; columns += 1) {
          const candidate = pack(columns);
          if (candidate.height >= layout.height) continue;
          layout = candidate;
          if (layout.height <= aspectLimit) break;
        }
      }

      let yCursor = y;
      layout.rows.forEach((row) => {
        const rowHeight = Math.max(...row.map(heightOf), 0);
        const rowWidth =
          row.length * layout.cardWidth + (row.length - 1) * cardGap;
        const startX = 24 + Math.max(0, (available - rowWidth) / 2);
        row.forEach((object, index) => {
          this.drawObject(
            object,
            startX + Math.round(index * (layout.cardWidth + cardGap)),
            yCursor,
            layout.cardWidth,
            rowHeight,
          );
        });
        yCursor += rowHeight + rowGap;
      });
      y = yCursor;
    }
    if (this.state.recursionTree.length > 0) {
      y += 18;
      this.addText("RECURSION TREE", 26, y, {
        size: 10,
        color: COLORS.muted,
        bold: true,
      });
      y += 20;
      y = this.drawRecursionTree(width, y);
    }
  }

  private clearContent(): void {
    const children = this.content.removeChildren();
    children.forEach((child) => child.destroy({ children: true }));
  }

  private drawEnvironmentForest(
    forest: readonly EnvironmentTreeNode<VisualEnvironment>[],
    width: number,
    y: number,
  ): number {
    if (forest.length === 0) return y;
    const rootWidth = Math.max(320, Math.min(width - 48, 860));
    this.addText("ENVIRONMENT NEST", 26, y, {
      size: 10,
      color: COLORS.muted,
      bold: true,
    });
    this.addText("outer scope → nested block scope", 26, y + 15, {
      size: 9,
      color: 0x4f5e51,
    });
    let cursorY = y + 34;
    forest.forEach((node) => {
      const layout = this.layoutEnvironment(node, rootWidth);
      this.drawEnvironmentNode(layout, 24, cursorY, rootWidth, 0);
      cursorY += layout.height + 16;
    });
    return cursorY;
  }

  /** Draws the recursion tree built by `rectrace` functions. */
  private drawRecursionTree(_width: number, y: number): number {
    const nodes = this.state!.recursionTree;
    const nodeWidth = 110;
    const hGap = 20;
    const vGap = 16;

    // Compute subtree widths for a clean tree layout.
    const subtreeWidth = (node: RecursionTreeNode): number => {
      if (node.children.length === 0) return nodeWidth;
      const childrenWidth = node.children.reduce(
        (total, child) => total + subtreeWidth(child),
        0,
      );
      return Math.max(nodeWidth, childrenWidth + (node.children.length - 1) * hGap);
    };

    // Recursive layout: returns the y cursor after drawing this subtree.
    const drawSubtree = (
      node: RecursionTreeNode,
      x: number,
      depthY: number,
      parentCenterX?: number,
      parentBottomY?: number,
    ): number => {
      const visLineHeight = 10;
      const visPadding = 8;
      const visHeight = node.visVariables.length * visLineHeight;
      const nodeHeight = 34 + visPadding + visHeight;
      const cardBottom = depthY + nodeHeight;
      // Draw edge from parent
      if (parentCenterX !== undefined && parentBottomY !== undefined) {
        const line = new Graphics();
        line
          .moveTo(parentCenterX, parentBottomY)
          .lineTo(x + nodeWidth / 2, depthY)
          .stroke({ width: 1, color: 0x526456 });
        this.content.addChild(line);
      }

      // Draw node card
      const card = new Graphics();
      card
        .roundRect(x, depthY, nodeWidth, nodeHeight, 6)
        .fill(0x18241c)
        .stroke({ width: 1, color: 0x8aa65f });
      this.content.addChild(card);
      this.addText(
        node.functionName,
        x + 8,
        depthY + 10,
        { size: 10, color: 0xd8f27a, bold: true },
      );
      this.addText(
        `depth ${node.depth}`,
        x + 8,
        depthY + 22,
        { size: 9, color: 0x5f7162 },
      );
      node.visVariables.forEach((variable, index) => {
        const raw = variable.value;
        const str =
          raw instanceof PrimitiveValue
            ? String(raw.value)
            : displayValue(raw);
        const text = `${variable.name} = ${str}`;
        this.addText(
          text.length > 13 ? text.slice(0, 12) + "…" : text,
          x + 8,
          depthY + 34 + index * visLineHeight,
          { size: 8, color: 0x9fc5b8 },
        );
      });

      const myCenterX = x + nodeWidth / 2;
      const myBottomY = cardBottom;
      let childX = x;
      if (node.children.length > 0) {
        // Compute total width of children to center them under this node
        const totalChildWidth = node.children.reduce(
          (total, child) => total + subtreeWidth(child),
          0,
        ) + (node.children.length - 1) * hGap;
        childX = x + (nodeWidth - totalChildWidth) / 2;
      }

      let nextY = cardBottom + vGap;
      node.children.forEach((child) => {
        const childWidth = subtreeWidth(child);
        nextY = drawSubtree(child, childX, nextY, myCenterX, myBottomY);
        childX += childWidth + hGap;
      });
      return nextY;
    };

    let cursorY = y;
    let cursorX = 24;
    nodes.forEach((root) => {
      const rootWidth = subtreeWidth(root);
      cursorY = drawSubtree(root, cursorX, cursorY);
      cursorX += rootWidth + hGap;
    });
    return cursorY;
  }

  private layoutEnvironment(
    node: EnvironmentTreeNode<VisualEnvironment>,
    width: number,
  ): EnvironmentLayout {
    const variables = node.environment.variables.filter(
      (variable) => !variable.builtin,
    );
    const childWidth = Math.max(220, width - 26);
    const children = node.children.map((child) =>
      this.layoutEnvironment(child, childWidth),
    );
    const variableRows = Math.max(1, variables.length);
    const childrenHeight =
      children.length === 0
        ? 0
        : 4 +
          children.reduce((total, child) => total + child.height + 8, 0);
    const height = 36 + variableRows * 16 + 8 + childrenHeight;
    return { node, variables, children, height };
  }

  private drawEnvironmentNode(
    layout: EnvironmentLayout,
    x: number,
    y: number,
    width: number,
    depth: number,
  ): void {
    const environment = layout.node.environment;
    const active = environment.active;
    const fill =
      ENVIRONMENT_FILLS[Math.min(depth, ENVIRONMENT_FILLS.length - 1)] ??
      ENVIRONMENT_FILLS[ENVIRONMENT_FILLS.length - 1];
    const stroke =
      ENVIRONMENT_STROKES[Math.min(depth, ENVIRONMENT_STROKES.length - 1)] ??
      ENVIRONMENT_STROKES[ENVIRONMENT_STROKES.length - 1];

    // Each scope is a block drawn inside its parent's block. The fill gets
    // slightly lighter with depth and the border stays visible even for
    // inactive context scopes, so nesting reads without extra chrome.
    const panel = new Graphics();
    panel
      .roundRect(x, y, width, layout.height, 9)
      .fill(fill)
      .stroke({
        width: active ? 1.5 : 1,
        color: active ? COLORS.cardStrokeActive : stroke,
        alpha: active ? 1 : 0.6,
      });
    this.content.addChild(panel);

    const rail = new Graphics();
    rail
      .roundRect(x + 6, y + 9, 3, Math.max(10, layout.height - 18), 1.5)
      .fill(active ? COLORS.title : stroke)
      .alpha = active ? 0.85 : 0.4;
    this.content.addChild(rail);

    const title = `${depth > 0 ? "↳ " : ""}${environment.kind.toUpperCase()} · ${environment.id}`;
    this.addText(title, x + 16, y + 10, {
      size: 10,
      color: active ? COLORS.title : 0x8a9a8c,
      bold: true,
    });
    this.addText(
      layout.variables.length === 0
        ? "no bindings"
        : `${layout.variables.length} binding${layout.variables.length === 1 ? "" : "s"}`,
      x + width - 12,
      y + 11,
      {
        size: 9,
        color: active ? COLORS.muted : 0x4b5a4d,
        anchorX: 1,
      },
    );

    const separator = new Graphics();
    separator
      .moveTo(x + 12, y + 28)
      .lineTo(x + width - 12, y + 28)
      .stroke({ width: 1, color: stroke, alpha: 0.45 });
    this.content.addChild(separator);

    const variableStart = y + 36;
    if (layout.variables.length === 0) {
      this.addText(
        active ? "no user bindings" : "scope context",
        x + 16,
        variableStart + 2,
        { size: 11, color: active ? COLORS.muted : 0x6a766c },
      );
    } else {
      const maxCharacters = Math.max(8, Math.floor((width - 28) / 6.2));
      layout.variables.forEach((variable, index) => {
        this.addText(
          this.truncate(`${variable.name} = ${variable.value}`, maxCharacters),
          x + 16,
          variableStart + index * 16,
          {
            size: 11,
            color: active
              ? variable.isObject
                ? COLORS.value
                : COLORS.text
              : 0x8b968c,
          },
        );
      });
    }

    if (layout.children.length === 0) return;

    const childX = x + 22;
    const childWidth = Math.max(200, width - 34);
    const childStart =
      variableStart + Math.max(1, layout.variables.length) * 16 + 8;
    const guideHeight =
      layout.children.reduce((total, child) => total + child.height + 8, 0) - 8;
    const guide = new Graphics();
    guide
      .moveTo(x + 12, y + 32)
      .lineTo(x + 12, childStart + Math.max(0, guideHeight))
      .stroke({ width: 1, color: stroke, alpha: 0.65 });
    this.content.addChild(guide);

    let childY = childStart;
    layout.children.forEach((child) => {
      const connector = new Graphics();
      connector
        .moveTo(x + 12, childY + 17)
        .lineTo(childX, childY + 17)
        .stroke({ width: 1, color: stroke, alpha: 0.65 });
      this.content.addChild(connector);
      this.drawEnvironmentNode(child, childX, childY, childWidth, depth + 1);
      childY += child.height + 8;
    });
  }

  private drawObject(
    object: VisualObjectNode,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    if (object.type === "array")
      this.drawArray(object, x, y, width, height);
    else if (object.type === "instance") {
      const specialRenderer = this.resolveSpecialRenderer(object.className);
      if (specialRenderer) {
        specialRenderer(
          {
            container: this.content,
            objects: this.state?.objects ?? [],
            addText: (value, textX, textY, options) =>
              this.addText(value, textX, textY, options),
          },
          object,
          x,
          y,
          width,
          height,
        );
        return;
      }
      this.drawFieldsPanel(
        object.label,
        object.className,
        object.fields,
        x,
        y,
        width,
        height,
      );
    } else
      this.drawFieldsPanel(object.label, "object", object.fields, x, y, width, height);
  }

  private drawArray(
    object: VisualArray,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    this.addText(`${object.label.toUpperCase()} / ARRAY`, x, y, {
      size: 10,
      color: COLORS.title,
      bold: true,
    });
    const gap = 6;
    const available = width - 8;
    const tileWidth = Math.max(
      34,
      Math.min(
        104,
        (available - gap * Math.max(0, object.values.length - 1)) /
          Math.max(1, object.values.length),
      ),
    );
    const tileHeight = Math.min(58, height - 42);
    const totalWidth =
      object.values.length * tileWidth +
      Math.max(0, object.values.length - 1) * gap;
    const startX = x + Math.max(0, (width - totalWidth) / 2);
    object.values.forEach((value, index) => {
      const tileX = startX + index * (tileWidth + gap);
      const active = object.activeIndices.includes(index);
      const focused = object.focusedIndices.includes(index);
      const tile = new Graphics();
      tile
        .roundRect(tileX, y + 20, tileWidth, tileHeight, 5)
        .fill(active ? COLORS.tileActive : focused ? COLORS.tileFocus : COLORS.tile)
        .stroke({
          width: active ? 2 : focused ? 1.5 : 1,
          color: active ? COLORS.tileActiveStroke : focused ? COLORS.tileFocusStroke : COLORS.tileStroke,
        });
      this.content.addChild(tile);
      this.addText(this.truncate(value, Math.max(3, Math.floor(tileWidth / 9))), tileX + tileWidth / 2, y + 20 + tileHeight / 2 - 8, {
        size: Math.min(17, Math.max(11, Math.floor(tileWidth / 4))),
        color: active ? COLORS.tileActiveText : COLORS.text,
        bold: true,
        anchorX: 0.5,
      });
      this.addText(`[${index}]`, tileX + tileWidth / 2, y + 20 + tileHeight + 5, {
        size: 9,
        color: active ? COLORS.title : COLORS.muted,
        anchorX: 0.5,
      });
    });
  }

  private drawFieldsPanel(
    label: string,
    type: string,
    fields: readonly { name: string; value: string }[],
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    const panel = new Graphics();
    panel
      .roundRect(x, y, width, height, 8)
      .fill(COLORS.panel)
      .stroke({ width: 1, color: COLORS.cardStroke });
    this.content.addChild(panel);
    this.addText(`${label.toUpperCase()} / ${type.toUpperCase()}`, x + 12, y + 11, {
      size: 10,
      color: COLORS.title,
      bold: true,
    });
    if (fields.length === 0) {
      this.addText("no fields", x + 12, y + 34, {
        size: 11,
        color: COLORS.muted,
      });
      return;
    }
    fields.slice(0, 8).forEach((field, index) => {
      this.addText(this.truncate(`${field.name}: ${field.value}`, Math.floor((width - 24) / 7)), x + 12, y + 34 + index * 16, {
        size: 11,
        color: COLORS.text,
      });
    });
  }

  private addText(
    value: string,
    x: number,
    y: number,
    options: PixiTextOptions = {},
  ): Text {
    const text = new Text({
      text: value,
      style: {
        fontFamily: FONT_FAMILY,
        fontSize: options.size ?? 11,
        fill: options.color ?? COLORS.text,
        fontWeight: options.bold ? "bold" : "normal",
      },
    });
    text.x = x;
    text.y = y;
    if (options.anchorX !== undefined) text.anchor.x = options.anchorX;
    this.content.addChild(text);
    return text;
  }

  private truncate(value: string, maxCharacters: number): string {
    return value.length > maxCharacters
      ? `${value.slice(0, Math.max(1, maxCharacters - 1))}...`
      : value;
  }

  private installPointerHandlers(canvas: HTMLCanvasElement): void {
    const down = (event: PointerEvent): void => {
      this.dragging = true;
      this.lastPointer = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    };
    const move = (event: PointerEvent): void => {
      if (!this.dragging || !this.lastPointer) return;
      this.panBy(
        event.clientX - this.lastPointer.x,
        event.clientY - this.lastPointer.y,
      );
      this.lastPointer = { x: event.clientX, y: event.clientY };
    };
    const up = (event: PointerEvent): void => {
      this.dragging = false;
      this.lastPointer = undefined;
      if (canvas.hasPointerCapture(event.pointerId))
        canvas.releasePointerCapture(event.pointerId);
    };
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      // Ctrl/Cmd + wheel (or a trackpad pinch, which reports ctrlKey) zooms
      // towards the pointer; plain wheel scrolls, Shift+wheel scrolls on X
      // the way a mouse wheel has no horizontal delta of its own.
      if (event.ctrlKey || event.metaKey) {
        this.zoomAt(Math.exp(-event.deltaY * 0.0016), event.clientX, event.clientY);
        return;
      }
      if (event.shiftKey && !event.deltaX) {
        this.panBy(-event.deltaY, 0);
        return;
      }
      this.panBy(-event.deltaX, -event.deltaY);
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", wheel, { passive: false });
    this.removedListeners = () => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("wheel", wheel);
    };
  }
}
