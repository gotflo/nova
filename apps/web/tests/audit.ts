import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/** Les manquements WCAG 2.2 AA de l'écran, une fois les polices chargées et les fondus terminés. */
export async function audit(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const running = document
      .getAnimations()
      .filter((item) => item.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.allSettled(running.map((item) => item.finished));
  });
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return violations.map((issue) => ({
    rule: issue.id,
    details: issue.nodes.map((node) => [node.target, node.failureSummary]),
  }));
}
