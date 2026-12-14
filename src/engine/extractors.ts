import type { AuditFinding, Citation, DecisionDimensionKey, FindingCategory } from './types';
import { VAGUE_TERM_RULES } from './lexicon';

interface PatternSpec {
  id: string;
  regex: RegExp;
  category: FindingCategory;
  decisionKey?: DecisionDimensionKey;
  formatTitle: (match: RegExpExecArray) => string;
  formatDetail: (match: RegExpExecArray) => string;
  quoteIndex?: number;
}

function makeCitation(text: string, start: number, quote: string): Citation {
  const exact = text.slice(start, start + quote.length);
  return {
    quote: exact,
    start,
    end: start + quote.length,
  };
}

function findClauseBounds(text: string, index: number): { quote: string; start: number; end: number } {
  const before = text.slice(0, index);
  const lastBreak = Math.max(
    before.lastIndexOf('.'),
    before.lastIndexOf('\n'),
    before.lastIndexOf(';'),
    before.lastIndexOf('!'),
    before.lastIndexOf('?')
  );
  const startRaw = lastBreak === -1 ? 0 : lastBreak + 1;
  const after = text.slice(index);
  const nextRel = after.search(/[.!\n;?]/);
  const end = nextRel === -1 ? text.length : index + nextRel + (after[nextRel] === '?' ? 1 : 0);
  const slice = text.slice(startRaw, end);
  const trimmedStartOffset = slice.length - slice.trimStart().length;
  const trimmed = slice.trim();
  return {
    quote: trimmed,
    start: startRaw + trimmedStartOffset,
    end,
  };
}

/**
 * Checks whether a matched span is explicitly negated in its local sub-clause
 * (e.g., "do NOT want WordPress", "no user login", "without a blog").
 */
function isNegatedMatch(text: string, matchStart: number, matchEnd: number): boolean {
  const clause = findClauseBounds(text, matchStart);
  const localPrefixStart = Math.max(clause.start, matchStart - 45);
  const prefix = text.slice(localPrefixStart, matchStart);
  // Stop prefix at commas/conjunctions like "but" or "," unless "no X or Y" / "not X or Y"
  const subPrefix = prefix.includes('but ') ? prefix.slice(prefix.lastIndexOf('but ')) : prefix;
  const hasNegPrefix =
    /\b(?:no|not|never|without|exclude|excluding|skip|avoid|don't\s+(?:want|need|use)|do\s+not\s+(?:want|need|use)|won't\s+need|cannot\s+use|can't\s+use)\b(?:\s+\w+){0,4}\s*$/i.test(
      subPrefix
    );

  const suffix = text.slice(matchEnd, Math.min(clause.end, matchEnd + 28));
  const hasNegSuffix = /^\s+(?:is\s+)?(?:not\s+needed|not\s+required|excluded|out\s+of\s+scope)\b/i.test(suffix);

  return hasNegPrefix || hasNegSuffix;
}

/**
 * Checks whether a matched phrase appears inside an open question or Phase-2 deferral
 * (e.g., "Should we launch by April 18?" or "Maybe add Stripe checkout in phase 2").
 */
function isHypotheticalOrQuestion(text: string, matchStart: number): boolean {
  const clause = findClauseBounds(text, matchStart);
  if (clause.quote.endsWith('?')) return true;
  const prefix = text.slice(Math.max(clause.start, matchStart - 48), matchStart);
  const suffix = text.slice(matchStart, Math.min(clause.end, matchStart + 70));
  if (/\b(?:maybe|perhaps|should\s+we|could\s+we|would\s+we|if\s+possible|later\s+in\s+phase\s*2|in\s+phase\s*2)\b/i.test(prefix)) {
    return true;
  }
  if (/\b(?:in\s+phase\s*2|later\s+on)\b/i.test(suffix)) {
    return true;
  }
  return false;
}

