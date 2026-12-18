// Generic words in procurement questions cannot identify a product on their own.
const questionWords = new Set(
  'a an and any are at be buy buys buying by can could did do does else find for from have how in is it items item me of on or other our product products purchase purchases sell selling sells show supplier suppliers supply supplies that the them these this those to vendor vendors we what where which who with would'.split(
    ' '
  )
);

function words(value: string) {
  return [...value.matchAll(/[\p{L}\p{N}]+/gu)];
}

function wordKey(word: string) {
  return word.toLowerCase();
}

export function originalProductPhrase(
  proposed: string,
  question: string,
  previous?: string
): { query: string; suggested: string[] } | { status: string } {
  const proposal = words(proposed);
  const spoken = words(question);
  // Start with the longest phrase. Keep the user's spelling, punctuation and capitalization for the literal drill.
  for (let length = proposal.length; length > 0; length--) {
    const matches = new Map<string, { query: string; suggested: string[] }>();
    for (let start = 0; start + length <= proposal.length; start++) {
      const part = proposal
        .slice(start, start + length)
        .map(([word]) => wordKey(word));
      if (!part.some((word) => !questionWords.has(word))) {
        continue;
      }
      const found = spoken.findIndex((_, index) =>
        part.every(
          (word, offset) => word === wordKey(spoken[index + offset]?.[0] ?? '')
        )
      );
      if (found < 0) {
        continue;
      }
      const end = spoken[found + length - 1];
      const query = question
        .slice(spoken[found].index, end.index + end[0].length)
        .replaceAll(/\s+/gu, ' ');
      if (query.length > 100) {
        continue;
      }
      const first = proposal[start];
      const last = proposal[start + length - 1];
      const suggested = [
        proposed.slice(0, first.index),
        proposed.slice(last.index + last[0].length),
      ]
        .map((piece) =>
          words(piece)
            .map(([word]) => word)
            .join(' ')
        )
        .filter(Boolean);
      matches.set(wordKey(query), { query, suggested });
    }
    // Equally long competing product names need the assistant to choose the user's intended phrase.
    if (matches.size > 1) {
      break;
    }
    if (matches.size === 1) {
      return [...matches.values()][0];
    }
  }
  // A pronoun can refer to the selected supplier. Only reuse the old product for an explicit product reference.
  const refersToProduct =
    /\b(?:sell|sells|buy|buys|supply|supplies|stock|stocks|carry|carries|purchase|purchases|order|orders|for)\s+(?:it|them|these|those|this|that)(?:\s+(?:product|item|one|ones))?(?=\s*(?:[?.!,]|$|\b(?:too|also|as well|from)\b))|\b(?:same|that|this|these|those)\s+(?:item|product)s?\b/iu.test(
      question
    );
  if (
    previous &&
    refersToProduct &&
    (wordKey(proposed) === wordKey(previous) ||
      proposal.every(([word]) => questionWords.has(wordKey(word))))
  ) {
    return { query: previous, suggested: [] };
  }
  return {
    status:
      'Retry inspect_product_evidence with the exact product phrase from the latest user message. Put inferred names in alternatives. If the buyer asks what we buy from a named supplier, call analyze_supplier with its name and includeExamples true.',
  };
}

// A model may choose a global tool for “product from supplier”. Preserve an explicit source on that turn.
export function supplierAfterProduct(question: string, query: unknown) {
  if (typeof query !== 'string' || !query.trim()) {
    return;
  }
  const split = /^(.*?)\bfrom\s+([^?!]+?)[?.!]*$/iu.exec(question.trim());
  if (!split) {
    return;
  }
  const product = query
    .split(/\s+from\s+/iu)[0]
    .toLowerCase()
    .trim();
  const preceding = split[1].toLowerCase().trimEnd();
  if (!(preceding === product || preceding.endsWith(' ' + product))) {
    return;
  }
  const source = split[2]
    .replace(
      /(?:,?\s+(?:please|specifically|only|as well|too|instead|again))+$/iu,
      ''
    )
    .trim();
  const unnamedSupplier =
    /^(?:(?:(?:any|all|other|another|different|multiple|various|which|what|our|several|local|these|those|this|that|current|selected|a|the)\s+)*(?:suppliers?|vendors?|companies|sources?)\b|(?:anywhere|anyone|elsewhere|them|here|there|whom|whoever)\b)/iu;
  const period =
    /^(?:(?:last|this|previous|fiscal|calendar)\s+(?:year|month|week|quarter)|(?:19|20)\d{2})\b/iu;
  if (!source || unnamedSupplier.test(source) || period.test(source)) {
    return;
  }
  return source;
}

