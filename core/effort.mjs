import { operationPrediction } from './semantic.mjs'

// A view for classification, never for generation, parsing model requests,
// tool dispatch or storage. Remove complete social wrappers at the edges.
// An embedded quote, "help with THIS argument", or a greeting on its own
// must keep its normal meaning.
export function requestBody(text) {
  const raw = text.trim()
  if (!raw || raw.length > 16000) return raw
  const body = raw
    .replace(/^(?:(?:hey|hi|hello|please|pls|plz|thanks|thank you)(?: there)?[,!.]?\s+){1,4}/i, '')
    .replace(
      /^(?:(?:can|could|would|will) (?:you|u) (?:please )?(?:help (?:me|us)(?: (?:with|on) (?:this|that|something|the following|this (?:request|question|task|problem)))?|take a look at (?:this|the following))|(?:i|we) (?:need|could use) (?:some |your )?help (?:with|on) (?:this|the following)|(?:a |one )?(?:quick )?question(?: for you)?)\s*[?!.:]+\s+/i,
      '',
    )
    .replace(/\r?\n[ \t]*(?:thanks(?: a lot| in advance)?|thank you(?: so much)?|ty|thx)[.! ]*$/i, '')
    .trim()
  if (!body) return raw
  return /\x60{3}|(?:^|\n) {2,}\S/.test(body) ? body : body.replace(/[ \t]{2,}/g, ' ')
}

// Judge what has to be done on this turn. This pass can refine the initial
// estimate, never select a model, change a mode or grant a tool permission.
// Only structural facts and the operation are retained. No text or vectors
// from the previous answer are copied into the routing metadata.
const light = (why, related) => ({ tier: 'light', why, related })
const normal = (why, related) => ({ tier: 'standard', why, related })
const deep = (why, related) => ({ tier: 'deep', why, related })
const count = (t, re) => t.match(re)?.length || 0
const quantity =
  /\b(?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|hundred|thousand|twice|half|double)\b/g
