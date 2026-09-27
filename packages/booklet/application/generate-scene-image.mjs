import { BookletError } from '../domain/errors.mjs';

export async function generateSceneImage({ draft_id, expected_version, key, prompt, input_images = [] }, { drafts, imageGenerator }) {
  const draft = await drafts.get(draft_id);
  if (!draft || draft.version !== expected_version) throw new BookletError('DRAFT_VERSION_CONFLICT', 'Reload the current draft before generating an image');
  const outputFile = await drafts.allocateScene(draft_id, key, 'generated', 'png');
  const result = await imageGenerator.generate({ draft_id, prompt, inputImages: input_images, outputFile });
  const scene = { ...result, origin: 'generated', human_review: 'pending' };
  const { draft_id: ignoredId, version: ignoredVersion, created_at: ignoredCreated, updated_at: ignoredUpdated, ...content } = draft;
  try {
    const stored = await drafts.save({ ...content, draft_id, expected_version, scenes: { ...draft.scenes, [key]: scene } });
    return { draft_id, version: stored.version, key, scene };
  } catch (error) {
    await drafts.discardScene(result.path);
    throw error;
  }
}
