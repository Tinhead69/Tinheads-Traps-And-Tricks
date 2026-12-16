// Leave height automatic so changing the trap or check can reveal fields.
export function trapDialog(width) {
  return {classes:["ta-compact"],position:{width}};
}

// Foundry cleans canvas tags out of dialog strings. Mount after rendering.
export function mountPreview(root,selector,width,height) {
  const host=root.querySelector(selector);
  if (!host) throw new Error("The preview container is missing.");
  const view=host.ownerDocument.createElement("canvas");
  view.width=width;
  view.height=height;
  view.style.cssText="display:block;width:auto;height:auto;max-width:100%;max-height:42vh;touch-action:none";
  host.replaceChildren(view);
  return view;
}
