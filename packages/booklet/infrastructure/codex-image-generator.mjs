import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BookletError } from '../domain/errors.mjs';

const inside = (root, file) => {
  const relative = path.relative(root, file);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
};
const retryable = message => Object.assign(new Error(message), { code: 'IMAGE_GENERATION_RETRYABLE', retryable: true });
const imageMime = bytes => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : null;

export class CodexImageGenerator {
  constructor({ root, executable = 'codex', baseArgs = [], allowedInputRoots = [], allowedOutputRoot, timeoutMs = 180000, env = {} }) {
    if (!root || !allowedOutputRoot) throw new BookletError('IMAGE_CONFIG', 'Image generation needs a repository and output root');
    this.root = path.resolve(root);
    this.executable = executable;
    this.baseArgs = baseArgs;
    this.allowedInputRoots = allowedInputRoots.map(dir => path.resolve(dir));
    this.allowedOutputRoot = path.resolve(allowedOutputRoot);
    this.timeoutMs = timeoutMs;
    this.env = env;
  }

  async inputFiles(paths) {
    const roots = await Promise.all(this.allowedInputRoots.map(root => fs.realpath(root)));
    const result = [];
    for (const input of paths) {
      let resolved;
      try { resolved = await fs.realpath(input); }
      catch { throw new BookletError('IMAGE_INPUT_FORBIDDEN', `Image input is unavailable: ${input}`); }
      if (!roots.some(root => inside(root, resolved))) throw new BookletError('IMAGE_INPUT_FORBIDDEN', `Image input is outside generated assets: ${input}`);
      const bytes = await fs.readFile(resolved);
      if (!imageMime(bytes)) throw new BookletError('IMAGE_INPUT_FORBIDDEN', `Image input is not a PNG or JPEG: ${input}`);
      result.push(resolved);
    }
    return result;
  }

  async generate({ prompt, inputImages = [], outputFile }) {
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000 || !Array.isArray(inputImages) || inputImages.length > 3) throw new BookletError('IMAGE_ARGUMENTS', 'Use one scene prompt and at most three generated reference images');
    const output = path.resolve(outputFile);
    if (!inside(this.allowedOutputRoot, output) || path.extname(output).toLowerCase() !== '.png') throw new BookletError('IMAGE_OUTPUT_OUTSIDE', 'Output must be a PNG inside the image data folder');
    const inputs = await this.inputFiles(inputImages);
    await fs.mkdir(this.allowedOutputRoot, { recursive: true });
    const staging = await fs.mkdtemp(path.join(this.allowedOutputRoot, '.codex-image-'));
    const generated = path.join(staging, 'scene.png');
    const message = path.join(staging, 'result.txt');
    const instruction = `Generate exactly one original industry booklet scene image. Save the resulting PNG at ${generated}. Do not create other images or change repository files. The scene must contain no customer logo, customer official photo, or mascot. Description: ${prompt}`;
    const args = [...this.baseArgs, 'exec', '--ephemeral', '--skip-git-repo-check', '-C', this.root, '--sandbox', 'workspace-write', '--add-dir', staging, ...inputs.flatMap(file => ['--image', file]), '-o', message, instruction];
    let timedOut = false;
    try {
      const child = spawn(this.executable, args, { cwd: this.root, env: { ...process.env, ...this.env, CAL_IMAGE_OUTPUT_FILE: generated }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.resume();
      child.stderr.resume();
      const timer = setTimeout(() => { timedOut = true; child.kill(); }, this.timeoutMs);
      const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }).finally(() => clearTimeout(timer));
      if (timedOut || code !== 0) throw retryable(timedOut ? 'Codex image generation timed out' : `Codex image generation exited with code ${code}`);
      const bytes = await fs.readFile(generated).catch(() => null);
      const mime = bytes && imageMime(bytes);
      if (!mime) throw retryable('Codex did not produce a valid image');
      await fs.mkdir(path.dirname(output), { recursive: true });
      await fs.copyFile(generated, output, fs.constants.COPYFILE_EXCL);
      return { path: output, mime, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
    } catch (error) {
      if (error.code === 'IMAGE_GENERATION_RETRYABLE' || error instanceof BookletError) throw error;
      throw retryable(`Codex image generation failed: ${error.code ?? 'process error'}`);
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  }
}