const CONFIRMED_PATTERNS: PatternSpec[] = [
  {
    id: 'page-count',
    regex: /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s*[-\s]?(pages?|screens?|views?|templates?|sections?|landing pages?)\b/gi,
    category: 'Deliverable',
    decisionKey: 'scope_pages',
    formatTitle: (m) => `Quantified scope: ${m[1]} ${m[2].toLowerCase()}`,
    formatDetail: (m) => `Explicitly specifies ${m[1]} ${m[2].toLowerCase()} in the requested deliverable.`,
  },
  {
    id: 'named-pages',
    regex: /\b(?:pages?(?:\s+needed|\s+include|\s+are)?\s*:|including|with)\s+((?:(?:Home|About(?:\s+Us)?|Services?|Pricing|Contact(?:\s+Us)?|FAQ|Blog|Portfolio|Case Studies|Team|Our\s+\w+|Careers|Menu|Shop|Checkout|Product(?:s)?|Dashboard|Settings|Login|Sign\s?up|Privacy|Terms)(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*)){2,}(?:Home|About(?:\s+Us)?|Services?|Pricing|Contact(?:\s+Us)?|FAQ|Blog|Portfolio|Case Studies|Team|Our\s+\w+|Careers|Menu|Shop|Checkout|Product(?:s)?|Dashboard|Settings|Login|Sign\s?up|Privacy|Terms))/gi,
    category: 'Deliverable',
    decisionKey: 'scope_pages',
    quoteIndex: 1,
    formatTitle: (m) => `Named page structure: ${m[1].trim()}`,
    formatDetail: (m) => `Explicitly lists required sections/pages (${m[1].trim()}).`,
  },
  {
    id: 'core-artifact',
    regex: /\b(marketing\s+website|e-?commerce\s+(?:store|site|website)|online\s+store|landing\s+page|web\s+app(?:lication)?|mobile\s+app|client\s+portal|internal\s+dashboard|admin\s+dashboard|dashboard|portfolio\s+site|company\s+website|website|web\s+site|webapp|portal|microsite|site)\b/gi,
    category: 'Deliverable',
    formatTitle: (m) => `Core deliverable artifact: ${m[1]}`,
    formatDetail: (m) => `Client explicitly requested a "${m[1]}" as the target artifact.`,
  },
  {
    id: 'explicit-features',
    regex: /\b(contact\s+form|lead\s+capture\s+form|inquiry\s+form|insurance\s+inquiry\s+form|appointment\s+booking|booking\s+system|book\s+appointments?(?:\s+via\s+\w+)?|calendly(?:\s+integration)?|whatsapp\s+order\s+button|whatsapp\s+ordering|user\s+login|google\s+sso|single\s+sign-?on|sso|authentication|role-?based\s+access|apple\s+pay|stripe\s+checkout|payment\s+(?:gateway|processing|integration)|shopping\s+cart|checkout\s+flow|search\s+and\s+filter(?:ing)?|cms\s+editing|blog(?:\s+cms)?|admin\s+panel|newsletter\s+signup|email\s+capture|multi-?language|multi-?currency|localization|csv\s+export|pdf\s+export|export\s+(?:csv|pdf)\s+reports?|analytics\s+tracking|track\s+weekly\s+\w+|dark\s+mode|live\s+chat|push\s+notifications|api\s+integration|crm\s+(?:sync|integration))\b/gi,
    category: 'Feature',
    decisionKey: 'functionality',
    formatTitle: (m) => `Confirmed feature: ${m[1]}`,
    formatDetail: (m) => `Explicit functional capability requested: "${m[1]}".`,
  },
  {
    id: 'explicit-date',
    regex: /\b((?:by|before|on|launch(?:ing)?\s+(?:on|by)?|deadline(?:\s*:|\s+is)?|due(?:\s+by|\s+on)?)\s+(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|Q[1-4](?:\s+\d{4})?|(?:next\s+)?(?:Monday|Tuesday|Wednesday|Thursday|Friday))|(?:within|in)\s+\d+\s+(?:business\s+)?(?:days?|weeks?|months?))\b/gi,
    category: 'Timeline',
    decisionKey: 'timeline_dates',
    formatTitle: (m) => `Target schedule: ${m[1].trim()}`,
    formatDetail: (m) => `Explicit calendar date or bounded duration stated ("${m[1].trim()}").`,
  },
  {
    id: 'explicit-budget',
    regex: /\b((?:under|up\s+to|max(?:imum)?|around|approx(?:imately)?|budget(?:\s+of|\s+is|\s*:)?|fixed\s+(?:price|fee|budget)\s+(?:of)?)\s*(?:[$£€₹]\s?[\d,]+(?:\.\d{2})?(?:k|K)?|(?:[\d,]+(?:k|K)?\s*(?:USD|EUR|GBP|INR))|(?:USD|EUR|GBP|INR)\s*[\d,]+(?:k|K)?)|[$£€₹]\s?[\d,]+(?:\.\d{2})?(?:\s*[-–]\s*[$£€₹]?\s?[\d,]+)?(?:k|K)?)\b/gi,
    category: 'Constraint',
    decisionKey: 'budget_commercial',
    formatTitle: (m) => `Budget constraint: ${m[1].trim()}`,
    formatDetail: (m) => `Explicit financial limit or range provided ("${m[1].trim()}").`,
  },
  {
    id: 'explicit-tech',
    regex: /\b(WordPress|Webflow|Shopify|Squarespace|Wix|Framer|React|Next\.?js|TypeScript|Tailwind(?:\s+CSS)?|Vue|Angular|Python|FastAPI|Django|Node\.?js|Supabase|Firebase|PostgreSQL|Stripe|Vercel|Netlify|AWS|Cloudflare)\b/g,
    category: 'Constraint',
    decisionKey: 'tech_hosting',
    formatTitle: (m) => `Technology preference: ${m[1]}`,
    formatDetail: (m) => `Explicitly names "${m[1]}" as a target platform, framework, or service.`,
  },
  {
    id: 'explicit-standards',
    regex: /\b(mobile[-\s]?responsive|responsive(?:\s+design)?|mobile[-\s]?first|WCAG\s*(?:2\.[012])?\s*(?:A|AA|AAA)?|accessibility\s+compliant|GDPR(?:\s+compliant)?|HIPAA(?:\s+compliant)?|SOC\s?2|multilingual|bilingual)\b/gi,
    category: 'Constraint',
    formatTitle: (m) => `Technical / quality standard: ${m[1]}`,
    formatDetail: (m) => `Explicit quality or compliance requirement stated: "${m[1]}".`,
  },
  {
    id: 'explicit-audience',
    regex: /\bfor\s+(?:(?:our|an?|the|my)\s+)?((?:[a-z0-9][a-z0-9\s&-]{0,32}\s+)?(?:clinic|patients|ops\s+team|operations\s+team|founders|startups|students|customers|members|clients|b2b\s+buyers|enterprise\s+teams|dentists|restaurants|bakery|cafe|salon|law\s+firm|saas|agency|nonprofit|store))\b/gi,
    category: 'AudienceGoal',
    decisionKey: 'audience_goal',
    formatTitle: (m) => `Target audience / context: ${m[1].trim()}`,
    formatDetail: (m) => `Identifies the business context or user group ("${m[0].trim()}").`,
  },
  {
    id: 'explicit-ownership-assets',
    regex: /\b((?:we|client|our\s+team|i)\s+(?:already\s+)?(?:have|own|will\s+provide|will\s+supply|can\s+send)\s+(?:all\s+)?(?:our\s+|the\s+|my\s+)?(?:logo|brand\s+(?:colors|guidelines|kit|book)|copy|content|photos|images|photography|domain|hosting)(?:(?:\s+and\s+|\s*,\s*)(?:logo|brand\s+(?:colors|guidelines|kit|book)|copy|content|photos|images|photography|domain|hosting))*|(?!(?:we|client|our\s+team|i)\s+(?:already\s+)?(?:have|own))(?:our\s+[\w\s]{2,25}|we|client)\s+will\s+(?:write|provide|manage|handle)\s+(?:all\s+)?(?:the\s+)?(?:copy|content|text|images|photos|hosting|domain|approvals?)|(?:photos|images|copy|assets|logo)\s+(?:are|is)\s+(?:on|in)\s+(?:my\s+|our\s+)?(?:google\s+drive|dropbox|figma|notion)|need\s+you\s+to\s+(?:write|provide|create|handle)\s+(?:all\s+)?(?:the\s+)?(?:copy|content|logo|branding|hosting))\b/gi,
    category: 'Responsibility',
    decisionKey: 'content_ownership',
    formatTitle: (m) => `Confirmed ownership: ${m[1].trim()}`,
    formatDetail: (m) => `Explicitly assigns asset, copy, or infrastructure responsibility ("${m[1].trim()}").`,
  },
];