export const quantityCount = (text) => count(text, quantity)
const operators =
  /\b(?:if|unless|before|after|each|per|every|only|except|but|while|cannot|can't|must|needs? to|has to|have to|at (?:most|least)|instead of|together|apart|without|both|either|neither|same time)\b/g
const hardWork =
  /\b(?:proof|prove|derive|rigor\w*|optimi[sz]\w*|debug\w*|troubleshoot|verify|implementation|architecture|comprehensive|evidence|citations?|reliable sources|counterexamples?|invariants?|race conditions?|concurren\w*|rollback|production|fault.tolerant|edge cases?|minimum|maximum|shortest|largest|smallest|feasibility|audit|risks?|trade.offs?|reconcil\w*)\b/
const milestones =
  /\b(?:deadline|schedule|availability|lasts?|cover\w*|until|slots?|assign\w*|rotations?|minutes?|min|hours?|leave|arriv\w*|priority|duration|bookings?|rounds?|deliver\w*|meetings?|needs?|shifts?|rides?)\b/
const personnel =
  /\b(?:people|persons?|participants?|players?|employees?|drivers?|volunteers?|staff|attendees?|hosts?|teams?|students?|shifts?|shuttles?|meetings?|turns?|rides?|crews?|sessions?|schedules?|shar\w+|rooms?|tickets?|bookings?)\b/
const math =
  /\b(?:integers?|equations?|divi[ds]\w+|remainder|digits?|numbers?|totals?|values?|rates?|ratios?|amounts?|costs?|prices?|hours?|mins?|minutes?|profit|probability|counts?|sum|multiply|how many|how much|percentage)\b|[$%]|\d\s*[+\-*/^=]\s*\d/
const roles =
  /\b(?:role of|act as|as my|pretend|embody|persona|imagine (?:yourself|you are)|(?:be|you are|you're) (?:my|an?))\b/
const prose =
  /\b(?:writ\w+|draft\w*|message|e-?mail|note|text|line|story|reply|wording|response|paragraph|letter|description|post|poem|caption|blurb|sign|invitation|announcement|apology|headline|bio|title|slogan|script)\b/
const priorObject =
  /\b(?:you (?:said|wrote|gave|listed)|your (?:own |last |previous )?(?:response|answer|draft|reply|solution|example|suggestion|output)|above|earlier|previous|same|original|again|that|this|these|those|it|them|(?:first|last|second|third|other|next) (?:example|one|item|step|option|answer|case|version))\b/
const newWork =
  /\b(?:generate|produce|create|compose|invent|debate|explain|steps?|why|how (?:do|does|would|should)|compare|analy[sz]e|evaluate|assess|discuss|teach|argue|code|algorithm|implement|plan|design|strategy|example[s]?|rewrite|develop|recommend\w*|elaborate|expand|detailed|different (?:options|versions)|research|solve|justify|investigate|reasons?|advice|pros and cons)\b/

function newCircumstances({ t, prior }) {
  // Distinguish self-reports of a changed situation from quoting an article
  // or asking what a term means. This is a capacity preference only.
  const personal = /\b(?:my|me|i|i'm|we|our)\b/.test(t)
  if (
    personal &&
    !/^(?:translate|classify|rephrase|rewrite|summari[sz]e|define)\b/.test(t) &&
    (/\b(?:domestic (?:violence|abuse)|being abused|feel unsafe|threaten(?:ed|ing) (?:me|my)|hit me|hurt me|in immediate danger|being stalked)\b/.test(
      t,
    ) ||
      (/\b(?:pregnan\w*|allerg\w*|medical condition\w*|medications?|medicines?)\b/.test(t) &&
        /\b(?:doctor|treatment|prescrib\w*|medicat\w*|diagnos\w*|symptoms?|remed\w*|patient)\b/.test(prior)))
  )
    return deep('New personal circumstances call for extra care.', !!prior)
}

function structureChange({ t, prior, parent, conditions }) {
  const expanded =
    /\b(?:generali[sz]\w*|arbitrary|what if|what happens|extend|instead|change[ds]?|adapt|any number|can also|no longer|but now)\b/.test(
      t,
    )
  const structure =
    /\b(?:trees?|graphs?|networks?|dimensions?|matrices|sets?|grids?|sequences?|combinations?|permutations?|arrangements?|tournaments?|paths?|configurations?|partitions?|distributions?)\b/
  const counting =
    /\b(?:number of|ways|count\w*|possible|combinations?|permutations?|recurr\w*|probability)\b/
  if (
    prior &&
    expanded &&
    structure.test(t) &&
    (counting.test(prior) || (parent?.domain === 'coding' && conditions >= 2)) &&
    /\b(?:from .+ to|any|arbitrary|vary\w*|multiple|different|uneven|instead|general\w*|depend\w*|cycles?)\b/.test(
      t,
    )
  )
    return deep('Changing the structure changes how the earlier solution works.', true)
  if (
    prior &&
    /\b(?:remove[ds]?|lifted|dropped|no longer|relax\w*)\b/.test(t) &&
    /\b(?:restriction|constraint|limitation|requirement)\b/.test(t) &&
    parent?.domain === 'coding' &&
    !/\b(?:prove|unbounded|stream\w*|lower bound|sublinear|logarithmic|faster than)\b/.test(t)
  )
    return normal('A relaxed constraint allows a more direct implementation.', true)
}

function schedule({ t, prior, n, parent, attached, amounts, conditions, predicts }) {
  // Extra constraints often arrive as statements, with no explicit question.
  const dependency =
    /\b(?:only|cannot|can't|must|no one|nobody|at once|overlap\w*|together|except|has to|restricted|mandatory|at the same time|leave by|simultaneous\w*)\b/
  const allocation =
    /\b(?:allocate|assign|sort|split|divide|distribute|covers?|share|book|rotate|arrange|fit|together|overlap\w*|at once|everyone|each person|someone|still|multiple places)\b/
  const joint =
    (conditions >= 2 || /\b(?:only|cannot|can't|nobody|has to|must|no longer)\b/.test(t)) &&
    predicts('coordinate', 0.3) &&
    (personnel.test(t) || (allocation.test(t) && conditions >= 2))
  const carries = prior && (attached || /^(?:and|we|they|it|but|now|i|one|two|actually|the|there)\b/.test(t))
  const additive =
    /\b(?:before|until|after)\b/.test(t) && count(t, /(?:\b\d+\s*(?:min\w*|hrs?|hours?)|\d+:\d+)\b/g) >= 2
  const prevSchedule = prior && (personnel.test(prior) || (milestones.test(prior) && milestones.test(t)))
  const nextConstraint =
    (prevSchedule || (parent?.tier === 'deep' && personnel.test(t))) &&
    (allocation.test(t) ||
      conditions >= 3 ||
      additive ||
      predicts('coordinate', 0.34) ||
      (conditions >= 2 && parent?.tier === 'deep' && personnel.test(t))) &&
    (parent?.tier === 'deep' || (additive && amounts >= 3)) &&
    (dependency.test(t) || conditions >= 2 || /\b(?:no|nobody|can't|isn't)\b/.test(t)) &&
    milestones.test(t)
  if (
    n >= 11 &&
    !/\b(?:checklist|group text|write|draft|message|rewrite|summari[sz]e|extract|transcribe|typo|format|proofread|translate|headline|short note|e-?mail)\b/.test(
      t,
    ) &&
    ((joint &&
      dependency.test(t) &&
      (allocation.test(t) || conditions >= 3) &&
      (amounts >= 1 || predicts('coordinate', 0.39))) ||
      nextConstraint ||
      (amounts >= 4 &&
        /\b(?:fit|through|inside|rotate|turn|angles?|stack\w*|orientation)\b/.test(t) &&
        /\d\s*(?:by|[x×])\s*\d|\b(?:width|height|wide|tall|length)\b/.test(t)))
  )
    return deep('Several constraints depend on each other.', !!(carries || nextConstraint))
}

function sharedState({ t, n, attached }) {
  if (
    /\b(?:offline|replicas?|simultaneous\w*|concurrent\w*|in parallel|out.of.order (?:events|messages|updates|delivery|data|packets))\b/.test(
      t,
    ) &&
    /\b(?:sync\w*|converg\w*|conflicts?|edits?|editors?|merge|consisten\w*|agree|order\w*|only|same)\b/.test(
      t,
    ) &&
    !/^(?:define|what (?:is|does) (?:a |an )?\w+|translate|rename)\b/.test(t)
  )
    return deep('Coordinating independent changes needs stronger reasoning.', attached)
  if (
    /\b(?:anonymous|anonymity|identify|identifiable|untraceable)\b/.test(t) &&
    /\b(?:overlap\w*|cross.ref\w*|link\w*|combine|intersection|different groups)\b/.test(t) &&
    n > 14
  )
    return deep('The answer depends on how information from multiple groups fits together.', attached)
  if (
    /\b(?:sync|across|both|stay the same|match|exact same|consistent\w*)\b/.test(t) &&
    /\b(?:order\w*|changes|update\w*|edits?|versions?)\b/.test(t) &&
    count(t, /\b(?:device\w*|phone|tablet|laptop|desktop|computer|server|replica\w*)\b/g) >= 2 &&
    n >= 18
  )
    return deep('Keeping changes consistent across devices involves several moving parts.', attached)
}

function analysisPlan({ t, prior, n, parent, task, attached, amounts, predicts }) {
  if (
    /\b(?:justify|predict|what (?:will|would|should) happen|determine)\b/.test(t) &&
    /\b(?:principles?|laws?|equations?|model) of\b/.test(t) &&
    /\b(?:decreas\w*|increas\w*|change[sd]?|redu\w+|alter\w*|doubl\w+|perturb\w*)\b/.test(t) &&
    n >= 20
  )
    return deep('A change to the system needs a prediction grounded in the underlying principles.', attached)
  if (
    prior &&
    parent?.tier === 'deep' &&
    !task.shortChange &&
    n >= 5 &&
    /\b(?:assumptions?|case stud\w+|limitations?|disadvantages?|drawbacks?|flaws?|uncertaint\w*|conclusions?|what can (?:we|i) infer)\b/.test(
      t,
    ) &&
    /\b(?:in detail|pick one|solution|impact|what if|previous|your|how|calculat\w*|show|if)\b/.test(t)
  )
    return deep('The analysis still depends on the earlier assumptions.', true)
  if (
    /\b(?:estim\w*|approximat\w*|project\w*|forecast\w*|how much|what would .+ cost|predict\w*)\b/.test(t) &&
    (predicts('model', 0.39) ||
      /\b(?:over (?:its|a|the)|across all|lifetime|assumptions?|annual|realistic|extrapolat\w*|uncertain\w*|at scale)\b/.test(
        t,
      )) &&
    !/\b(?:given these|simple|basic|rough outline|add|total of|per (?:hour|month|item|person|unit)|\d+% off)\b/.test(
      t,
    ) &&
    (amounts <= 1 || /\b(?:uncertain\w*|assumptions?|forecast\w*)\b/.test(t))
  )
    return deep('An estimate with missing inputs needs a model and assumptions.', attached)
  if (
    /\b(?:strategy|plan|campaign|initiative|rollout|roadmap|launch|implementation)\b/.test(t) &&
    /\b(?:in depth|in detail|detailed|long.term|full|complete|coherent|multi.phase|end.to.end|comprehensive|step.by.step)\b/.test(
      t,
    ) &&
    (predicts('coordinate', 0.3) ||
      /\b(?:phases?|budget|measur\w*|milestones?|campaign|implementation|adoption|execution|stakeholders?|scal\w+)\b/.test(
        t,
      )) &&
    !/\b(?:e-?mail|one paragraph|title|brief|short|summari[sz]e)\b/.test(t)
  )
    return deep('Turning the idea into a strategy requires planning across several steps.', attached)
  if (
    /\b(?:compar\w*|evaluat\w*|assess\w*|identif\w*|infer\w*)\b/.test(t) &&
    /\b(?:assume different|different assumptions|unequal|bias\w*|confound\w*|selection effects?|inconsistent|varying|overlapping groups|not comparable)\b/.test(
      t,
    ) &&
    !/\b(?:define|meaning|what is|quick definition)\b/.test(t)
  )
    return deep('The comparison depends on reconciling different assumptions.', attached)
}

// A new value in a known calculation is a smaller step than changing the
// unknown, the premise, or the number of dependent relations.
const relation = /\b(?:related|relationship|relation|generations?|linked|who|how many|whose|between|which)\b/
function relations({ links, t, attached }) {
  if (links >= 3 && (relation.test(t) || attached))
    return deep('The answer depends on a chain of relationships.', attached)
}

function revisedProblem({ t, prior, n, parent, predicts }) {
  if (
    prior &&
    n <= 34 &&
    !/\b(?:how many|how much|how long)\b/.test(t) &&
    /\b(?:chang\w*|replac\w*|swap\w*|revers\w*|instead)\b/.test(t) &&
    /\b(?:would|could|still|remain|possible|solve|valid|what happens)\b/.test(t) &&
    /\b(?:answer|result|solution|conclusion|question|reasoning|true|work|valid)\b/.test(t)
  )
    return normal('The premise changed, so the earlier answer needs to be checked again.', true)
  if (
    prior &&
    n <= 16 &&
    parent?.tier === 'standard' &&
    predicts('substitute', 0.47, 0.18) &&
    /^(?:(?:and|but) )?(?:what if|how about|what about|suppose|and if|same)\b/.test(t) &&
    /\b(?:values?|inputs?|empty|zero|blank|negative|instead)\b/.test(t) &&
    !/[<>=^]|\b(?:must|possible|offline|memory|every|can't|sometimes|only|different|fail\w*|new (?:rule|requirement))\b/.test(
      t,
    )
  )
    return light('This checks a specific input to the earlier method.', true)
}

function directCalculation({ links, t, prior, n, attached, amounts }) {
  if (
    n <= 38 &&
    !/\b(?:at least|at most|distinct|different|probability|possible|combinations?|except|arrange|orderings?)\b/.test(
      t,
    )
  ) {
    if (
      (links === 2 && relation.test(t)) ||
      (/\b(?:brothers?|sisters?|siblings?|parents?|children)\b/.test(t) &&
        amounts <= 3 &&
        /\bhow many\b/.test(t)) ||
      (/\b(?:overt\w+|pass(?:ed|ing)?|move[ds]? ahead|switch places|swap(?:ped|ping)? (?:spots?|places?|positions?)|changes? places)\b/.test(
        t,
      ) &&
        /\b(?:rank\w*|positions?|place|second|third|\d+(?:th|rd|nd|st))\b/.test(t))
    )
      return light('Only a direct relationship or a single change in order is needed.', attached)
    if (
      /\b\w\(\w\)\s*=[^=]{1,95}\b\w\(\s*[-+]?\d+(\.\d+)?\s*\)/.test(t) &&
      !/\b(?:solve|find (?:all|roots)|inverse|recursive|derivative|limit|composition)\b/.test(t)
    )
      return light('The input is supplied, so this is direct substitution.')
    if (
      (t.match(/\b\d{1,2}:\d\d\b/g)?.length === 2 &&
        /\b(?:between|elapsed|minutes|how long)\b/.test(t) &&
        !/\b(?:break|exclude|zone|next|different|overnight)\b/.test(t)) ||
      (/^(?:add|subtract|take off|include|plus|minus)\s+[$£€]?\d+/.test(t) &&
        n < 9 &&
        amounts === 1 &&
        prior &&
        math.test(prior))
    )
      return light('A single arithmetic step is enough.', !!prior && amounts === 1)
  }
}

function boundedChoice({ t, prior, n, attached, amounts, conditions }) {
  if (
    n <= 75 &&
    /\b(?:true|right|correct),? (?:or )?false\b/.test(t) &&
    /\b(?:statements?|premises?|conclusion)\b/.test(t) &&
    conditions <= 3 &&
    !/\b(?:prove|probability|list all)\b/.test(t)
  )
    return light(
      'This is a short check of the supplied statements.',
      attached || (!!prior && /\bstatements?\b/.test(prior)),
    )
  if (
    (n <= 30 &&
      /\b(?:pairs?|groups of two)\b/.test(t) &&
      amounts <= 2 &&
      /\bhow many\b/.test(t) &&
      conditions === 0) ||
    (n <= 26 &&
      /\bprobability\b/.test(t) &&
      /\b(?:roll\w*|toss\w*|flips?|draw\w*)\b/.test(t) &&
      amounts <= 2 &&
      !/\b(?:and|given|without|if|conditional|replacement|independent|sum of|expected|different|each|consecutive|before|until)\b/.test(
        t,
      ))
  )
    return light('A small count or a single probability is needed.', attached)
  if (
    n <= 65 &&
    /\b(?:choices?|options?|which|pointing|what|select)\b/.test(t) &&
    (count(t, /(?:^|[ ;,])\(?[a-f][).]\s/g) >= 3 || /(?:\b\w+\b,\s*){2,}(?:or|and) \w+\?/.test(t)) &&
    conditions <= 1 &&
    amounts <= 1 &&
    !/\b(?:explain why|justify|best|effect|cause|reason for|correct statements?|infer|assumptions?)\b/.test(t)
  )
    return light('This is one choice among a few listed alternatives.')
}

function reusedMethod({ t, prior, n, parent, attached, amounts, conditions, predicts }) {
  const quant = parent?.domain === 'math' || math.test(prior)
  const simple =
    n <= 33 &&
    amounts <= 3 &&
    count(t, /\d+(?:\.\d+)?/g) <= 4 &&
    !/\b(?:biggest|best|limit|largest|left|costs?|per square|[a-z]+ per [a-z]+|sq\.? f\w+|remaining|constraints?|maximum|possible|solve|derive|expression|inequalit\w*|formula|equations?|algorithm|method|steps?|explain|combinations?|required|balance|system|compare|each possible|how (?:do|can) (?:i|you))\b|[<>=^]/.test(
      t,
    )
  if (prior && quant && simple && math.test(t)) {
    if (
      /\b(?:first|start\w*)\b.+\b(?:then|next|second|another)\b/.test(prior) &&
      quantityCount(prior) >= 4 &&
      /\b(?:total|per|overall|altogether|each)\b/.test(t) &&
      /[$£€%]|\b(?:amount|price|costs?|profit|income|payment|money|paid|earn\w*)\b/.test(t) &&
      parent?.tier !== 'light'
    )
      return normal('The new total depends on several earlier results.', true)
    const swapped =
      (attached ||
        /^(?:and |but )?(?:if|suppose|same|now|for|what (?:if|about)|how about|continue)\b/.test(t)) &&
      (predicts('substitute', 0.31) || /\b(?:again|same|now|instead|next|round|double|twice)\b/.test(t)) &&
      conditions <= 3
    // Narrowing the population can settle an event from one known fact.
    const given =
      /\bprobability\b/.test(prior) &&
      /\bprobability\b/.test(t) &&
      /^(?:given|if|assuming)\b/.test(t) &&
      /\b(?:neither|both|either)\b/.test(t) &&
      amounts === 0 &&
      /\b(?:neither|both|either)\b/.test(prior) &&
      t
        .split(/[ ,.?]+/)
        .some(
          (w) =>
            w.length >= 4 &&
            !/^(?:both|either|neither|probability|given|that|select|pick|random|chosen|what|will|they|this|have)$/.test(
              w,
            ) &&
            prior.includes(w),
        )
    if (
      given ||
      (swapped &&
        parent?.tier !== 'deep' &&
        !/\b(?:if .+ then .+ if|two steps?|remaining|first .+ (?:second|third|final)|work backward)\b/.test(
          prior,
        ))
    )
      return light('This uses a result or a method already established in the conversation.', true)
  }
}

function runningTotal({ t, n, attached, amounts, conditions }) {
  if (
    n <= 64 &&
    amounts <= 9 &&
    /\b(?:total|combined|altogether|how much|how many)\b/.test(t) &&
    /\b(?:cost|paid|dollars?|spent|invest\w*|bought|price|cups?|recipe)\b|[$£€]\d/.test(t) &&
    ((count(t, /[$£€]\d/g) >= 2 && /\b(?:each|apiece|per|cost|price)\b/.test(t)) ||
      (/\b(?:half|double|twice)\b/.test(t) && amounts <= 4 && conditions <= 2) ||
      (/\b(?:cups?|recipe)\b/.test(t) && amounts <= 5 && n <= 24)) &&
    !/\b(?:maximum|least|limit|without|tax(?:es)?|discounts?|fees?|surcharge\w*|shipping|delivery|deliveries|coupon\w*|remaining|rate|compound\w*|budget|left|fits?|at most|percent|interest|more than)\b|%/.test(
      t,
    )
  )
    return light('Only a short total or a direct proportion is needed.', attached)
}

// Classify the request separately from the supplied rows or text. Instructions
// in the material being sorted or labeled do not describe the requested work.
function supplied({ t, prior, task, attached, n }, text) {
  if (task.tier === 'deep' || text.length > 2800) return
  const head = text
    .split(/\r?\n\s*(?:\d+[.)]|[a-z][)]|\S+,\S+,)|:\s*(?:\r?\n|\d+[.)]\s)/i, 1)[0]
    .toLowerCase()
    .slice(0, 350)
  const records = count(text, /(?:^|\n)\s*(?:[a-z][)]|\d+[.)]\s|\d[^,\n]*,[^,\n]+,)/gim)
  const extrema = /\b(?:highest|lowest|largest|smallest|most|least|best|worst)\b/
  if (
    /\b(?:cite|research|evidence|assess|compare|verify|validat\w+|rationale|explain|join|merge|deduplicat\w*|script|implement|missing data|further analysis|forecast|accuracy|extrapolate)\b/.test(
      head,
    )
  )
    return
  if (
    records >= 2 &&
    records <= 14 &&
    /\b(?:extract|identify|which|find|select|name|who|show)\b/.test(head) &&
    extrema.test(head)
  )
    return light('This is a direct comparison within a small set of records.')
  if (
    prior &&
    n <= 18 &&
    extrema.test(t) &&
    /\b(?:ratio|margin|rate|proportion|per)\b/.test(t) &&
    extrema.test(prior) &&
    /\b(?:data|following|records?|rows?)\b/.test(prior)
  )
    return light('The same records can be compared with a direct ratio.', true)
  if (
    task.domain === 'extraction' &&
    ((/\b(?:categor\w+|labels?|tag)\b/.test(head) &&
      /\b(?:assign|classify|one (?:topic|label|category)|matching)\b/.test(head)) ||
      (/\b(?:count how many times|word frequenc\w*|number of (?:times|appearances|occurrences))\b/.test(
        head,
      ) &&
        n <= 300))
  )
    return light('This asks for a bounded labeling or counting pass on supplied text.', attached)
}

function boundedOutput({ t, prior, n, parent, task, attached, amounts, conditions, predicts, raw, work }) {
  const role = roles.test(t)
  if (
    role &&
    n <= 150 &&
    predicts('produce', 0.32) &&
    !work &&
    !/\b(?:health|medical|doctor|patient|urgent|diagnos\w*|legal|lawyer|safety|emergency|financial decisions?|harm|crisis|investments?)\b/.test(
      raw,
    )
  )
    return normal('Setting up a role and giving ordinary advice needs a considered response.')
  if (
    task.domain === 'coding' &&
    n <= 50 &&
    /\b(?:implement|write|build|create)\b.{0,28}\b(?:function|method|program|snippet)\b/.test(t) &&
    /\b(?:linear (?:time|complexity|scan)|one pass|single pass)\b|\bo\(\s*[nm](?:\s*\+\s*[mn])?\s*\)/.test(
      t,
    ) &&
    !/\b(?:prove|guarantee|constant|in.place|without|edge cases?|stream\w*|worst.case|optimal|faster|sublinear|concurrent|memory|space|amorti[sz]ed|distributed)\b/.test(
      t,
    )
  )
    return normal('The request gives a direct implementation bound.')
  if (
    prior &&
    n <= 25 &&
    /\b(?:fact|typo|factual (?:error|mistake))\b/.test(t) &&
    /\b(?:identify|locate|check|verify|correct|fix)\b/.test(t) &&
    /\b(?:one|an?|single)\b/.test(t) &&
    /\b(?:previous|answer|earlier|response)\b/.test(t) &&
    parent?.tier === 'standard'
  )
    return normal('This asks for a focused factual check of the previous answer.', true)
  if (
    prior &&
    parent?.tier === 'standard' &&
    n <= 24 &&
    /\b(?:budget|cost|timing|materials?)\b/.test(t) &&
    /\b(?:one|example|activity|suggestion|idea|option)\b/.test(t) &&
    !/\b(?:multiple|long.term|risk|campaign|scale|detailed|comprehensive|contingency|company|strategy|phases?)\b/.test(
      t,
    )
  )
    return normal('The plan covers one example from the previous turn.', true)
  const overview =
    /\b(?:first.pass|high.level|basic|simple|rough|brief|overview|outline|key (?:parts|steps|elements|components|considerations)|main (?:steps|components|parts))\b/.test(
      t,
    )
  if (
    n < 80 &&
    /\b(?:remove|replace|delete|drop|swap|change) (?:only |just )?(?:a |the |that )?(?:word|phrase|comma|hyphen|label|heading|title)\b/.test(
      t,
    ) &&
    /\b(?:only|nothing else|everything else|otherwise unchanged|(?:keep|leave) (?:all|the rest))\b/.test(t) &&
    !work &&
    !/\b(?:why|explain|all occurrences|across|programmatically|function|code)\b/.test(t)
  )
    return light('The edit affects a single part of the supplied text.', attached)
  if (
    overview &&
    /\b(?:design|plan|sketch|draft|outline|describe|summary|overview|explain|workflow|process)\b/.test(t) &&
    !work &&
    n <= 66 &&
    conditions <= 2 &&
    amounts <= 2 &&
    !/\b(?:across|unlimited|millions?|uncertain\w*|scalab\w*|requirements|budget|different (?:rules|groups)|constraints?|deploy|accuracy|reliable)\b/.test(
      t,
    )
  )
    return normal('This asks for an outline or a first design.', attached)
}

function classification({ t, n, task, work }) {
  if (
    task.domain === 'extraction' &&
    n <= 450 &&
    !/\b(?:validate|infer|deduplicat\w*|merge|explain|justify|reasoning|inconsistent|ambiguous|rank|combine|trade.offs?|calculate|sort|compute|totals?)\b/.test(
      t,
    )
  ) {
    if (/\b(?:contradictory|conflicting|mixed)\b/.test(t) && /\b(?:rate|ratings?|score)\b/.test(t))
      return normal('Rating the supplied material requires weighing different opinions.')
    if (
      !work &&
      /\b(?:following|these|given|provided|below|paragraph|presented|listed)\b/.test(t) &&
      /\b(?:categor\w*|classif\w*|rating|scale of|positive|negative|sentiment|count how|how many times|extract the following)\b/.test(
        t,
      ) &&
      !/\b(?:named entit\w*|relationships?|different sources|program|algorithm|equations?)\b/.test(t)
    )
      return light('The task is to label or copy information already supplied.')
  }
}

function explicitQuestion({ t, n, task, attached }) {
  if (
    n <= 175 &&
    count(t, /(?:^|[ ;,])\(?[a-f][)]\s/g) >= 3 &&
    /\bwhich (?:one|situation|scenario|option|example|statement|answer|choice)\b/.test(t) &&
    !/\b(?:justify|why|explain|prove|analy[sz]e|calculat\w*|probability|best evidence|diagnos\w*)\b/.test(t)
  )
    return light('The request is to select one clear example from the supplied options.')
  if (
    task.tier === 'light' &&
    n >= 10 &&
    !task.shortChange &&
    !task.format &&
    (count(t, /\?/g) >= 2 ||
      (/^(?:how (?:has|have|did|does)|why)\b/.test(t) &&
        /\b(?:impact\w*|influenc\w*|affect\w*|effect\w*|examples?)\b/.test(t)))
  )
    return normal('The explanation has several parts to address.', attached)
}

// A duration must fit *inside* a free window. Reading the first open
// boundary won't account for a later conflict or another person's calendar.
function fitWindow({ raw, prior, task, n }) {
  if (task.tier === 'deep' || n > 180) return
  const clocks =
    /\b(?:\d{1,2}:\d{2}(?: ?[ap]m)?|\d{1,2} ?[ap]m|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)\b/g
  const change =
    /\b(?:earl\w*|late\w*|extend\w*|delays?|delayed|moved|shorten\w*|postpone\w*|brought forward|push\w* back|shift\w*)\b/.test(
      raw,
    )
  if (
    change &&
    /\d+[- ](?:minutes?|hours?|mins?|hrs?)\b/.test(raw) &&
    /\b(?:when|what time|new time|updated time)\b/.test(raw) &&
    /\b(?:now|new|revised|updated|instead|changed|will|reschedule\w*)\b/.test(raw) &&
    !/\b(?:original|before|previously|remind|repeat|copy|lookup|translate|write|rephrase)\b/.test(raw) &&
    (count(raw, clocks) > 0 || count(prior, clocks) > 0)
  )
    return normal('The new time depends on adjusting the original schedule.', count(raw, clocks) === 0)
  if (
    !/\b(?:earliest|latest|first|last|next|free|available|availability|fits?|squeeze|room for|can (?:i|we|they)|could (?:i|we|they))\b/.test(
      raw,
    ) ||
    !/\b(?:(?:a|an|half|full|one|two|three|four|five|six|seven|eight|nine|ten|several|\d+(?:\.\d+)?)[- ])(?:hours?|minutes?|mins?|hrs?|days?|nights?|weeks?)\b|\b(?:consecutive|contiguous|in a row|uninterrupted|back.to.back|both (?:free|available)|common (?:time|slot))\b/.test(
      raw,
    ) ||
    /\b(?:word for word|repeat|restat\w*|remind|did (?:we|you) (?:choose|pick|say)|already (?:chose|picked|selected)|what (?:was|were)|explain|prove|implement|algorithm|rewrite|translate)\b/.test(
      raw,
    )
  )
    return
  const intervals = (text) =>
    count(text, clocks) >= 2 ||
    /\b(?:unavailable|occupied|reserved|unbooked|openings|blocks|slots|busy|commitments|reservations|bookings)\b/.test(
      text,
    )
  const here =
    intervals(raw) &&
    /(?:\d:\d\d|\d\s*[ap]m\b|\b(?:busy|taken|reserved|occupied|unavailable|from|until)\b)/.test(raw)
  if (
    (!here && (!prior || !intervals(prior))) ||
    !/\b(?:book\w*|reserv\w*|schedul\w*|free|meeting\w*|sessions?|calls?|lessons?|interviews?|slots?|appointments?|available|blocks?|gaps?|times?|start\w*|finish\w*|windows?|overlap\w*|breaks?)\b/.test(
      raw,
    ) ||
    !/\b(?:fit|book|available|can|could|would|find|choose|pick|possible|works?|schedule|uninterrupted|consecutive|in a row|contiguous|back.to.back|first free|earliest|latest)\b/.test(
      raw,
    )
  )
    return
  return normal(
    'The full duration has to fit between the other commitments.',
    !here || /\b(?:same|those|that|both|between us|above|earlier|instead)\b/.test(raw),
  )
}

// Separate a quoted fact from the surrounding story. Require a narrow
// question, an explicit answer format and supporting text in this message.
function suppliedField({ raw, task, n }) {
  if (
    n < 12 ||
    n > 160 ||
    task.fieldLookup ||
    task.quantifiedRelations ||
    task.domain === 'coding' ||
    count(raw, /\?/g) !== 1
  )
    return
  const match =
    /[.!;]\s+((?:what|which|who|when|where|how much|how many)\b[^?]{3,125})\?\s*(?:(?:please )?(?:reply|return|give|respond|answer|write|say|output)\b[^?]{0,85})$/.exec(
      raw,
    )
  if (!match || match.index < 30) return
  const q = match[1].replace(
      /\bbefore (?:any )?(?:fees?|tax(?:es)?|coupons?|discounts?|charges?|shipping)(?: (?:and|or) (?:fees?|tax(?:es)?|coupons?|discounts?|charges?|shipping))*$/,
      'before charges',
    ),
    facts = raw.slice(0, match.index)
  if (
    /\b(?:and|or|if|after|given|now|then|all|every|each|except|remaining|together|better|most|least|would|could|can|will|should|total|difference|net|combined|average|more|less|fewer|additional|between|during|longest|shortest|earliest|latest|first|last|finish|result|left|still|change\w*|different|correct|through|whole|new|final|next|enough|does it take|need\w*)\b/.test(
      q,
    ) ||
    /\b(?:calculate|implement|provide|solve|determine|design|prove|compare|find|derive|work out|count|explain|predict|analy[sz]e|write|debug|verify|reconcile|evaluate|compute)\b/.test(
      facts,
    ) ||
    /\b(?:explain|justify|reason\w*|show|step\w*|why|check|analy[sz]e)\b/.test(
      raw.slice(raw.indexOf('?') + 1),
    )
  )
    return
  const tokenSet = new Set(facts.split(/[^a-z0-9]+/).filter((w) => w.length >= 3))
  const shares = (q.match(/\b[a-z]{3,}\b/g) || []).some(
    (w) =>
      !/^(?:the|has|had|are|was|were|does|did|with|many|much|one|any|what|which|before|from)$/.test(w) &&
      tokenSet.has(w),
  )
  if (!shares) return
  const named =
    /^(?:which|what) (?:[\w-]+ ){0,5}(?:colou?r|date|code|name|address|(?:reference|serial|tracking|order|phone|part) number|label|location|brand|called|named)\b/.test(
      q,
    ) && /\b(?:is|has|says|listed|reads?|labeled|labelled|named|in|on|at|with)\b/.test(facts)
  const clock =
    /^(?:what time|when)\b.*\b(?:open|close|start|begin|end)\b/.test(q) &&
    /\b(?:starts?|begins?|opens?|ends?|closes?|closing|opening)\b.{0,24}\d/.test(facts)
  const unit =
    /^how much (?:is|does) (?:one |a |an |the (?:unit |listed |base )price )/.test(q) &&
    /(?:[$£€]\d|\d+ (?:dollars|euros|pounds))/.test(facts) &&
    /\b(?:by itself|before|per unit|listed|base price|sticker price)\b/.test(q)
  if (named || clock || unit)
    return light('The question asks for a single fact stated in the supplied text.', false)
}

// "Same format" tells us very little about the work. The last answer can
// be reused for a lookup, but an updated constraint, two elapsed times or
// a new property of an optimum may require reconstructing the solution.
function changedCalculation({ raw, prior, n, parent, task, amounts }) {
  if (
    !prior ||
    !parent ||
    n > 70 ||
    parent.social ||
    task.tier === 'deep' ||
    /\b(?:unrelated|different (?:task|question)|separate (?:task|question)|forget|translate|proofread|spelling|rewrite|paraphrase|summari[sz]e|copy|type (?:the |it )?again|what (?:was|did|were|had)|remind me|repeat (?:it|the|your)|code|programming|python|script|function|command|markdown)\b/.test(
      raw,
    )
  )
    return
  const question =
    /\?|\b(?:find|give|compute|choose|calculate|determine|how (?:many|long|much|far)|where|which|what|when|reply|return)\b/.test(
      raw,
    )
  if (!question) return
  const time = /\b(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?)\b/g
  const durations = count(raw, time)
  const elapsed =
    durations >= 2 &&
    amounts >= 2 &&
    /\b(?:after|then|before|next|stop\w*|wait\w*|late\w*|break|delay\w*|paus\w*|earl\w*|start\w*|interrupt\w*|rest\w*|between|resum\w*)\b/.test(
      raw,
    ) &&
    /\b(?:arriv\w*|leave|finish\w*|end\w*|complete\w*|time|begin|late|start\w*|long|how many|clock)\b/.test(
      raw,
    ) &&
    (time.test(prior) || /\d:\d\d/.test(prior))
  const newValue =
    amounts > 0 &&
    /\b(?:new|instead|replac\w*|changed?|now|rather|no longer|update\w*|found|add\w*|extra|more|fewer|another|extend\w*|increas\w*|decreas\w*|receiv\w*|remain\w*|used|bought|lost|less|cancel\w*|raised|lowered)\b/.test(
      raw,
    )
  const constraints =
    /\b(?:closest|minimum|maximum|limit|most|least|best|at (?:most|least)|without|allowed|fit|budget|under|over|combin\w*|total|pairs?|groups?|different|options?)\b/.test(
      prior,
    )
  const repeatChoice =
    newValue &&
    constraints &&
    /\b(?:which|what|who|select|pick|choose)\b/.test(raw) &&
    /\b(?:now|new|same|best|lowest|highest|cheapest|least|closest|maximum|minimum|can|should|prefer|instead|fits?|meets?)\b/.test(
      raw,
    )
  const updateStatistics =
    newValue &&
    /\b(?:sum|average|mean|median|middle|total|range|difference|ranking|highest|lowest|balance|score|percent\w*)\b/.test(
      raw,
    ) &&
    /\b(?:both|each|every|all|per|twice|doubled?|half|more than|higher than|lower than)\b/.test(raw) &&
    (parent.checkable ||
      parent.domain === 'math' ||
      /\b(?:sum|average|mean|median|middle|total|scores?|range|difference|ranking|highest|lowest|balance)\b/.test(
        prior,
      ))
  const derived =
    parent.tier === 'deep' &&
    (parent.domain === 'math' || parent.domain === 'analysis') &&
    /\b(?:minimum|maximum|maxim\w*|optimal|shortest|longest|smallest|largest|cheapest|fewest|solution|arrangement|permutation|schedule|configuration)\b/.test(
      prior,
    ) &&
    /\b(?:minimum|maximum|maxim\w*|optimal|shortest|longest|smallest|largest|cheapest|fewest|solution|arrangement|permutation|schedule|configuration)\b/.test(
      raw,
    ) &&
    /\b(?:for (?:that|this|the)|achieves?|attains?|in (?:that|the)|of (?:that|the)|yields?|using (?:it|that|the)|given (?:that|the))\b/.test(
      raw,
    ) &&
    !/\b(?:again|did you|did i|what is (?:the )?(?:final )?(?:number|answer|result)|only (?:repeat|extract)|already|recall)\b/.test(
      raw,
    )
  if (elapsed || repeatChoice || updateStatistics || derived)
    return normal('This needs a new calculation using details from the earlier task.', true)
}

// A fixed output format can hide new work. Distinguish reading a row from
// recomputing it and sorting by another key, even when only an ID is returned.
const ordering =
  /\b(?:re-?sort|sort|re-?order|order|rank|arrange|group|queue|prioriti[sz]e|ascending|descending|first by|lowest to|highest to|earliest to|latest to|cheapest to|smallest to|largest to|oldest to|newest to)\b/
const tie =
  /\b(?:ties?|tied|tie[- ]?break\w*|in (?:case|the event) of a tie|secondary (?:sort|key|field|criterion)|within (?:each|every|the same|a)|equal (?:values?|scores?|ranks?|dates?|prices?|votes?)|if (?:both|two|more than one) .{0,42}(?:same|equal|match)|if [\w -]{1,18} (?:match|are equal)|on the same (?:day|date))\b/
const extreme =
  /\b(?:most|least|cheapest|lowest|highest|earliest|latest|shortest|longest|smallest|largest|oldest|newest|fastest|slowest|fewest|(?:starts?|ends?|goes|arrives?|comes?) (?:first|last)|(?:low|high) to (?:low|high))\b/
function hasRows(text) {
  if (!text || text.length > 1650) return false
  return (
    count(
      text,
      /\b(?:[a-z]{1,8}[-_]?\d{1,7}|\d{1,2}:\d{2}|[a-z][\w-]{0,9} [\u00a3$\u20ac]?\d+(?:[./:]\d+)?)\b/g,
    ) >= 2 ||
    (count(text, /[,;|]\s*/g) >= 2 &&
      /\b(?:rows?|table|fields|ids?|records|entries|values|list|codes|labels|choices|options|items|log)\b/.test(
        text,
      ))
  )
}
function recordOrder({ raw, prior, attached, task, n }) {
  if (
    n > 245 ||
    /\b(?:write (?:a |the )?(?:program|query|script)|implement|sql|python|javascript|algorithm|formula|regex|prove|derive|verify|debug|audit|explain|in order to|no longer sort|do not sort|don't sort)\b/.test(
      raw,
    )
  )
    return
  const order = ordering.test(raw)
  const previousOrder = ordering.test(prior)
  const rows = hasRows(raw)
  const pastRows = hasRows(prior)
  const earlier = rows && pastRows ? new Set(prior.split(/[^a-z0-9_-]+/)) : null
  const sharedKeys = earlier && (raw.match(/\b[a-z]{1,8}[-_]?\d+\b/g) || []).some((id) => earlier.has(id))
  const inherited =
    pastRows &&
    (!rows || sharedKeys) &&
    !/\b(?:separate|different|unrelated|another|new) (?:task|list|set|question|example)\b/.test(raw)
  const data = rows || inherited
  if (!order && !previousOrder && !data && !/\b(?:fields?|record|row|entry|card|slip|label|item)\b/.test(raw))
    return
  const output =
    /\b(?:which|return|give|list|name|show|find|pick|choose|print|what|who|when|select|keep|put|id|ids|code|codes|number|letter)\b/.test(
      raw,
    )
  const narrow =
    /\b(?:ids?|letters?|codes?|names?|number|value|labels?|field|order|first|last|comma[- ]separated|only)\b/.test(
      raw,
    )
  const rank = extreme.test(raw)
  const boundary =
    /\b(?:at least|at most|under|over|fewer than|less than|more than|above|below|minimum|maximum|no more than|between|can fit|must have|not exceed)\s+(?:a |an )?[$£€]?\d/.test(
      raw,
    )
  const filter =
    /\b(?:filter|exclude|omit|discard|skip|remove|(?:include|list|return|count|show|take|keep) (?:just |only )?(?:rows?|items?|those|entries|records|ones) (?:where|with|that|over|under|above|below)|(?:only|excluding) [\w-]+ (?:ones|rows|records|items|entries)|[a-z]+-[a-z]+ (?:tasks?|jobs?|entries|items?|ones?|stations?|rows?|orders?))\b/.test(
      raw,
    )
  const swap =
    /\b(?:swap|reverse|switch|flip|exchange|interchange)\b.{0,32}\b(?:sort keys|criteria|priorities|primary and secondary|sort fields)\b/.test(
      raw,
    )
  const paired =
    /\b(?:by|first|primary|ascending|descending)\b.{1,100}\b(?:then|followed by|second(?:arily)?|and (?:then )?(?:ascending|descending|by)|as (?:the )?second)\b/.test(
      raw,
    )
  const recompute =
    /\b(?:updates?|updated|received|sold|added|(?:were|was) used|remaining|removed|moved|came back|went out|returned|increased?|decreased?|new totals?|adjusted|cance[l]+ed|no longer|changed|revised)\b/.test(
      raw,
    )
  const math =
    /\b(?:combined|sum|in total|difference|average|ratio|percentage|multiply|multiplied|together|how (?:much|many) .+ (?:left|remain)|each (?:\w+ ){0,2}(?:uses|costs|takes|weighs|makes|earns|contains|has)|(?:cost|price|distance|earnings|units|amount|rate) per)\b/.test(
      raw,
    )
  const multi =
    (order && paired && (data || /\b(?:by|ascending|descending)\b/.test(raw))) ||
    ((order || data || previousOrder) && tie.test(raw)) ||
    ((previousOrder || pastRows) && swap) ||
    (filter && (order || (data && rank))) ||
    (data &&
      output &&
      ((boundary && (rank || /\b(?:also|both|must|need|and|where|only)\b/.test(raw))) ||
        (rank && math) ||
        (inherited && recompute && (rank || order || /\b(?:updated|after|new list|now)\b/.test(raw)))))
  if (multi) {
    // A small supplied table with a couple of tests is routine work.
    // Do not demote an existing complex task, planning or proof problem.
    if (
      task.tier === 'deep' &&
      (!data ||
        !narrow ||
        n > 65 ||
        /\b(?:constraints?|all possible|schedules?|plan|prove|why|design|count the|optimi[sz]\w*|maximum possible|fewest possible|minimum possible)\b/.test(
          raw,
        ))
    )
      return
    return normal(
      'The result depends on several rules or updated values.',
      attached ||
        (inherited &&
          (recompute ||
            boundary ||
            swap ||
            tie.test(raw) ||
            /\b(?:same|these|those|again|instead|previous|original|this time)\b/.test(raw))) ||
        (previousOrder && swap),
    )
  }
  if (task.tier === 'deep' || n > 70) return
  if (
    previousOrder &&
    n <= 24 &&
    /\b(?:same order|keep (?:that|this|the|their) order|without (?:changing|altering) (?:the|that) order|in that order)\b/.test(
      raw,
    ) &&
    /\b(?:separat\w*|commas?|lines?|newlines?|bullets?|semicolons?|tabs?|table|plain text|ids? only|just (?:the )?(?:names?|ids?))\b/.test(
      raw,
    ) &&
    !/\b(?:except|remove|add|change|recompute|recalculate|instead sort|combine|check|verify|filter|group)\b/.test(
      raw,
    )
  )
    return light('The order stays the same. Only the presentation changes.', true)
  if (
    boundary ||
    math ||
    filter ||
    /\b(?:before|after|calculate|choose between|must|cannot|exactly|only if|weigh|depending|convert|conditions?|without (?!spaces?\b)|satisf\w*|require\w*|possible|averag\w*|update\w*|difference|swap|move|instead|total|now|reason|constraints?)\b/.test(
      raw,
    )
  )
    return
  if (
    rows &&
    output &&
    narrow &&
    !inherited &&
    !/\b(?:matching|plus|less|subtract|except|more|add|sum|count of|each|between|from now|closest to|per|until|compare|change)\b/.test(
      raw,
    ) &&
    (rank ||
      /\bwhich \w+ (?:is|has)\b/.test(raw) ||
      /\b(?:in [\w-]+ order|in the order (?:shown|given|listed))\b/.test(raw))
  ) {
    return light('This asks for one direct comparison or lookup in the supplied records.', false)
  }
  const singleRow =
    !rank &&
    !/\b(?:rows|entries|items|records|tickets|ids|codes|sort|rank|group|by)\b/.test(raw) &&
    /\b(?:fields?|record|row|entry|card|slip|label|item)\b/.test(raw) &&
    /\b(?:slashe?s?|pipes?|hyphens?|spaces?|commas?|tabs?|upper[- ]?case|lower[- ]?case|separat\w*)\b/.test(
      raw,
    ) &&
    (/\b(?:then|in this order|in the order|one line|rewrite|reorder)\b/.test(raw) || raw.includes('|'))
  if (singleRow) return light('This only rearranges fields in one record.', attached)
}
function reviewOrCompress({ longReply, t, prior, n, parent, predicts, repeat }) {
  const manageable =
    !longReply &&
    prior.length < 620 &&
    parent?.tier !== 'deep' &&
    !/\b(?:research|chapter|essay|lengthy|novel|long.form|entire|full (?:report|article)|case stud\w*|technical report)\b/.test(
      prior,
    )
  if (
    longReply &&
    /\b(?:criti(?:que|cize)|review|evaluate|assess|audit|check|examine|verify)\b/.test(t) &&
    /\b(?:own|above|prior|previous|earlier|your|answer|reply|response|passage|argument|draft)\b/.test(t)
  ) {
    return normal('This asks for a review of a substantial earlier answer.', true)
  }
  if (
    prior &&
    manageable &&
    n <= 26 &&
    predicts('inspect', 0.33) &&
    /\b(?:above|question|own|previous|earlier|your|last|original|puzzle|riddle|wrote|just|prompt)\b/.test(
      t,
    ) &&
    (prose.test(prior) ||
      /\b(?:interesting|trick\w*|funny|surprising|wording|strange|ambiguous|clues?|question)\b/.test(t)) &&
    !/\b(?:assumptions?|valid|correct\w*|fact\w*|error|alternative|fix|solve|analysis|mistake|bug|improve|in detail)\b/.test(
      t,
    )
  )
    return light('This is a short check of the previous wording.', true)
  if (
    prior &&
    n <= 26 &&
    !/\b(?:policy|audience|(?:for|to|when|while) (?:\w+ ){0,2}(?:read|see|understand|use)|(?:students|customers|visitors|clients|members|people) (?:can |will )?(?:see|read|use)|compute|analy[sz]e|whole|every|new examples?|compare|underlying|solve|explain|reasoning|logic|fix|implement|code|generate|expand|technical|argument)\b/.test(
      t,
    )
  ) {
    if (
      (manageable &&
        predicts('compress', 0.35) &&
        /\b(?:summari[sz]e|condense|recap|briefly|bullet\w*|main points|short version)\b/.test(t)) ||
      (repeat &&
        /\b(?:csv|json|table|format|markdown|columns?|list)\b/.test(t) &&
        /\b(?:round|same|reformat|convert|repeat|instead|previous)\b/.test(t))
    )
      return light('The content is available. This turn mainly changes its presentation.', true)
  }
}

function briefExchange({ t, prior, n, task, amounts, work, repeat }) {
  if (
    n <= 20 &&
    !work &&
    !newWork.test(t) &&
    !task.quick &&
    !task.action &&
    !task.follow &&
    (/^(?:what do (?:we|you) call|what(?:'s| is) (?:the |another )?(?:term|word|name|synonym) for|(?:is|was|are) .{1,45} or .{1,45}(?:better|right|correct|more natural)|(?:is|was) (?:the|that|this) .{1,70} (?:right|correct|the (?:part|one|button|option)))\b/.test(
      t,
    ) ||
      (/^(?:is|was|are|were|does|do) (?:it |the |that |this )?.{1,55} (?:or|usually (?:ok|okay|fine)|the same (?:one|thing))\b/.test(
        t,
      ) &&
        !/\b(?:if|whether|because|unless|always|requires?|likely|prefer|evidence)\b/.test(t) &&
        amounts === 0) ||
      (prior &&
        /^(?:would|will|could|can) .{1,60} (?:help|fix|solve) (?:me|us|this|that|it)\b/.test(t) &&
        !/\b(?:if|when|unless|without|still|cause)\b/.test(t)))
  )
    return light('The question is a quick check or a request for a term.', repeat)
}

function wordingChange({ t, prior, n, parent, predicts, raw, repeat }) {
  if (
    n <= 23 &&
    raw.length < 245 &&
    !/\b(?:explain|solve|implement|all the|every|whole|entire|rework|redesign|several|options|compare|analysis|improve .+ (?:argument|code)|instead of .+ (?:plan|algorithm)|rewrite .+ story)\b/.test(
      t,
    )
  ) {
    const rewrite =
      /\b(?:sound|sounds|wording|say|tone|formal|nicer|warmer|friendlier|clearer|clear enough|polite|casual|rude|punchier|typo|label|caption|replace|rephrase|reword|rhymes?|translate|shorten|title)\b/.test(
        t,
      )
    const literal =
      /^(?:use .{1,60} (?:in place of|instead of|rather than) |(?:take out|delete|lose|drop|keep|remove|replace|swap)\s+(?:['"“‘]|the (?:word|comma|period|dot|phrase|question mark|exclamation|last line|emoji|hyphen))|(?:make|change|update|set) (?:the |that |its )?(?:names?|labels?|title|heading|text|error|message|greeting|intro)\b|(?:call|name|rename|label) (?:the|that|it|this) )/.test(
        raw,
      )
    const small =
      n <= 13 &&
      !/\b(?:if|until|also|and (?:add|explain|include|leave|keep)|instead of (?:using|doing)|design|automati\w*|every|all|more than|entire)\b/.test(
        t,
      )
    if (
      small &&
      ((!!prior &&
        /^(?:keep (?:the|that|this) .{0,26}(?:example|sentence|phrase|line|paragraph|heading|title|caption|quote|part)|add that |make (?:this|it|that) sound |say (?:instead|that) |use the word )/.test(
          t,
        )) ||
        /^["“][^"”]+["”] (?:sounds? |is )?(?:better|clearer|nicer|shorter) than ["“]/.test(raw) ||
        (/\b(?:a|one|1) (?:short )?(?:caption|title|subject line|heading)\b/.test(t) &&
          !/\b(?:write .+ (?:and|but)|multiple|alternatives?|list|examples?)\b/.test(t)))
    )
      return light('Only a short copy edit is needed.', !!prior && !/\b(?:new topic|unrelated)\b/.test(t))
    if (
      (literal && !!prior && n <= 14 && !newWork.test(t)) ||
      (n <= 16 &&
        !/\b(?:also|and (?:mention|add|include|explain|say|keep)|if)\b/.test(t) &&
        predicts('polish', 0.32) &&
        (rewrite || (prior && (prose.test(prior) || parent?.shortChange))) &&
        !newWork.test(t)) ||
      (rewrite &&
        /\b(?:one|1)[ -](?:line|sentence)|(?:how|what) would (?:i|you) say|(?:what|which) (?:words? )?rhymes?\b/.test(
          t,
        ))
    )
      return light(
        'This is a small wording change or language question.',
        repeat || (!!prior && (literal || parent?.shortChange)),
      )
    if (
      !newWork.test(t) &&
      !math.test(t) &&
      !/\b(?:if|would .+ (?:be|work|help)|when|unless|given|because|have to)\b/.test(t) &&
      !roles.test(t) &&
      !/\b(?:make|draft|write|give me|create|help|change|need|build|list|where can i|think about|should i|can i|more|problem|doesn't|error|failed|not working|wrong|different|cause)\b/.test(
        t,
      ) &&
      ((predicts('conversation', 0.34) && n <= 15) ||
        (predicts('recall', 0.38) && n <= 19) ||
        /^(?:what (?:do (?:you|we) call|is the (?:word|term|name) for)|is (?:it|that|this) .{1,40} or |(?:let's|shall we|would you like to) )/.test(
          t,
        ))
    )
      return light(
        'This looks like a brief exchange or a direct lookup.',
        repeat || (!!prior && roles.test(prior)),
      )
  }
}

function explanation({ t, prior, n, parent, task, attached, predicts }) {
  if (
    task.tier === 'light' &&
    n >= 8 &&
    !task.format &&
    !task.checkable &&
    !task.shortChange &&
    !task.quick &&
    (/\b(?:what (?:else )?should i (?:look|check|try|do)|keeps .{1,22}ing|fails? whenever|only works if)\b/.test(
      t,
    ) ||
      (prior &&
        parent?.tier === 'standard' &&
        !/\?|^(?:what|how|why|is|are|just|when|which|where|make|give|write|add|take|use|i mean|tell|turn|so|yes|also)\b/.test(
          t,
        ) &&
        /\b(?:but i|don'?t want|because|if i|and i want|and i need|i can'?t|i only|we still|we also|only when)\b/.test(
          t,
        )))
  )
    return normal('This adds detail to a situation that needs a practical solution.', !!prior)
  if (
    task.tier === 'light' &&
    !task.fieldLookup &&
    !task.quick &&
    !task.shortChange &&
    ((n >= 11 &&
      predicts('explain', 0.33) &&
      !/\bor\b/.test(t) &&
      !/\b(?:where|what button|spell|right|word|called)\b/.test(t)) ||
      (n >= 18 &&
        /\b(?:what (?:should i|can i|are the|do you)|how (?:can|have|would|do|does)|why)\b/.test(t) &&
        (/\b(?:and|even|with|while|because)\b/.test(t) || count(t, /\?/g) >= 2)))
  )
    return normal('This asks for an explanation or a practical suggestion.', attached)
}

export function refineEffort(task, { text, wording, previous, refers }) {
  if (
    task.social ||
    task.quick ||
    task.action ||
    task.repair ||
    task.confirmation ||
    task.codeBlock ||
    !wording ||
    text.length > 4800
  )
    return
  const t = wording
  const raw = text
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:please|just|now|can you|could you|would you|also|ok|okay)[, ]+)*/, '')
  const prior = requestBody((previous?.changes?.at(-1) || previous?.text || '').slice(0, 2600)).toLowerCase()
  const n = raw.split(' ').length
  const attached = !!prior && (refers || priorObject.test(t))
  let operation
  const predicts = (label, score, margin = 0.055) => {
    operation ??= operationPrediction(t.slice(0, 480))
    return operation.label === label && operation.score >= score && operation.margin >= margin
  }
  const links = count(
    t,
    /\b(?:is|was|are|were)\s+(?:the |a |an )?(?:[\w'-]+ ){1,3}(?:of|than|to|from|above|below|behind|ahead of|before|after)\s+[\w'-]+/g,
  )
  const input = {
    links,
    work: hardWork.test(t),
    repeat: attached,
    longReply: (previous?.replies?.findLast((r) => r.status === 'done')?.text?.length || 0) > 2000,
    t,
    raw,
    n,
    prior,
    task,
    attached,
    predicts,
    parent: previous?.profile,
    conditions: count(t, operators),
    amounts: quantityCount(t),
  }
  // Order matters. New dependencies take priority over short phrasing.
  // A small requested output alone cannot erase a proof or a hard problem.
  const complex = task.tier === 'deep' || input.work
  const records = fitWindow(input) || changedCalculation(input) || recordOrder(input) || suppliedField(input)
  if (task.fieldLookup && !records) return
  const estimate =
    records ||
    newCircumstances(input) ||
    structureChange(input) ||
    schedule(input) ||
    sharedState(input) ||
    analysisPlan(input) ||
    supplied(input, text) ||
    relations(input) ||
    (!complex &&
      (revisedProblem(input) ||
        directCalculation(input) ||
        boundedChoice(input) ||
        reusedMethod(input) ||
        runningTotal(input))) ||
    boundedOutput(input) ||
    classification(input) ||
    (!complex &&
      (explicitQuestion(input) ||
        reviewOrCompress(input) ||
        briefExchange(input) ||
        wordingChange(input) ||
        explanation(input)))
  if (!estimate) return
  // A short reply doesn't make a count over several groups a lookup.
  // The same person or object can occur in more than one group.
  if (estimate.tier === 'light' && task.quantifiedRelations && task.tier !== 'light') {
    task.shortChange = false
    task.workReason = 'Counting across groups may require checking which members are shared.'
    return refers
  }
  if (estimate.tier !== 'light') {
    task.shortChange = false
    if (records) task.fieldLookup = false
  }
  task.tier = estimate.tier
  task.workReason = estimate.why
  return estimate.related
}
