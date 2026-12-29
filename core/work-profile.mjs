import { readFileSync } from 'node:fs'
import { operationPrediction, semantic, workVector } from './semantic.mjs'
import { quantityCount, requestBody } from './effort.mjs'

// A second estimate for uncertain language. The fit sees only numeric
// features of the work, never file names, prompt IDs, datasets or a route
// target. It never receives any assistant response text.
const taskTypes = ['chat', 'writing', 'coding', 'math', 'analysis', 'research', 'tools', 'extraction']
const tiers = ['light', 'standard', 'deep']
const terms = (t) => t.match(/[\p{L}\p{N}]+/gu) || []
const hits = (t, re) => t.match(re)?.length || 0
const capped = (val, max) => Math.min(1, val / max)
const cues = [
  /^(?:who|when|where|which|what year|how (?:many|much|old|long))\b/,
  /^(?:what(?:'s| is)|define|what does .+ mean|what do you call)\b/,
  /^(?:is|are|am|do|does|did|was|were|have|has|can|could|should|would|will|isn't|doesn't|aren't|can't)\b/,
  /\b(?:how (?:do|does|did|would|can|could|should)|why|reasons?|causes?|effect[s]?|impact\w*)\b/,
  /\b(?:explain|elaborate|discuss|detail\w*|explanation|expound|describe|more (?:about|on)|examples?|walk me through)\b/,
  /\b(?:suggest\w*|recommend\w*|ideas?|advice|ways?|tips|options?|examples?|strateg\w*|considerations?)\b/,
  /\b(?:best|benefits?|challenges?|main|primary|key|steps?|stages?|advantages?|differences?|pros|cons)\b/,
  /\b(?:give|show|provide|list|tell|share)\b.{0,35}\b(?:few|some|more|several|different|additional|multiple|other)\b/,
  /\b(?:define|definition|word|meaning|mean|name|title|called|term|stands? for|synonym|antonym|refer\w* to)\b/,
  /\b(?:rewrite|reword|rephrase|restate|repeat|convert|translate|simpl\w*|adapt|summari[sz]e|shorten|condense|shorter|concise)\b/,
  /\b(?:table|list|bullets?|sentence|line|points?|style|tone|format|language|words?|uppercase|lowercase|spelling|grammar|order)\b/,
  /\b(?:turn|change|put|make|transform|convert)\b.{0,36}\b(?:this|the|your|it|that|these|same)\b/,
  /\b(?:write|generate|compose|develop|design|construct|invent|draft|create|implement|build|come up with)\b/,
  /\b(?:proof|prove|derive|generaliz\w*|counterexample|rigorous|arbitrary|justify|invariant\w*|asymptotic|optimi\w*)\b/,
  /\b(?:compare|analy[sz]e|consider|disadvantages?|advantages?|determine|contrast|evaluate|assess|investigate|trade.off\w*)\b/,
  /\b(?:if|assuming|given|suppose|scenario|rule|condition|factor\w*|influence|cause|whether|possible)\b/,
  /\b(?:earlier|previous\w*|above|last|your|you (?:said|gave|mention\w*|wrote)|suggested|initial|again|first|second|original)\b/,
  /\b(?:he|she|they|her|its|it|those|them|there|this|that|these|so|same)\b/,
  /\b(?:already|actually|but|instead|couldn't|that's|thought|mistake|incorrect|heard|true|wrong|sure|certain|double.check|misunderstood|really)\b/,
  /\b(?:first|only|next|another|also|last|other|earlier|etc|again|one more|same)\b/,
  /\b(?:i|me|my|i'm|i've|myself|our|us|we|i'd)\b/,
  /\b(?:would|should|prefer|feel|could|need|want|trying|think|seems?|wonder\w*)\b/,
  /\b(?:research|evidence|sources?|statistics|reliable|specific|data|verify|citations?|studies|history|historical|ethical|social|consequences?)\b/,
  /\b(?:pain|symptoms?|doctor|medicine|drug|treatment|health|danger|risk|legally|laws?|urgent|sick|safety|safe)\b/,
  /\b(?:fix|repair|check|debug|issue|trouble\w*|error|fails?|failing|problem|occurs?|doesn't work)\b/,
  /\b(?:cost|price|total|chance|how much|how many|left|times|years?|hours?|age|distance|rate|calculate|ratio|percent\w*|sum|amount|longer)\b/,
  /\b(?:number\w*|equation\w*|set|matrix|positive|integer|probability|combination\w*|statements?|variables?|equal|true or false)\b/,
  /\b(?:plan|timeline|schedule|people|organize|process|support|all|limit\w*|design|system|resources?|staff|customers?|team|budget)\b/,
  /\b(?:must|need to|cannot|can't|has to|have to|no less|at least|at most|before|after|while|without|even if|exactly|under|despite)\b/,
  /\b(?:program|software|function|algorithm|code|file|browser|computer|developer|api|interface|technology|programming|app|version)\b/,
  /\b(?:know|sure|okay|ok|thanks|thank|please|help|guess|right|good|like|sounds|nice|great)\b/,
  /\b(?:remember|aforementioned|recall|repeat|remind|already|forgot|mention\w*|said|earlier|spoke|talked|asked)\b/,
  /\b(?:brief|quick|short|one|single|just|only|straightforward|simple|basic|few words|sentence|phrase|concise)\b/,
  /\b(?:each|every|different|multiple|two|three|four|several|all|various|many|set of)\b/,
  /\b(?:more|less|longer|bigger|smaller|fewer|larger|increase|decrease|add|include|remove|plus|minus|twice|double|half|divided|remaining)\b/,
  /\b(?:latest|today|current|nowadays|recent\w*|live|current\w*|real.world|real.time|updated)\b/,
  /\b(?:role|act as|pretend|from now on|when i|whenever|respond|you are|i(?:'ll| will)|each time|give you)\b/,
]
const markers =
  /\b(?:if|and|when|every|each|but|or|with|only|without|except|while|because|unless|before|after|different|then|also|once|as well|provided|including|despite|requires?|depends?)\b/g
function counts(t, words) {
  return [
    Math.log1p(words.length) * 0.38,
    Math.log1p(t.length) * 0.3,
    capped(hits(t, /[.!?]+(?: |$)/g), 4),
    capped(hits(t, /\?/g), 3),
    capped(hits(t, /[:,;]/g), 4),
    capped(hits(t, /\d+(?:\.\d+)?/g), 5),
    capped(hits(t, /[=+\u2212*\/^%<>]/g), 4),
    capped(hits(t, markers), 5),
    capped(words.filter((w) => w.length >= 9).length, 5),
    capped(new Set(words).size, 30),
    +(words.length < 6),
    +(words.length > 30),
    +(words.length > 60),
  ]
}
export function workProfile(task, text, previous) {
  const raw = requestBody(text).slice(0, 1600)
  const t = raw.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ')
  const prior = requestBody((previous?.changes?.at(-1) || previous?.text || '').slice(0, 1600)).toLowerCase()
  const words = terms(t)
  const last = terms(prior)
  const shared = new Set(last.filter((w) => w.length > 3))
  const v = workVector(t),
    before = prior ? workVector(prior) : new Float32Array(v.length)
  let cos = 0
  for (let k = 0; k < v.length; k++) cos += v[k] * before[k]
  const scores = semantic(t).scores
  const operation = operationPrediction(t.slice(0, 480))
  const flags = [
    ...tiers.map((k) => +(task.tier === k)),
    ...taskTypes.map((k) => +(task.domain === k)),
    ...[
      'quick',
      'social',
      'checkable',
      'format',
      'shortChange',
      'contextual',
      'follow',
      'refers',
      'quantifiedRelations',
      'fieldLookup',
      'compactWork',
      'codeBlock',
      'workReason',
    ].map((k) => +!!task[k]),
    +!!prior,
    +!!previous?.profile?.shortChange,
    +!!previous?.profile?.checkable,
    cos,
    capped(words.filter((w) => shared.has(w)).length, 6),
    Math.min(2, words.length / (last.length + 1)) * 0.5,
    capped(hits(raw, /\b[A-Z][a-z]+\b/g), 4),
    +raw.includes('\n'),
    ...counts(t, words),
    ...counts(prior, last),
    ...cues.map((r) => +r.test(t)),
    ...cues.map((r) => +r.test(prior)),
    ...Object.values(scores),
    ...Object.values(operation.scores),
    operation.score,
    operation.margin,
    operation.similarity,
    ...dialogueSignals(t, prior),
  ]
  const context = scope(t, prior, words.length)
  flags.push(...Object.values(context).map((x) => Number(x) || 0))
  return { flags, context, n: words.length }
}

// Features describe the operation and its scope. Word counts and subject
// names alone are weak clues, particularly in a thread of short questions.
const open = [
  /\b(?:causes?|origins?|consequences?|impacts?|effects?|implications?|significance|factors?|affect\w*|influence\w*|trends?|relationship|reasons?|challenges?|advantages?|benefits?|disadvantages?|risks?|limitations?|drawbacks?|future|pros and cons|importance|theory|role|functioning|principles?|process|opinion|history|achievements?|issues?)\b/,
  /\b(?:different|major|primary|main|key|important|biggest|potential|current|recent|underlying|various|some|common|possible|typical|specific|popular|effective|successful|latest|best|several|most)\b(?: [a-z-]+){1,3}s\b/,
  /\b(?:tell me (?:more |a bit )?about|talk about|explain|describe|teach|expand|elaborate|recommendations?|recommend|tell us more|find out more|learn (?:more )?about|in depth|in more detail|give me (?:some|a few)|list (?:some|a few)|suggest\w*|ideas? (?:for|on)|advice (?:for|on))\b/,
  /\b(?:why|how (?:does|did|do|is|can|would|could|should|have|are|might|will|may|come)|what (?:happens|causes?|led|makes?|contributes?|brought|triggered|determines?|drives?|would happen|other|else|are some)|in what way\w*|(?:effect|impact) of|what's being done|what can be done)\b/,
  /\b(?:how (?:do|can|should|would|could) (?:i|we|one|someone|you)|recommend\w*|suggest\w*|i need|i want|i'm (?:planning|hoping|considering|trying|looking)|ways? to|tips|advise|advice|approach|strategy|method\w*|reasons? for)\b/,
  /\b(?:how (?:to|do i|can i|would i|can we)|steps? (?:for|to|in)|easy way to|guide|walk me through|help me)\b/,
  /\b(?:write|outline|create|draw|plan|build|invent|compose|draft|prepare|demonstrate|explain|give|describe|generate)\b.{0,42}\b(?:paragraph|dialogue|proposal|plan|detailed|story|speech|narrative|examples?|essay|experiment|report|tutorial|analogy|metaphor|explanation|strategy|overview|solution|summary|alternative\w*|reasoning|guide|argument|code|review|poem|letter|email)\b/,
  /\b(?:elaborate|more detail\w*|expand|technical detail\w*|comprehensive|in depth|further|go deeper|full version|step by step|walk me through|provide details?|more specific|with examples|explain why|justify|in detail)\b/,
  /\b(?:specific\w*|detailed|information|complex|technical|beginner|specialized|recommended|potential|scientific|economic|psychological|historical|practical|environmental|real.world|in practice|principle behind|effective\w*)\b/,
  /\b(?:how|why|what)\b.{0,70}\b(?:work\w*|lead\w*|contribut\w*|cause\w*|happen\w*|affect\w*|influence\w*|apply|prevent\w*|differ\w*|change\w*|relate\w*|support\w*|improv\w*|compare\w*)\b/,
]
const brief = [
  /\b(?:(?:say|do|explain|describe|express|put) (?:the same|that|it|this|those|all of (?:it|that)) (?:again|in|more|as|using|with|like|without)|rephras\w*|reword\w*|restat\w*|restructur\w*|reformulat\w*|rearrang\w*|shorten\w*|condens\w*|distill\w*|reorder\w*|simplif\w*|summari[sz]\w*|reformat\w*|rewrite|retell|shorter|briefer|more concise|simpler|less formal|more casual)\b/,
  /\b(?:simple terms|plain (?:english|language)|everyday language|easier to understand|different way|key points|bullet\w*|one.sentence|one.liner|single phrase|one.word|only the|briefly|in a sentence|in a few words|just (?:the|give|tell|say)|headline|convert|translated?|table|as a list|concise\w*|more briefly)\b/,
  /\b(?:your|the|that|this|above|previous) (?:last |previous |first |earlier )?(?:response|answer|explanation|summary|information|idea|reply|paragraph|message|text|list|content|point|version|description|sentence|wording)\b/,
  /\b(?:another way|for (?:a |the )?beginner|(?:so|as) (?:an?|if|though) |teenager|child|kid|younger|grade|age of|more understandable|style of|voice of|casual|simpler|layman|new to)\b/,
  /^(?:(?:so|and|also|then|but|now|actually|okay|ok|wait|well|right|thanks|yes|no)[ ,.]+)+(?:what about|how about|what|when|who|is|will|does|how|where|would|are|did|can|could|do)\b/,
  /\b(?:when (?:was|did|is|were)|who (?:was|is|has|are|made|painted|wrote|invented|won|founded|created|composed|discovered|designed|built|plays?|played)|where (?:is|was|did|are|can i)|what(?:'s| is) (?:a |an |the (?:name|capital|largest|highest|tallest|longest|first|most |color|year|date|symbol|currency|size|meaning|definition|term|primary (?:function|purpose)|function of))|what (?:year|date|time|color|country|city|language)|how (?:old|large|big|fast|tall|deep|heavy|long|far|high) (?:was|is|are|can|does|did))\b/,
  /^(?:what(?:'s| is) (?:it|that|this|the [\w -]+) (?:called|for)|what do (?:we|you) call|how many|who\b|where\b|when\b|which \w+ (?:is|was|has|did))\b/,
  /^(?:what|how) about (?:an? |the |my |your |that |those |doing )?[\w'-]+(?: [\w'-]+){0,4}[?.!]*$/,
  /^(?:[\w'-]+[ ,]+){0,3}(?:sure|ok|okay|yes|yeah|no|glad|thanks|thank you|great|fine|right|correct|agree|that sounds|nice|cool|i see|i think|i have|i am|i'm|i've|indeed|well|not really|actually|it was|it is|it's|it has|my)\b/,
  /\b(?:i|we|my|our|you|i've|i'd|i'll|i'm|that's|it's|myself)\b/,
  /^(?:[a-z0-9]+[ -]){0,5}[a-z0-9]+[!.]?$/,
  /\b(?:also|just|now|then|next|still|another|again|back|correct|same|later|new|change|instead|before|after)\b/,
  /\b(?:left|remain\w*|more than|less than|how many|older|younger|total|equal\w*|what is the (?:value|result)|cost|per|times|twice|sum|price|combined|difference)\b/,
  /^(?:i|he|she|they|the|if|now|then|there|my|we|a|suppose|an?)\b.*(?:where|what|how many|which|when|does|is|will)\b/,
  /\b(?:still|now|where|then|left|last|placed|put|took|gave|told|moved|return\w*|after|before|add\w*|more|less|first|second|third|another|also|rememb\w*|initial|new|closer|further|remain\w*)\b/,
]
const stakes = [
  /\b(?:medicine|medic\w+|treat\w*|diagnos\w*|symptom\w*|hurt\w*|dosage|dose\w*|side effects?|prescri\w*|pill\w*|illness|therap\w*|headache\w*|fever|allerg\w+|severe|chest|pain|dizz\w*|pregnan\w*|swollen|breathing|antibiotic\w*|surgery|mental health|doctor\w*)\b/,
  /\b(?:legal\w*|(?:human|civil|property|my|our) rights|lawyers?|sue|liable|rent\w*|lease|tenant|eviction|contracts?|laws?|landlord|court|harassment|regulations?)\b/,
  /\b(?:invest\w*|stocks?|bonds?|crypto\w*|financial|retire\w*|savings?|debt|portfolio|mortgage|loan|taxes|etfs?)\b/,
  /\b(?:what (?:should|can)|how (?:much|can|do|should)|best|most effective|safe|safety|okay|legal\w*|recommend\w*|me|my|i|our|we|i'm|i've|unsure|i'll|help|advice|should|need|considering|recently)\b/,
]
function dialogueSignals(t, p) {
  const hit = (list, s) => list.map((re) => +re.test(s))
  const intent = hit(open, t),
    direct = hit(brief, t)
  const personal = hit(stakes, t),
    priorRisk = hit(stakes, p)
  const any = (a) => +a.some(Boolean)
  const q = t.includes('?')
  const oldContext = !!p
  const request =
    /^(?:(?:could|would|can|will) (?:you|u) |please |help me |now |let's )?(?:give|tell|show|take|do|write|put|make|create|design|need|provide|suggest|draft|help|work|generate|provide|explain|restate|say|rephrase|tell|list|check|find|implement|compare|estimate|fix|outline|build|recommend|consider|solve|determine|discuss|prove|evaluate|analyze|assess|turn|draw|calculate|share|change|set|convert|plan|prepare|describe)\b/.test(
      t,
    )
  const narrative =
    !q &&
    !request &&
    !/^(?:who|why|when|where|how|what|which|can you|could you|please|tell me|do you|would you|i need|i want|is there|is it|are you|does)\b/.test(
      t,
    )
  const follow = oldContext && (direct[0] || direct[1] || direct[2] || direct[3])
  const words = terms(t).length
  return [
    ...intent,
    ...direct,
    ...personal,
    ...priorRisk,
    ...hit(open, p),
    ...hit(brief.slice(0, 5), p),
    +request,
    +narrative,
    +follow,
    any(intent.slice(0, 6)),
    any(direct.slice(0, 4)),
    +(narrative && words < 20),
    +(narrative && oldContext),
    +(narrative && direct[9] && !intent[4]),
    +(q && words <= 10),
    +(q && words > 18),
    +(oldContext && any(direct.slice(0, 4)) && !intent[7]),
    +(oldContext && any(intent) && !follow),
    +(oldContext && !request && any(hit(open, p)) && terms(t).length <= 8),
    +(!oldContext && any(intent) && !any(direct.slice(0, 4))),
    +(direct[5] && !intent[0] && !intent[3]),
    +(oldContext && any(direct.slice(12)) && !any(intent) && !request),
    +(any(personal.slice(0, 3)) && personal[3]),
    +(any(priorRisk.slice(0, 3)) && personal[3]),
    +(any([...personal.slice(0, 3), ...priorRisk.slice(0, 3)]) && (narrative || q)),
    capped(
      intent.reduce((a, b) => a + b),
      4,
    ),
    capped(
      direct.reduce((a, b) => a + b),
      4,
    ),
  ]
}

// Estimate where the conversational prediction is informative. A vague
// statement of progress is different from a new requirement for a job.
function scope(t, prior, n) {
  const q =
    /\?|^(?:who|what|why|where|which|how|is|are|can|when|will|would|does|do|should|could|may|tell me)\b/.test(
      t,
    )
  const contacts = /\b(?:the|my|your|his|her|someone|they|i|we|i'm|i've|i'd)\b/
  const changed =
    /\b(?:also|if|then|suppose|assum\w*|new|what about|how about|after|instead|anymore|still|now|before|last|any other|adding|afterwards)\b/.test(
      t,
    )
  const craft =
    /\b(?:draft|craft|write|design|make|rework|edit|fix|sketch|implement|rebuild|build|solve|derive|justify|demonstrate|code|script|generate|compose|give me|return|list|output|identify|schedule|develop|test|create|extract|figure out|calculate|review|show me|offer|plan|design|prove)\b/.test(
      t,
    )
  const challenge =
    /\b(?:hardest|proof|prove|theorem|necessary and sufficient|counterexample|asymptotic|constraint\w*|regression|algorithm|optim\w+|concurren\w*|causal|rollback|adversarial|verify|new rules?|equations?|find all|edge cases?|criterion|trade.off\w*|uncertain\w*|methodology|empirical|availability|deployment|simulate|theory of|specific evidence|deriv\w+|conflict\w*|robust|distributed|several constraints)\b/.test(
      t,
    )
  const numbers = hits(t, /\d+(?:\.\d+)?/g)
  const operator = /[<>^=]|\\(?:frac|int|sqrt|sin|log|sum|lim)\b/.test(t)
  const instructions =
    /\b(?:reply|respond|answer|give|return|output|print|say|show)\b.{0,30}\b(?:exactly|with|only|just|nothing|no other|in (?:one|a|two)|no explanation|as (?:a )?json)\b/.test(
      t,
    )
  const source =
    /\b(?:that|them|above|previous|simpl\w*|the same|instead|those|your|it|this|response|answer|explanation|idea|information|details?|earlier)\b/.test(
      t,
    )
  const form =
    prior &&
    source &&
    (brief[0].test(t) || brief[1].test(t) || brief[3].test(t)) &&
    !/\b(?:include|add|analyze|solution|prove|opinion|justification|alternative|entire (?:book|essay)|different (?:idea|opinion)|also (?:explain|tell|provide)|expand|more (?:details?|examples?)|detailed|elaborate|arguments?|sources?|code|implement|feedback|verify|fact.check)\b/.test(
      t,
    )
  const openQuestion =
    open[0].test(t) ||
    open[1].test(t) ||
    open[2].test(t) ||
    open[7].test(t) ||
    open[8].test(t) ||
    open[9].test(t)
  const concise = brief[5].test(t) || brief[6].test(t) || brief[7].test(t)
  const recall =
    /\b(?:what (?:was|is|were|are) .{0,46}(?:i|you|we|he|she|they) (?:asked|used|said|saw|talked|told|gave|discussed|recommended)|do you remember|what did (?:you|i|we|he|she|they)|earlier question|what did .+ say|name of|who (?:was|is) the|location of|where (?:are|is|will|did|was) (?:it|the|my|he|she|they)|what color)\b/.test(
      t,
    )
  const ongoing =
    !!prior &&
    /\b(?:each|every|whenever|i (?:will|give)|from now on|for the rest|you should|i'll (?:provide|give|name|tell|send))\b/.test(
      prior,
    )
  const statement =
    !q &&
    !craft &&
    !/\b(?:also|must|has to|should|cannot|can't|need|only|but i|if|deadline|require\w*|except|before|restrictions?|conditions?|monthly|users?|hours?|do not|never|instead|keep|remove|use|show|take|put|turn|name|replace|change|call|move|set|add|try|check|give|tell|submit|send)\b/.test(
      t,
    )
  const state = (prior || contacts.test(t)) && statement && n < 40 && !ongoing && numbers <= 1
  const routine =
    !operator &&
    !challenge &&
    n < 60 &&
    !craft &&
    (recall ||
      (changed &&
        q &&
        /\b(?:still|now|new|any|same|again|what about|how about|then|where|how many|is it|will it|would it)\b/.test(
          t,
        ) &&
        hits(t, markers) <= 3 &&
        !openQuestion) ||
      (q &&
        /\b(?:how (?:many|much|old)|left|more than|difference|remaining|sum|altogether|minus)\b/.test(t) &&
        numbers >= 1 &&
        numbers <= 3 &&
        !/\b(?:both|average|sets?|ratio|minimum|maxim\w+|arrange|sequences?|ways|possible|probability|percent|interest|rates?)\b/.test(
          t,
        )))
  const medical = stakes[0],
    legal = stakes[1],
    money = stakes[2]
  const personal =
    /\b(?:i|my|me|our|we|i'm|i've|i'd|friend|family|safe|should|treatment|dose|dosage|recommend\w*|medicines?|symptoms?)\b/
  const decision =
    /\b(?:should|recommend\w*|what['s]* (?:is the )?best|effective|what (?:can|do)|how (?:do|can|much)|legal\w*|safe|risks?|advice|remedies|dose|dosage|treatment|pain|experienc\w*|suffer\w*|symptoms?|side effects?)\b/
  const personalCase = personal.test(t) && decision.test(t)
  const risk =
    (((medical.test(t) || legal.test(t) || money.test(t)) && personalCase) ||
      (prior &&
        (medical.test(prior) || legal.test(prior) || money.test(prior)) &&
        personal.test(prior) &&
        (personalCase || /^(?:yes|no|they|i|should|are you sure|is that|can (?:they|i)|but)\b/.test(t)))) &&
    !/\b(?:fictional|story|creative|novel|translate|poem|extract|summari[sz]e|list (?:some|three|four)|draft|rewrite|sentence|example of|training data|algorithm|typo|grammar)\b/.test(
      t,
    )
  return {
    q,
    craft,
    challenge,
    numbers,
    operator,
    instructions,
    form,
    openQuestion,
    concise,
    recall,
    ongoing,
    state,
    routine,
    risk,
    changed,
  }
}

let weights
// Read the adjacent-turn model only if the individual estimate is close.
function stayVote({ flags }) {
  let same = 0
  for (let node of weights.continuity) {
    while (Array.isArray(node)) node = node[Math.fround(flags[node[0]]) <= node[1] ? 2 : 3]
    same += node
  }
  return same / weights.continuity.length
}

// The model is a compact tree array. Each branch contains feature index,
// cut, left and right. A leaf holds class proportions. Training used float32.
export function workloadVotes({ flags }) {
  weights ??= JSON.parse(readFileSync(new URL('work-model.json', import.meta.url), 'utf8'))
  if (flags.length !== weights.flags || weights.version !== 1)
    throw new Error('Unexpected workload feature schema.')
  let light = 0,
    standard = 0
  for (const root of weights.forest) {
    let node = root
    while (node.length === 4) node = node[Math.fround(flags[node[0]]) <= node[1] ? 2 : 3]
    light += node[0]
    standard += node[1]
  }
  light /= weights.forest.length
  standard /= weights.forest.length
  return { light, standard, deep: 1 - light - standard }
}

// Long messages often introduce a topic before specifying a small request.
// Check the actual deliverable before accepting a broad topical prediction.
function refineDiscussion(task, t, previous, firstTier) {
  if (task.quick || task.assignment || task.assignmentInput || t.length > 1800) return
  const words = terms(t).length
  const involved =
    /\b(?:multi[- ]?step|prove|proof|rigorous|analy[sz]is|comparative|investigate|expert|architecture|architect|algorithm|dependencies|research|evidence|simulation|reconcil\w+|optimi[sz]\w*|implement|verify|evaluate|audit|strategy|counter\w*example|trade.off\w*|risks?|constraints?|scenarios?|solve|integrat\w*|equations?|cases|debug|complex|safety|diagnos\w*|symptoms?|threats?|contract|regulations?|urgent|conflict|production|database|computer code|source code|schedules?|budgets?|deadlines?|allocate|distribute|precise\w*)\b/
  const framing =
    /\b(?:throughout|for (?:the |this |our )?(?:(?:entirety|duration|rest|remainder|whole) of )?(?:(?:this|the|our|entire|whole) ){0,2}(?:chat|session|conversation|discussion|interaction)|from now on|(?:in |for )?(?:all|every|each) (?:your |of your )?(?:replies|reply|responses?|answers?|messages?)|when(?:ever)? (?:i|you) (?:ask|answer|reply|respond))\b/.test(
      t,
    )
  const instruction =
    /\b(?:respond|address me|refer to|adopt|please|rephrase|answer|refrain|do not|don't|avoid|always|never|speak|before answering|want you to|make sure|follow|must)\b/.test(
      t,
    )
  const job =
    /\b(?:write (?:me )?(?:an?|the|my)|draft (?:me )?(?:an?|the|my)|first question|help me (?:with|to)|give me (?:a|an|the|your|some)|recommend (?:a|an|the|me|some)|explain (?:a|an|this|the|why)|tell me (?:about|how)|start (?:by|with)|let'?s (?:start|begin)|what (?:is|can|should|are|will|would|do|did)|how (?:should|do|can|would)|who (?:was|is)|why (?:is|are)|provide (?:a |an |me |the )|build (?:a|an|me)|create (?:a|an|me)|calculate)\b/.test(
      t,
    )
  // A standing style request can end in a question ("can you do that?").
  // A question about a topic alongside it is work to do now.
  const preferenceOnly =
    !t.includes('?') ||
    ((t.match(/\?/g) || []).length === 1 &&
      (/\b(?:understand(?: (?:this|that|the) (?:rule|request|instruction))?|got it|agree|clear|do (?:that|this)|make sense|is that (?:ok|fine|alright)|does that work|do you accept)\?[.! ]*$/.test(
        t,
      ) ||
        /\b(?:can|could|will|would) you (?:please )?(?:use|speak|address|keep|refer to|include|begin|end|rephrase|avoid|answer|respond)\b[^?]*\?[.! ]*$/.test(
          t,
        )))
  if (
    !previous &&
    framing &&
    instruction &&
    !job &&
    preferenceOnly &&
    (!involved.test(t) ||
      (/\b(?:my questions|your (?:answers|responses)|reply|respond)\b/.test(t) && words < 45)) &&
    !/\b(?:now (?:write|do|give|explain|list|show|tell)|first(?=[:,])|solve|summari[sz]e|design|implement|use (?:this|the following)|look up|generate|develop|translate (?:this|the following)|answer (?:this|the following))\b/.test(
      t,
    ) &&
    words < 140
  ) {
    task.tier = 'light'
    task.workReason = 'This sets preferences for later replies. Only an acknowledgment is needed now.'
    return
  }
  if (task.checkable || task.domain === 'tools' || task.domain === 'math') return
  const revision =
    /\b(?:draft|version|edits?|revise|revision|tone|article|paragraph|email|letter|memo|text|newsletter|announcement|script|copy|wording|proposal|presentation|pitch|outline|speech|sections?|introduction|conclusion|greeting|disclaimer|invitation|rephrase|rewrite|proofread)\b/
  const revise =
    previous && (revision.test(t) || revision.test(previous.text?.slice(0, 600).toLowerCase() || ''))
  const prior = previous?.profile
  if (
    task.tier === 'deep' &&
    !involved.test(t) &&
    words < 150 &&
    !/\b(?:exactly|at least|every|strict|each of|follow all|must|comprehensive|step[- ]by[- ]step|all of the|develop|reviewers?|challenge|testing|test cases?|marketing experiment|measure|security|pilot|hypothes\w*|completion|versus|evidence|judge|performance|instructions?|technical|data|compare|requirement\w*|campaign|create a plan|medical|emergency|legal|money|exercise|invest\w*)\b/.test(
      t,
    ) &&
    ((revision.test(t) &&
      /\b(?:article|memo|invitation|letter|email|newsletter|announcement|short story|pitch|speech|paragraph)\b/.test(
        t,
      )) ||
      (revise &&
        prior?.domain === 'writing' &&
        /\b(?:add|include|insert|extend|shorter|replace|remove|take out|lengthen|change|update|rework|expand|touch up|omit)\b/.test(
          t,
        )))
  ) {
    task.tier = 'standard'
    task.workReason = 'This is a writing request with a specific deliverable.'
    return
  }
  if (
    task.tier === 'standard' &&
    previous &&
    words < 65 &&
    revise &&
    !involved.test(t) &&
    !/\b(?:also|explain|why|ideas?|what do you think|based on|while|include|complete|substantial|additional|keep (?:all|every)|following|develop|plan|write|draft a|more (?:details|depth)|couple|options?|propose|new|titles?|compare|examples?|add|editing|incorporate|each|every|metaphors?|simil\w*|audience|several|generate|rethink)\b/.test(
      t,
    )
  ) {
    const undo =
      /\b(?:revert|restore|undo|go back to|bring back|return to|use (?:your |the )?(?:first|original|earlier|last|previous) (?:draft|version|one)|before (?:the |those |we |making |you )*(?:last )?(?:edits?|changes?|tone|revised))\b/.test(
        t,
      )
    const edit =
      words < 34 &&
      /\b(?:replace|remove|take out|delete|cut|omit|rename|swap|drop)\b/.test(t) &&
      /\b(?:word|phrase|heading|name|sentence|line|date|first|final|last|second|title|spelling|bullet|greeting|closing|mention of|reference to)\b/.test(
        t,
      )
    if (undo || edit) {
      task.tier = 'light'
      task.shortChange = true
      task.refers = true
      task.workReason = undo
        ? 'This restores previous wording.'
        : 'This asks for a limited change to existing text.'
      return
    }
  }
  if (task.tier !== 'light' || task.shortChange || task.format) return
  const comparison =
    /\b(?:compare|contrast|pros (?:or|and) cons|differences? between|trade.?offs?|which (?:\w+ )?(?:would|should) (?:i|we)|what (?:do|would) you (?:think|recommend)|which .{1,70} (?:is|would be|works?) (?:better|best|more|cheaper))\b/.test(
      t,
    )
  const advice =
    words >= 9 &&
    /\b(?:for me|my|i (?:am|have|can|want|need|would)|i'm|i've|we (?:are|can|have)|our)\b/.test(t) &&
    /\b(?:best|cheapest|second cheapest|most (?:effective|appropriate|practical|suitable)|tailor\w*|given (?:the|my|our|this)|should i|how can i|where can i|recommend\w*|options?|suggestions?|want to know more|interested in learning|like to know more)\b/.test(
      t,
    )
  if (
    (comparison || advice) &&
    (firstTier === 'standard' || words >= 12) &&
    !/\b(?:in a sentence|one sentence|one word|nothing else|just the|word (?:mean|compare)|(?:which|what) (?:one|settings?|buttons?|key)|screen|click|tap|wear|spelled|what do you call|stands? for|meaning of|yes or no|define|spell|translate|shorten|previously|already|what (?:did|was|were)|again|what is (?:your|my) (?:favorite|favourite))\b/.test(
      t,
    )
  ) {
    task.tier = 'standard'
    task.workReason = 'A comparison or a recommendation tailored to this situation calls for judgment.'
  }
}

export function calibrateDialogue(task, text, previous) {
  if (task.social || task.action || task.repair || task.fieldLookup || task.codeBlock || text.length > 2200)
    return
  const initial = task.tier
  estimateDialogue(task, text, previous)
  refineDiscussion(
    task,
    requestBody(text).toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' '),
    previous,
    initial,
  )
}
function estimateDialogue(task, text, previous) {
  const body = requestBody(text).toLowerCase().replace(/[’‘]/g, "'")
  if (standingAssignment(task, body, previous) || task.quick) return
  const t = body.replace(/\s+/g, ' ')
  if (
    previous &&
    task.tier !== 'deep' &&
    !task.checkable &&
    /\b(?:rework|write|rewrite|express|present|turn|change|convert|summari[sz]e|rephrase|reformulate|reshape|transform|restructure|adapt|create|format|say|explain)\b/.test(
      t,
    ) &&
    /\b(?:metaphors?|analog(?:y|ies)|dialog(?:ue)?s?|interviews?|story|narrative|debate|sketch|screenplay|speech|presentation|commentator|verse|rhyme|poem|parody|editorial|comic|monologue|as (?:though|if) you|sound like|in the (?:style|voice|character) of|(?:to|for) (?:convince|persuade|an audience|readers)|from the (?:viewpoint|perspective)|rearrange .+ (?:importance|sequence|priority))\b/.test(
      t,
    ) &&
    !/\b(?:typo|spell(?:ing)?|capitalize|correct|fix|only the|just the|shorter|shorten|remove|delete|word count|title|one (?:line|sentence)|translate|word for word|simplify (?:that|it|the|your)|(?:the|that|this) (?:same )?(?:speech|dialog(?:ue)?|poem|story|metaphor|analogy|presentation) (?:as|into|to|using|with))\b/.test(
      t,
    )
  ) {
    task.tier = 'standard'
    task.shortChange = false
    task.workReason = 'A different audience, genre or voice calls for fresh writing.'
    return
  }
  const before = requestBody((previous?.changes?.at(-1) || previous?.text || '').slice(0, 1100))
    .toLowerCase()
    .replace(/[’‘]/g, "'")
  const previousLevel = previous?.profile?.tier
  if (
    previous &&
    task.tier === 'light' &&
    !task.checkable &&
    !task.shortChange &&
    !previous.profile?.social &&
    !previous.profile?.quick &&
    t.length < 180 &&
    !/\?|\b(?:only|just|last|first|the (?:other|same)|number|words?|lines?|titles?|sentences?|short|brief|change|shorter|fewer|less|top[s]?|no more|instead|again|how|make|remove|run)\b|\d/.test(
      t,
    ) &&
    /^(?:i(?:'m| am) (?:talking|thinking|asking|speaking|referring)|i (?:mean|meant)|it(?:'s| is| was) (?:about|related to)|specifically|the )\b/.test(
      t,
    ) &&
    /\b(?:analysis|advice|article|report|research|recommendations?|news|explanation|review|identify|suggest|latest)\b/.test(
      before,
    )
  ) {
    task.tier = 'standard'
    task.workReason = 'This supplies a missing detail for the earlier request.'
    task.refers = true
    return
  }
  if (
    previousLevel === 'standard' &&
    task.tier !== 'deep' &&
    !task.checkable &&
    !task.shortChange &&
    (!task.workReason ||
      (task.tier === 'light' &&
        !task.format &&
        /^(?:i |we |my |our )/.test(t) &&
        /\b(?:advice|selecting|deciding|choosing|suggestions?|recommendations?|advis\w+)\b/.test(before))) &&
    !/\b(?:how many|instead|now|again|changed?|number|value|calculate|summari[sz]e|brief|word|translate|short|confirm|correct|right|what is)\b|\d/.test(
      t,
    ) &&
    t.length < 135 &&
    ((/^(?:and |but |also |then )?(?:what|how) about\b/.test(t) &&
      /\b(?:explain|describe|tell me about|effects|benefits|impact|history|advantages|principles|causes|factors|differences)\b/.test(
        before,
      )) ||
      (/^(?:i |i'm|i've|we |my |our |it's|it is|the |yes\b|no\b)/.test(t) &&
        !t.includes('?') &&
        /\b(?:advice|suggest\w*|recommend\w*|choos\w*|select\w*|decid\w*|problem|need to|i want to|what should|what could|trouble\w*)\b/.test(
          before,
        )))
  ) {
    task.tier = 'standard'
    task.workReason = 'This continues the earlier request for an explanation or advice.'
    task.refers = true
    return
  }
  // The dialogue estimate shouldn't turn demanding transformations,
  // technical problem solving, or an explicit output contract into chat.
  if (
    task.workReason ||
    /^(?:copy|move|install|scan|open|extract|merge|organize|combine|edit|sort|rename|run|launch|filter|delete|read|find|check|show|create|pull|fetch|download)\b.{0,100}\b(?:files?|pdfs?|photos?|pictures?|latest|version|app|copies|copies of|folders?|docs?|documents?|requests?|system|tabs?|project|website|terminal|browser|page|emails?)\b/.test(
      t,
    ) ||
    /\b(?:i (?:actually )?meant|better|easier|faster|preferable|which .{1,40} (?:more|should)|no (?:explanation|explain)|don'?t explain)\b/.test(
      t,
    ) ||
    (/^explain\b/.test(t) &&
      !previous &&
      !/\b(?:what a|the (?:word|term)|in one (?:word|sentence|line))\b/.test(t)) ||
    (task.checkable && task.tier !== 'light') ||
    /\b(?:programming|python|sql|javascript|html|css|typescript|code|regex|algorithm|shell|equations?|probability|polynomial|inequality|remainder|algebra|geometry|trigonomet\w*|derivative|integrals?|metaphor|rhymes?|poem|poetry|limerick|sonnet|simile|blog|story|pitch|spell(?:ing)?|what (?:do|would) you think|medians?|standard deviation|percentiles?|(?:each|every) (?:line|sentence|word|paragraph)|express .+ in)\b/i.test(
      text,
    ) ||
    /\d\s*[+*^\/]\s*\d/.test(text)
  )
    return
  const row = workProfile(task, text, previous)
  const {
    q,
    craft,
    challenge,
    numbers,
    operator,
    instructions,
    form,
    openQuestion,
    concise,
    recall,
    ongoing,
    state,
    routine,
    risk,
  } = row.context
  if (challenge || instructions || operator || numbers > 5 || row.n > 55) return
  if (
    task.tier === 'standard' &&
    // Keep the learned features stable, but treat spelled-out quantities
    // the same as digits when deciding whether to trust a cheaper estimate.
    (numbers >= 3 ||
      quantityCount(t) >= 3 ||
      (previous?.profile?.tier === 'deep' && !q) ||
      /\b(?:haiku|lyrics?|playwright|analogy|column|presenter|debate|comedian|drama|professional tone|embed|adjustments|handoff|hand.off|specifications?|constraints?|requirements?|schedules?|students|customers|audience|read (?:out )?loud|say (?:out )?loud|explain .{0,40} like i|when signing|sign up|deadline|minutes?|min|meeting|approval|assignment)\b/.test(
        t,
      ))
  )
    return
  const { light, standard, deep } = workloadVotes(row)
  const action = phrasing(t, previous, row.context, row.n)
  let tier = task.tier
  if (risk && deep >= 0.25 && !craft && !form) tier = 'deep'
  else if (tier !== 'deep') {
    if (action === 'synthesis' && standard > 0.28) tier = 'standard'
    else if (action && light > 0.24 && deep < 0.2) tier = 'light'
    else if (
      tier === 'standard' &&
      (form || recall || routine || (q && concise) || (state && !ongoing)) &&
      light - standard > 0.035
    )
      tier = 'light'
    else if (
      tier === 'light' &&
      !task.shortChange &&
      !form &&
      !recall &&
      (openQuestion || (q && !concise)) &&
      standard - light > 0.12
    )
      tier = 'standard'
    else if (
      !craft &&
      !ongoing &&
      !recall &&
      !task.shortChange &&
      q &&
      Math.abs(light - standard) > 0.52 &&
      Math.max(light, standard) > deep
    )
      tier = standard > light ? 'standard' : 'light'
  }
  const last = previous?.profile
  if (
    last &&
    tier !== last.tier &&
    last.tier !== 'deep' &&
    tier !== 'deep' &&
    !last.social &&
    !last.quick &&
    !last.fieldLookup &&
    !task.shortChange &&
    !last.assignment &&
    !last.assignmentInput &&
    !craft &&
    !form &&
    !recall &&
    !action &&
    !instructions &&
    !risk &&
    numbers < 3
  ) {
    const close = Math.abs(standard - light) < 0.48
    const related =
      task.refers ||
      /^(?:(?:also|and|but|then|now|ok|yes|so)[, ]+)*(?:what (?:about|if)|how about|is that|is it|why|are you|are they|it|i|my|this|no|there|they|does|do|that|if|we)\b/i.test(
        t,
      )
    // A short follow-up on a different subject can still be the same
    // type of work. Only carry the level for a close decision, and never
    // elevate a loose association into a permission to include more history.
    if (related && close && stayVote(row) > 0.755 && (last.tier === 'standard' || light > 0.47)) {
      tier = last.tier
      if (tier !== task.tier) {
        task.tier = tier
        task.workReason = 'This looks like the same amount of work as the previous request.'
      }
      return
    }
  }
  if (tier === task.tier) return
  task.tier = tier
  if (tier !== 'light') task.shortChange = false
  task.workReason =
    tier === 'deep'
      ? 'This decision may need a closer look at the risks.'
      : tier === 'standard'
        ? 'Auto expects a fuller explanation or practical judgment here.'
        : form || action === 'reshape'
          ? 'The earlier response can be reused with a change in presentation.'
          : 'Auto expects a straightforward response to this part of the conversation.'
}

// Sometimes a user defines an operation first, then supplies just its input.
// “Give me a biography for each name I send” sets up the next turn.
// Keep only the expected work and domain, never a copy of the user's text.
function standingAssignment(task, t, previous) {
  const assigned = previous?.profile?.assignment
  if (
    assigned &&
    !task.repair &&
    !task.action &&
    !task.social &&
    t.length < 220 &&
    !/[?]|\b(?:new (?:topic|task|question)|unrelated|instead|stop|switch|forget|never mind)\b/.test(t) &&
    // Single words such as "build" can be legitimate inputs for translation.
    // A new instruction with its own object ends the earlier assignment.
    !/^(?:(?:now|ok(?:ay)?|then|also|next|and|actually|instead|please|hey|so|first|but|just|wait|one more thing)[,.! ]+)*(?:(?:can|could|would|will) (?:you|i)|(?:i|we) (?:need|want|would like)|what|who|where|when|why|how|which|write|fix|explain|give|find|change|help|make|show|open|create|tell|use|look|translate|summari[sz]e|design|build|calculate|plan|solve|turn|list|convert|rephrase|rewrite|check|research|compare|evaluate|discuss|try|read|run|rename|copy|move|start|review|go back|describe|print|analy[sz]e|test|debug|switch|add|update|remove|generate|send|suggest|recommend|outline|draft)\s+\S/.test(
      t,
    ) &&
    !/[.!]\s+\w/.test(t)
  ) {
    if (task.tier !== 'deep') task.tier = assigned.tier
    task.domain = assigned.domain
    task.refers = true
    task.assignmentInput = true
    task.shortChange = false
    task.quick = false
    task.workReason = 'This supplies the next input for the task you described earlier.'
    if (assigned.repeat) task.assignment = assigned
    return true
  }
  if (
    t.length > 245 ||
    t.includes(':') ||
    /[\n"'“”\x60]|\b(?:why|because|such as|including|assume|solve|proof|derive|implement|if|using)\b|\d/.test(
      t,
    )
  )
    return false
  const repeat =
    /\b(?:(?:whenever|every time|each time|when) (?:i|we) (?:give|tell|send|supply|provide|mention|enter|type|name|say|share|paste)|(?:i(?:'m going to| am going to| will|'ll)|we(?:'ll| will)) (?:give|send|provide|mention|name|list|supply|type|share|paste) (?:you|(?:a|an|some|several|each) (?:word|sentence|term|number|name|paragraph|passage|problem|phrase|example|city|topic|question|title|item|series|list|set)s?|the following|the next)|(?:an?|the|each|every|any) (?:[\w-]+ ){1,3}(?:that )?i (?:give(?: you)?|tell you|send(?: you)?|provide|mention|enter|type|name|say|share|paste)(?=[.!?, ]|$))\b/.test(
      t,
    ) &&
    !/\b(?:give|send|provide|supply) (?:an? |the |some )?[\w'-]+(?: [\w'-]+)? (?:to|for) (?:a |the |my |her |his |their |our |someone)\b/.test(
      t,
    )
  const unspecified =
    /\b(?:certain|particular|specific|unspecified|some) (?:[\w'-]+ ){0,2}[\w'-]+[?.! ]*$/.test(t) &&
    /\b(?:recommend|analysis of|information about|learn about|tell me about|need help|give .+ advice|help understanding|benefits|explain|describe)\b/.test(
      t,
    ) &&
    !/\b(?:some (?:tips|examples|ideas|suggestions|reasons|options|recommendations)|list|steps|details|explanations?)\b/.test(
      t,
    )
  const pending =
    repeat ||
    unspecified ||
    /\b(?:the following|the next) (?:term|sentence|topic|paragraph|number|word|item|phrase|text|name|value)s?\b|\b(?:a certain|an unspecified|two different) [\w'-]+(?: for me)?[.!? ]*$/.test(
      t,
    )
  if (
    !pending ||
    !/\b(?:convert|translate|rewrite|rephrase|give|return|show|provide|recommend|suggest|evaluate|explain|tell|discuss|create|understanding|describe|compare|write|summari[sz]e|analy[sz]e|analysis|calculate|identify|generate|find|name|list|make|turn|classify|rate|answer|define|spell|uppercase|capitalize|respond|reply)\b/.test(
      t,
    )
  )
    return false
  const simple =
    !/\b(?:paragraph|research|story|essay|explain|analy[sz]e|compare|report|examples|analysis|history|description|details?|recommend\w*|biography|origin|develop|evaluate|verse|poem|rhyme|couplet)\b/.test(
      t,
    ) &&
    /\b(?:spell|replace|capitaliz\w*|format|number of (?:letters|words|characters)|definition|define|synonym|antonym|word|convert|translate|classify|one (?:line|phrase)|an? (?:\w+ )?alternative|percentage)\b/.test(
      t,
    )
  task.assignment = {
    tier: simple ? 'light' : task.tier === 'deep' ? 'deep' : 'standard',
    domain: task.domain,
    repeat,
  }
  task.workReason = 'The assignment is waiting for an input. A short acknowledgment is enough.'
  task.tier = 'light'
  return true
}

// A high-confidence question about a single fact is different from a
// request for supporting examples, alternatives or an explanation.
function phrasing(t, p, ctx, n) {
  const { q, form, openQuestion, concise, recall, state } = ctx
  const expansion =
    /\b(?:in detail|more detailed|detailed|expand|new|further examples|original|additional|elaborate|creative|full|eloquent|different (?:reasons|suggestions)|analy[sz]e|examples?|explain why|illustrate|arguments?|advantages?|persuasive|opinion|arguments?|substantial|assumptions?|compare|complete|incorporate|convinc\w+|include|add)\b/.test(
      t,
    )
  const simpleForm =
    p &&
    !expansion &&
    n <= 35 &&
    /\b(?:rephrase|reword|restate|summari[sz]e|simplif\w*|simpler|compress|reduce|shorten|casual|informal|condense|(?:format|reorganize|arrange|structure|present|convert) .{1,75}(?:list|bullet\w*|outline|points|tips|table)|less formal|more formal|concise)\b/.test(
      t,
    )
  if (
    simpleForm &&
    !/\b(?:audience|presentation|article|report|speech|press release|properly|passage|equation|policy|students|clients|signing|instructions?)\b/.test(
      t,
    )
  )
    return 'reshape'
  if (
    q &&
    !expansion &&
    n < 26 &&
    !openQuestion &&
    (recall ||
      /^(?:(?:can|could|would) you )?(?:explain what (?:a|an|the term) .+ (?:is|means)|what does (?:the (?:term|word) )?.+ (?:mean|refer to)|what (?:does|is) (?:the )?(?:purpose|meaning|definition|abbreviation|name|opposite) of|(?:what|which) (?:country|city|planet|day|date|year|place|person|animal)|who (?:is|was|invented|wrote|developed|painted|won|discovered|created)|when (?:is|was|were|did)|can you tell me (?:who|when|where))\b/.test(
        t,
      ))
  )
    return 'fact'
  if (
    q &&
    n < 26 &&
    !form &&
    !concise &&
    !recall &&
    /\b(?:main|several|key|various|common|different|most|primary|potential|psychological|what are|what's the|what is the|principle|list|explore|discuss|explain)\b/.test(
      t,
    ) &&
    /\b(?:achievements|reasons|factors|trends|implications|benefits|risks|drawbacks|causes|origins|challenges|consequences|principle behind|significance|opinions?|importance|effects|influences|advantages|disadvantages|opportunities|solutions|possibilit\w+|alternatives|ways to)\b/.test(
      t,
    )
  )
    return 'synthesis'
  if (
    p &&
    n <= 30 &&
    state &&
    !openQuestion &&
    !form &&
    /^(?:yes|no|okay|great|right|sure|i (?:tried|did|really|just|also|was|shared|went|liked|experimented|heard|loved)|it was|we (?:were|had|went)|that(?:'s| was| sounds)|my (?:favorite|favourite))\b/.test(
      t,
    ) &&
    !/\b(?:pain|legal|medical|emergency|symptoms?|danger\w*|issue|error|problem|failed|doesn'?t|not work\w*|results?)\b/.test(
      t,
    )
  )
    return 'chat'
}
