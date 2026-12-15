/**
 * Business rules that turn retrieval scores into a match type and a confidence
 * label (Assignment 2, Section 4.2). These rules are deterministic and stay
 * outside the AI component.
 *
 *  keyword + meaning, s >= review -> matchType 'both',  confidence 'high'
 *  keyword + meaning, s <  review -> matchType 'both',  confidence 'medium'
 *  keyword only                 -> matchType 'keyword', confidence 'rule'
 *  (meaning candidates below the floor are removed before fusion – fix for defect D-01)
 *  meaning only, s >= high      -> 'meaning', 'high'
 *  meaning only, s >= review    -> 'meaning', 'medium'   (threshold value itself counts as medium)
 *  meaning only, s >= floor     -> 'meaning', 'low'      -> human review list, not the main list
 *  meaning only, s <  floor     -> dropped (R8)
 */
const classify = (hit, { scoreFloor, reviewThreshold, highThreshold }) => {
  const hasKeyword = hit.keywordScore !== null && hit.keywordScore !== undefined;
  const hasMeaning = hit.meaningScore !== null && hit.meaningScore !== undefined;

  if (hasKeyword && hasMeaning) {
    return { matchType: 'both', confidence: hit.meaningScore >= reviewThreshold ? 'high' : 'medium', route: 'main' };
  }
  if (hasKeyword) return { matchType: 'keyword', confidence: 'rule', route: 'main' };
  if (!hasMeaning) return { matchType: 'none', confidence: 'none', route: 'drop' };

  const s = hit.meaningScore;
  if (s >= highThreshold) return { matchType: 'meaning', confidence: 'high', route: 'main' };
  if (s >= reviewThreshold) return { matchType: 'meaning', confidence: 'medium', route: 'main' };
  if (s >= scoreFloor) return { matchType: 'meaning', confidence: 'low', route: 'review' };
  return { matchType: 'meaning', confidence: 'low', route: 'drop' };
};

module.exports = { classify };
