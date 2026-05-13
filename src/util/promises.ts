/**
 * Resolves with `true` as soon as any of the given promises resolves with `true`.
 * Resolves with `false` only after all promises have resolved with `false`.
 * Rejections in individual promises are treated as `false`.
 */
export async function anyTrue(promises: Promise<boolean>[]): Promise<boolean> {
  if (!promises.length) {
    return false;
  }
  try {
    await Promise.any(
      promises.map(async p => {
        if (await p) {
          return true;
        }
        throw new Error("not true");
      }),
    );
    return true;
  } catch {
    return false;
  }
}
