import { BookletError } from '../domain/errors.mjs';

export async function registerSceneImage({ draft_id, expected_version, key, source_file }, { drafts, sceneConverter }) {
  const draft = await drafts.get(draft_id);
  if (!draft || draft.version !== expected_version) throw new BookletError('DRAFT_VERSION_CONFLICT', 'Reload the current draft before registering an image');
  const outputFile = await drafts.allocateScene(draft_id, key, 'registered', 'jpg');
  const result = await sceneConverter.convert({ sourceFile: source_file, outputFile });
  const scene = { ...result, origin: 'registered', human_review: 'pending' };
  const { draft_id: ignoredId, version: ignoredVersion, created_at: ignoredCreated, updated_at: ignoredUpdated, ...content } = draft;
  try {
    const stored = await drafts.save({ ...content, draft_id, expected_version, scenes: { ...draft.scenes, [key]: scene } });
    return { draft_id, version: stored.version, key, scene };
  } catch (error) {
    await drafts.discardScene(result.path);
    throw error;
  }
}
