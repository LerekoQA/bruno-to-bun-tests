export type CompensationAction = {
  type: string;
  undo: () => Promise<void>;
};

export async function rollback(
  stack: CompensationAction[],
  logger: { error: (...args: unknown[]) => void; info: (...args: unknown[]) => void },
) {
  if (stack.length === 0) {
    logger.info("Rollback: no actions to undo");
    return;
  }

  logger.info(`Rolling back ${stack.length} step(s)...`);

  // Unwind in reverse order
  for (let i = stack.length - 1; i >= 0; i--) {
    const action = stack[i];
    try {
      logger.info(`Rollback: undoing "${action?.type}"...`);
      await action?.undo();
      logger.info(`Rollback: "${action?.type}" undone successfully`);
    } catch (undoErr) {
      // Log but continue — best-effort rollback for remaining steps
      logger.error(`Rollback: failed to undo "${action?.type}":`, undoErr);
    }
  }
}
