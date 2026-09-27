import fs from 'node:fs/promises';
import path from 'node:path';
import { BookletError } from '../domain/errors.mjs';

// Reads the feature IDs that customer materials may use from the appendix of the feature ledger document
// (docs/master/feature-ledger-*.md, generated from master/feature-ledger.yaml). Only provided and planned features count;
// deferred candidates (section 3.1) and out-of-concept features are not features customers may see (charter 9-1).
const USABLE_STATUSES = new Set(['제공 중', '개발 예정']);
const APPENDIX = /^## 부록\. 앱이 쓰는 값\r?$/m;
const FEATURE_ROW = /^\| ([A-Z][A-Z0-9]{1,3}) \| ([^|]+?) \|/gm;

export class MarkdownFeatureLedger {
  constructor({ root }) {
    this.root = path.resolve(root);
  }

  async ids(file) {
    const resolved = path.resolve(this.root, file);
    if (!resolved.startsWith(this.root + path.sep)) throw new BookletError('LEDGER_PATH_OUTSIDE', `Feature ledger path is outside the repository: ${file}`, { file });
    const appendix = (await fs.readFile(resolved, 'utf8')).split(APPENDIX)[1];
    if (appendix === undefined) throw new BookletError('LEDGER_FORMAT', `Feature ledger has no appendix with feature statuses: ${file}`, { file });
    return [...new Set([...appendix.matchAll(FEATURE_ROW)].filter(([, , status]) => USABLE_STATUSES.has(status)).map(([, id]) => id))];
  }
}