export function extractConfirmedAndUnclear(rawText: string): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const seenSpans = new Set<string>();
  let idCounter = 1;

  // Detect dual-platform choices ("Webflow or React") upfront so neither option is flagged as Confirmed
  const orTechRegex =
    /\b(WordPress|Webflow|Shopify|React|Next\.?js|Vue|Angular|Framer|Wix)\s+or\s+(WordPress|Webflow|Shopify|React|Next\.?js|Vue|Angular|Framer|Wix)\b/gi;
  const unsettledTechSpans: Array<{ start: number; end: number; quote: string }> = [];
  let preOrMatch: RegExpExecArray | null;
  while ((preOrMatch = orTechRegex.exec(rawText)) !== null) {
    unsettledTechSpans.push({
      start: preOrMatch.index,
      end: preOrMatch.index + preOrMatch[0].length,
      quote: preOrMatch[0],
    });
  }

  for (const spec of CONFIRMED_PATTERNS) {
    spec.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = spec.regex.exec(rawText)) !== null) {
      const quoteStr = spec.quoteIndex !== undefined && match[spec.quoteIndex] ? match[spec.quoteIndex] : match[0];
      const offsetInFull =
        spec.quoteIndex !== undefined && match[spec.quoteIndex]
          ? match[0].indexOf(match[spec.quoteIndex])
          : 0;
      const start = match.index + Math.max(0, offsetInFull);
      const end = start + quoteStr.length;
      const spanKey = `${spec.id}:${start}-${end}`;
      if (seenSpans.has(spanKey)) continue;

      const overlapsSpecific = findings.some(
        (f) =>
          (f.status === 'Confirmed' || f.status === 'OutOfScope') &&
          f.category === 'Deliverable' &&
          f.citation &&
          start >= f.citation.start &&
          end <= f.citation.end
      );
      if (spec.id === 'core-artifact' && overlapsSpecific) {
        continue;
      }

      if (
        spec.id === 'explicit-tech' &&
        unsettledTechSpans.some((u) => start >= u.start && end <= u.end)
      ) {
        continue;
      }

      seenSpans.add(spanKey);
      const citation = makeCitation(rawText, start, quoteStr);

      // Guard 1: Negations become explicit OutOfScope exclusions, never Confirmed!
      if (isNegatedMatch(rawText, start, end)) {
        findings.push({
          id: `f-${idCounter++}`,
          status: 'OutOfScope',
          category: 'Exclusion',
          title: `Explicitly excluded: ${citation.quote}`,
          detail: `Client explicitly excluded "${citation.quote}" — keep out of deliverables and project estimates.`,
          citation,
          sourceEngine: 'deterministic',
        });
        continue;
      }

      // Guard 2: Questions or Phase 2 hypotheticals route to Unclear, never Confirmed!
      if (isHypotheticalOrQuestion(rawText, start)) {
        findings.push({
          id: `f-${idCounter++}`,
          status: 'Unclear',
          category: spec.category,
          title: `Tentative / unconfirmed ask: "${citation.quote}"`,
          detail: `Mentioned as a question, "maybe", or Phase 2 idea rather than a committed launch requirement.`,
          citation,
          decisionKey: spec.decisionKey,
          suggestedQuestion: `You mentioned "${citation.quote}" tentatively — should this be included in this phase or saved for later?`,
          priority: 'P1',
          sourceEngine: 'deterministic',
        });
        continue;
      }

      const decisionKey = spec.decisionKey;
      const isPureBrandAssets =
        spec.id === 'explicit-ownership-assets' &&
        /\b(logo|brand\s+(?:colors|guidelines|kit|book))\b/i.test(quoteStr) &&
        !/\b(copy|content|text|photos|images|photography|domain|hosting|approvals?)\b/i.test(quoteStr);

      if (spec.id === 'explicit-ownership-assets' && /\b(logo|brand\s+(?:colors|guidelines|kit|book))\b/i.test(quoteStr)) {
        findings.push({
          id: `f-${idCounter++}`,
          status: 'Confirmed',
          category: 'Constraint',
          title: `Brand assets available: ${quoteStr.trim()}`,
          detail: `Existing visual identity assets noted ("${quoteStr.trim()}").`,
          citation,
          decisionKey: 'design_direction',
          sourceEngine: 'deterministic',
        });
        if (isPureBrandAssets) {
          continue;
        }
      }

      const isContentHandoffDate =
        spec.id === 'explicit-date' &&
        /\b(?:write|copy|content|assets|photos|images|logo)\b/i.test(
          rawText.slice(Math.max(0, start - 36), start)
        );

      findings.push({
        id: `f-${idCounter++}`,
        status: 'Confirmed',
        category: isContentHandoffDate ? 'Responsibility' : spec.category,
        title: isContentHandoffDate
          ? `Content / asset handoff date: ${quoteStr.trim()}`
          : spec.formatTitle(match),
        detail: isContentHandoffDate
          ? `Dates when copy or brand assets arrive ("${quoteStr.trim()}"), separate from final go-live launch.`
          : spec.formatDetail(match),
        citation,
        decisionKey: isContentHandoffDate ? 'content_ownership' : decisionKey,
        sourceEngine: 'deterministic',
      });
    }
  }

  // Goal infinitives
  const goalRegex = /\bto\s+((?:track|sell|capture|generate|increase|manage)\s+[\w\s]{3,35}?(?=\s+(?:and|or|with|by|from|on)\b|[.,;!\n?]|$))/gi;
  let goalMatch: RegExpExecArray | null;
  while ((goalMatch = goalRegex.exec(rawText)) !== null) {
    const quote = goalMatch[0].trim();
    const start = goalMatch.index;
    const end = start + quote.length;
    const spanKey = `goal:${start}-${end}`;
    const overlapsFeature = findings.some(
      (f) => (f.category === 'Feature' || f.category === 'Exclusion') && f.citation && start <= f.citation.end && end >= f.citation.start
    );
    if (!seenSpans.has(spanKey) && !overlapsFeature && !isNegatedMatch(rawText, start, end)) {
      seenSpans.add(spanKey);
      findings.push({
        id: `f-${idCounter++}`,
        status: 'Confirmed',
        category: 'AudienceGoal',
        title: `Confirmed objective: ${quote}`,
        detail: `Explicit operational or user goal stated ("${quote}").`,
        citation: makeCitation(rawText, start, quote),
        decisionKey: 'audience_goal',
        sourceEngine: 'deterministic',
      });
    }
  }

  // Vague wording detection
  for (const rule of VAGUE_TERM_RULES) {
    rule.pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.pattern.exec(rawText)) !== null) {
      const quote = match[0];
      const start = match.index;
      const end = start + quote.length;
      const spanKey = `vague:${start}-${end}`;
      if (seenSpans.has(spanKey)) continue;

      if (quote.toLowerCase() === 'fast' && /\bunder\s+\d+(?:\.\d+)?s\b/i.test(rawText.slice(end, end + 20))) {
        continue;
      }
      if (
        rule.id === 'vague-flexible-time' &&
        quote.toLowerCase() === 'tbd' &&
        /\b(?:copy|copywriting|content|hosting|maintenance|design|assets|details|price|budget)\s+$/i.test(
          rawText.slice(Math.max(0, start - 20), start)
        )
      ) {
        continue;
      }

      seenSpans.add(spanKey);
      const citation = makeCitation(rawText, start, quote);
      findings.push({
        id: `f-${idCounter++}`,
        status: 'Unclear',
        category: rule.category,
        title: `${rule.label}: "${citation.quote}"`,
        detail: rule.reason,
        citation,
        decisionKey: rule.decisionKey,
        suggestedQuestion: rule.questionTemplate(citation.quote),
        priority: rule.priority,
        sourceEngine: 'deterministic',
      });
    }
  }

  // Multi-option tech ambiguity like "Webflow or React"
  for (const u of unsettledTechSpans) {
    const citation = makeCitation(rawText, u.start, u.quote);
    findings.push({
      id: `f-${idCounter++}`,
      status: 'Unclear',
      category: 'Constraint',
      title: `Unsettled platform choice: "${citation.quote}"`,
      detail: `Two distinct implementation paths are listed ("${citation.quote}"); architecture, CMS workflow, and cost differ significantly between them.`,
      citation,
      decisionKey: 'tech_hosting',
      suggestedQuestion: `You mentioned "${citation.quote}" — do you need no-code self-editing (like Webflow/CMS) or custom React engineering, and what guides that choice?`,
      priority: 'P2',
      sourceEngine: 'deterministic',
    });
  }

  // Generic TBD phrases
  const tbdRegex = /\b([^.!;\n]{0,40}\b(?:tbd|to be decided|not sure yet|still deciding|open to suggestions)\b[^.!;\n]{0,30})/gi;
  let tbdMatch: RegExpExecArray | null;
  while ((tbdMatch = tbdRegex.exec(rawText)) !== null) {
    const start = tbdMatch.index + (tbdMatch[1].length - tbdMatch[1].trimStart().length);
    const trimmed = tbdMatch[1].trim();
    const key = `tbd:${start}`;
    const alreadyCovered = findings.some(
      (f) => f.status === 'Unclear' && f.citation && start >= f.citation.start - 5 && start <= f.citation.end + 5
    );
    if (!alreadyCovered && !seenSpans.has(key)) {
      seenSpans.add(key);
      const citation = makeCitation(rawText, start, trimmed);
      let decisionKey: DecisionDimensionKey | undefined;
      if (/host|domain|maint|support/i.test(trimmed)) decisionKey = 'tech_hosting';
      else if (/budget|cost|price/i.test(trimmed)) decisionKey = 'budget_commercial';
      else if (/date|time|launch|when/i.test(trimmed)) decisionKey = 'timeline_dates';

      findings.push({
        id: `f-${idCounter++}`,
        status: 'Unclear',
        category: 'Decision',
        title: `Explicitly unsettled item: "${citation.quote}"`,
        detail: `The client flagged this area as undecided ("${citation.quote}"), so it must remain marked To be confirmed.`,
        citation,
        decisionKey,
        suggestedQuestion: `You noted "${citation.quote}" — what information or options would help your team settle this before kickoff?`,
        priority: 'P2',
        sourceEngine: 'deterministic',
      });
    }
  }

  // Catch explicit exclusion clauses even when the excluded noun is not in the feature catalog
  const explicitExclusionRegex =
    /\b(?:do\s+not\s+(?:include|add|build|use|want|need)|don't\s+(?:include|add|build|use|want|need)|without|exclude|excluding|skip|avoid)\s+(?:any\s+|an?\s+|the\s+)?([a-z][a-z0-9.+-]*(?:\s+[a-z0-9.+-]+){0,2}?)(?=\s*(?:,|and\s+(?:do\s+not|don't|no|without)|but|\.|;|$|\n))/gi;
  const IGNORED_EXCLUSION_PHRASES = new Set(['it', 'that', 'this', 'anything', 'more', 'any', 'problems', 'worries']);
  let exclMatch: RegExpExecArray | null;
  while ((exclMatch = explicitExclusionRegex.exec(rawText)) !== null) {
    const targetPhrase = exclMatch[1].trim();
    if (!targetPhrase || IGNORED_EXCLUSION_PHRASES.has(targetPhrase.toLowerCase())) continue;
    const relOffset = exclMatch[0].lastIndexOf(targetPhrase);
    const start = exclMatch.index + Math.max(0, relOffset);
    const end = start + targetPhrase.length;
    const alreadyExcluded = findings.some(
      (f) => f.status === 'OutOfScope' && f.citation && start <= f.citation.end && end >= f.citation.start
    );
    if (alreadyExcluded) continue;
    const citation = makeCitation(rawText, start, targetPhrase);
    findings.push({
      id: `f-${idCounter++}`,
      status: 'OutOfScope',
      category: 'Exclusion',
      title: `Explicitly excluded: ${citation.quote}`,
      detail: `Client explicitly excluded "${citation.quote}" — keep out of deliverables and v1 estimates.`,
      citation,
      sourceEngine: 'deterministic',
    });
  }

  // Fallback if meaningful text yields zero confirmed/excluded/unclear signals
  if (rawText.trim().length > 0 && !findings.some((f) => f.status === 'Confirmed' || f.status === 'OutOfScope')) {
    const clause = findClauseBounds(rawText, 0);
    if (clause.quote.length > 0) {
      findings.push({
        id: `f-${idCounter++}`,
        status: 'Unclear',
        category: 'Deliverable',
        title: `Unstructured project request: "${clause.quote.slice(0, 60)}${clause.quote.length > 60 ? '...' : ''}"`,
        detail: 'No concrete deliverable noun, page count, feature, or date could be confirmed from the pasted text.',
        citation: makeCitation(rawText, clause.start, clause.quote),
        decisionKey: 'scope_pages',
        suggestedQuestion: 'Could you outline the primary deliverable format, core features, and target deadline you have in mind?',
        priority: 'P1',
        sourceEngine: 'deterministic',
      });
    }
  }

  return findings;
}
