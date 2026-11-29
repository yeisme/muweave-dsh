export const CANVAS_CSS = `

/* Spatial Storyboard Canvas */

.mw-canvas-shell {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-3);
  min-width: 0;
}






.mw-canvas-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-2);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
}






.mw-canvas-viewport {
  position: relative;
  width: 100%;
  min-height: 28rem;
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background-color: var(--mw-fill-1);
  background-image: radial-gradient(var(--mw-line-strong) 1px, transparent 1px);
  background-size: 1.25rem 1.25rem;
  overflow: hidden;
}






.mw-canvas-stage {
  position: absolute;
  inset: 0;
  transform: translate(var(--mw-pan-x), var(--mw-pan-y)) scale(var(--mw-zoom));
  transform-origin: 0 0;
}






.mw-canvas-edges {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: visible;
}






.mw-canvas-edge {
  stroke: var(--mw-line-strong);
  stroke-width: 2px;
  fill: none;
}






.mw-canvas-node {
  position: absolute;
  left: var(--mw-x);
  top: var(--mw-y);
  width: var(--mw-w);
  min-height: var(--mw-h);
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-1);
  padding: var(--mw-s-2) var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line-strong);
  background: var(--mw-card);
  color: var(--mw-label);
  box-shadow: var(--mw-elev-1);
  cursor: grab;
  text-align: start;
  transition: box-shadow var(--mw-dur-fast) var(--mw-ease), border-color var(--mw-dur-fast) var(--mw-ease);
}






.mw-canvas-node[data-selected="true"] {
  background: var(--mw-selected);
  box-shadow: var(--mw-elev-2), inset 0 0 0 1px var(--mw-line-strong);
}






.mw-canvas-node-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mw-s-1);
  min-width: 0;
}






.mw-canvas-node-body {
  font-size: 0.75rem;
  color: var(--mw-label-2);
  overflow-wrap: anywhere;
}






.mw-canvas-inspector {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-xl);
  border: 1px solid var(--mw-line);
  background: var(--mw-card);
}






.mw-canvas-mermaid {
  margin: 0;
  padding: var(--mw-s-3);
  border-radius: var(--mw-r-2);
  border: 1px solid var(--mw-line);
  background: var(--mw-fill-1);
  font-family: var(--mw-mono);
  font-size: 0.75rem;
  overflow-x: auto;
  white-space: pre;
}






/* Canvas flow scene reading and shot grid */

.mw-script-scene {
  display: flex;
  flex-direction: column;
  gap: var(--mw-s-2);
}






.mw-draft-layout {
  display: grid;
  gap: var(--mw-s-4);
  grid-template-columns: minmax(0, 1fr);
}






@container mw-root (min-width: 56rem) {
  .mw-draft-layout {
    grid-template-columns: minmax(16rem, 22rem) minmax(0, 1fr);
    align-items: start;
  }
}






@media (prefers-reduced-motion: reduce) {
  .mw-canvas-node {
    transition: none;
  }
}`
export const CANVAS_CSS_CHUNK = { id: "canvas", css: CANVAS_CSS } as const