// Recognize an unrestricted purchase question before a tool mistakes the supplier name for an item.
export function assortmentSupplier(question: string) {
  const request =
    /^what(?:\s+else|\s+(?:other\s+)?(?:items|products|goods|services))?\s+(?:do|did|have)\s+we\s+(buy|bought|purchase|purchased|order|ordered|get)\s+from\s+/iu.exec(
      question.trim()
    );
  if (!request) {
    return;
  }
  const name = supplierAfterProduct(question, request[1]);
  // Leave a second question, reporting period or product qualifier to the assistant.
  if (
    !name ||
    name.length > 100 ||
    /^(?:it|you|us)$/iu.test(name) ||
    /\b(?:that|which|where|when|during|between|last|excluding|containing|with|over|under|for|only|most|often|in\s+\d{4}|and\s+(?:what|how|which))\b/iu.test(
      name
    )
  ) {
    return;
  }
  return name;
}

export interface ProductClassification {
  currentProduct: boolean;
  currentSupplier?: boolean;
  query?: string;
}

// A product classification may start a new search even when a supplier card is selected.
export function productClassification(
  question: string,
  hasRecommendation: boolean
): ProductClassification | undefined {
  const categorySubject =
    /\b(?:what|which)\s+(?:(?:purchase|procurement|recorded|commodity)\s+)*(?:category|commodity code)\b/iu.test(
      question
    );
  const assignment =
    /\b(?:should|put|use[ds]?|choos(?:e|es)|chosen|assign(?:ed)?|belong(?:s)?|record(?:ed)?|categor(?:ize[ds]?|ised)|classif(?:y|ied))\b/iu.test(
      question
    );
  const classifyVerb = /\b(?:classify|categorize|categorise)\b/iu.test(
    question
  );
  const ranking =
    /\b(?:spend|spending|spent|amount|total|rank(?:ed|ing)?|top|highest|largest|lowest|smallest)\b/iu.test(
      question
    );
  if (ranking) {
    return;
  }
  if (
    hasRecommendation &&
    /\b(?:number|code)\b/iu.test(question) &&
    /\b(?:that|this|it|its|those|these|their)\b/iu.test(question) &&
    !assignment
  ) {
    return { currentProduct: true };
  }
  if (
    !(
      classifyVerb ||
      (categorySubject && (assignment || /\bcategory for\b/iu.test(question)))
    )
  ) {
    return;
  }
  return {
    currentProduct:
      /\b(?:put|classify|categorize|for|code) (?:it|them|this|that|these|those)(?: (?:purchases?|products?|items?|matches))?(?: (?:in|under|into))?[.!?]*$/iu.test(
        question.trim()
      ),
    currentSupplier:
      /\b(?:current|selected|this|that) (?:supplier|vendor)\b|\b(?:from|at) (?:them|there)\b/iu.test(
        question
      ),
  };
}

// In a classification question the named source can appear between the product and a final "in".
export function classificationSupplier(question: string, query: string) {
  const index = question.toLowerCase().lastIndexOf(query.toLowerCase());
  if (index < 0 || !query.trim()) {
    return;
  }
  const source =
    /^\s+(?:from|at)\s+(.+?)(?:\s+(?:in|under|into))?[.!?]*$/iu.exec(
      question.slice(index + query.length)
    )?.[1];
  return source && supplierAfterProduct(query + ' from ' + source, query);
}

function normalizedWords(value: string) {
  return words(value)
    .map(([word]) => wordKey(word))
    .join(' ');
}

export function mentionsSupplier(question: string, name: string) {
  const supplier = normalizedWords(name);
  return (
    !!supplier &&
    (' ' + normalizedWords(question) + ' ').includes(' ' + supplier + ' ')
  );
}
