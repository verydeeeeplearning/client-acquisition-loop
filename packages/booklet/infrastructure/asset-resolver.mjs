import fs from 'node:fs/promises';
import path from 'node:path';
import { BookletError } from '../domain/errors.mjs';

// The Pretendard font ships in this repository (assets/fonts, with its license). The mascot belongs to the StoreManager
// checkout and is not copied into this repository.
export const DEFAULT_FONT = 'assets/fonts/PretendardVariable.woff2';
export const DEFAULT_STOREMANAGER_ROOT = 'runtime/content-ideation-storemanager';
const STOREMANAGER_FILES = {
  R6: 'archive/design/캐릭터/Graphics/Revision-Glasses-No-Headset/mypieso-glasses-rev6-app-icon.png',
};
const IMAGE_FILE = /\.(png|jpe?g|webp)$/i;

// Resolves the shared asset paths and keeps every image the renderer reads inside the asset roots
// (the repository, the StoreManager checkout and explicitly configured directories).
export class AssetResolver {
  constructor({ root, storeManagerRoot = DEFAULT_STOREMANAGER_ROOT, fontPath = DEFAULT_FONT, extraRoots = [] } = {}) {
    if (!root) throw new BookletError('ASSET_CONFIG', 'AssetResolver needs the repository root');
    this.root = path.resolve(root);
    this.storeManagerRoot = path.resolve(this.root, storeManagerRoot);
    this.font = path.resolve(this.root, fontPath);
    this.roots = [...new Set([this.root, this.storeManagerRoot, ...extraRoots.map(dir => path.resolve(this.root, dir))])];
  }

  // Shared assets for composeBooklet (assets.shared). Paths inside the repository stay relative with '/' separators,
  // so that IRs do not depend on the location of the checkout.
  get shared() {
    return { R6: this.display(path.join(this.storeManagerRoot, STOREMANAGER_FILES.R6)) };
  }

  display(file) {
    const relative = path.relative(this.root, file);
    return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative.split(path.sep).join('/') : file;
  }

  resolve(file, field) {
    if (typeof file !== 'string' || !IMAGE_FILE.test(file)) throw new BookletError('RENDER_ASSET_MISSING', `${field} must be an image file path`, { field, file });
    const resolved = path.resolve(this.root, file);
    if (!this.roots.some(dir => resolved.startsWith(dir + path.sep))) throw new BookletError('RENDER_ASSET_OUTSIDE', `${field} is outside the asset roots`, { field, file });
    return resolved;
  }

  // Shared files that do not exist, for setup checks and for skipping browser tests on machines without the checkout.
  async missing() {
    const files = { font: this.font, R6: path.join(this.storeManagerRoot, STOREMANAGER_FILES.R6) };
    const result = [];
    for (const [name, file] of Object.entries(files)) if (!(await fs.access(file).then(() => true, () => false))) result.push({ name, file });
    return result;
  }
}
