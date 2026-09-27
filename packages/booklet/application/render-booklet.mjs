// Port: renderer.render(ir, outDir) -> { title, metrics, theme, files }
export async function renderBooklet({ ir, outDir }, { renderer }) {
  return renderer.render(ir, outDir);
}
