/** Features of the work itself. A small deliverable can require reasoning, and
 * a long problem statement can still describe a single edit or lookup. */
const quantitative =
  /\b(?:no (?:more|less|later|earlier) than|at (?:least|most)|exactly|up to|each|every|per|before|after|within|without|instead of|limited to|minimum|maximum|must|needs? to|cannot|can't|only|everyone|nobody|distinct|simultaneously|not both|either|neither)\b/g
const solve =
  /\b(?:feasib\w*|possible|impossible|attain\w*|bounds?|smallest|largest|shortest|longest|fewest|maximum|minimum|minimi[sz]\w*|maximi[sz]\w*|best way|schedule|arrange|allocate|fits?|how (?:many|much|long)|can (?:we|you|i|they)|find|determine|plan|which|constraint\w*|optima\w*)\b/
const system =
  /\b(?:index(?:es|ing)?|queries|transactions?|concurrency|schema|streaming|workers?|deployments?|clusters?|events?|offline|consistent\w*|replicas?|ordering|servers?|snapshot\w*|caches?|queue\w*|synchroni[sz]\w*|dependencies|availability|latency|batch\w*|races?|architecture|atomic\w*|recovery|deduplicat\w*|migration|retries|overlap\w*|failures?|deadlocks?|parallel\w*|timeout\w*|outage\w*|bandwidth|rollback|memory|scal\w+)\b/g
const tinyText =
  /\b(?:(?:the )?(?:first|last|second|third|opening|closing|next|top|bottom|final) (?:word|line|sentence|paragraph|heading|title|bullet)|(?:shorter|better|short|simpler|new|clearer) (?:name|label|title|heading|caption|subject line)|(?:one|two|three|four|five|six|\d+)[ -]word (?:title|heading|label|summary|response|name|caption)|(?:call|name|label) (?:this|that|the|a) (?:file|section|page|folder|project|column|button)|(?:shorter|briefer|more casual|more formal|less formal|less wordy|punchier|all caps|lowercase|title case|sentence case|just the title)[.?! ]*$)\b/
const smallLookup =
  /\b(?:which|what) (?:(?:one|button|setting|menu|option|tab|key|command|shortcut|port|value|icon|switch|field|box|file|label) )?(?:is (?:it|that)|to (?:use|try|click|pick)|(?:do|would|should|can) i (?:click|press|use|pick|choose|check|select|try|hit|look at)|would you (?:call|write|label))\b/
export function workload(cmd, { code, files, codeBlock, wordCount, mathWork, format, planWork }) {
  const numbers =
    cmd.match(
      /\b(?:\d+(?:[.,]\d+)*|one|two|three|four|five|six|seven|eight|nine|ten|half|dozen|hundred|thousand|million|billion)\b/g,
    ) || []
  const constraints = cmd.match(quantitative) || []
  const technical = new Set(cmd.match(system) || []).size
  const constrained =
    /\b(?:fewest|minimum|maximum|shortest|longest|smallest|largest|distinct|feasib\w*|optimal\w*|greatest|least possible|tight (?:lower |upper )?bounds?)\b/.test(
      cmd,
    ) &&
    wordCount >= 18 &&
    /\b(?:when|if|while|with|where|under|despite|excluding|even|such that|how many|number of)\b/.test(cmd) &&
    (constraints.length >= 2 ||
      /\b(?:differ\w*|together|apart|schedule|ways|possible|sizes?|lengths?|overlap\w*|combinations?)\b/.test(
        cmd,
      ))
  // "Return only the number" sets the output format. It doesn't remove
  // any of the constraints needed to find that number.
  const reformat =
    format &&
    /\b(?:extract|copy|convert|uppercase|lowercase|sort|remove duplicates?|reformat|alphabeti[sz]e|transcribe)\b/.test(
      cmd,
    )
  // Qualitative constraints can be as important as numbers. A redesign
  // with several competing requirements often needs planning across steps.
  const obligations =
    cmd.match(
      /\b(?:should(?:n't)?|can't|cannot|wouldn't|avoid|prevent|without|at (?:least|most)|must|has to|have to|needs? to|as (?:well|long) as|but|each|every|no longer|before|after|so that|except|while|only|instead of|depends? on|unless|different|even if|both|once|when)\b/g,
    ) || []
  const synthesis =
    wordCount >= 35 &&
    !reformat &&
    !files.length &&
    /\b(?:reconsider|rethink|plot|rework|balance|solve|figure out|adapt|design|work out|organize|arrange|rebuild|account for|accommodate|redesign|coordinate|plan (?:for|around))\b/.test(
      cmd,
    ) &&
    (new Set(obligations).size >= 3 ||
      (obligations.length >= 2 && (numbers.length >= 3 || (cmd.match(/[,;]|\band\b/g) || []).length >= 4))) &&
    !/\b(?:rewrite|proofread|summari[sz]e|one (?:line|sentence)|short note|short email)\b/.test(cmd)
  const interacting =
    synthesis ||
    (constrained && !reformat) ||
    (!reformat &&
      wordCount >= 29 &&
      numbers.length >= 3 &&
      constraints.length >= 3 &&
      (solve.test(cmd) || constraints.length >= 6) &&
      !/\b(?:extract|alphabeti[sz]e|copy exactly|list only|just transcribe|reformat)\b/.test(cmd))
  const engineering =
    (planWork ||
      /\b(?:handle|avoid|guarantee|investigate|how (?:can|do|would)|make sure|need (?:a|to))\b/.test(cmd)) &&
    ((technical >= 3 && wordCount >= 20) ||
      (technical >= 2 &&
        wordCount >= 33 &&
        /\b(?:million|billion|across|constraints?|reliabl\w*|bounded|inconsisten\w*|huge|massive)\b/.test(
          cmd,
        )))
  const reconciliation =
    wordCount >= 19 &&
    /\b(?:restor\w*|regenerat\w*|rebuild\w*|regroup|move|update|migrat\w*|combin\w*|join|merg\w*|consolidat\w*|integrat\w*|split|assign|redistribut\w*|adapt\w*|rerout\w*|rewrite|preserv\w*|comparison|compare)\b/.test(
      cmd,
    ) &&
    /\b(?:conflict\w*|fall(?:s|ing)? (?:out of|behind)|different (?:versions|requirements|ways|assumptions)|changes? (?:mid|during|before)|linked|missing|duplicate\w*|inconsistent\w*|overlap\w*|without (?:breaking|losing|moving|changing|overwriting|deleting)|dependencies|permissions|contradict\w*|partial\w*|aliases)\b/.test(
      cmd,
    ) &&
    /\b(?:and|but|even|whil\w*|where|without|because|some|other|both|each|two|multiple|preserve|keep)\b/.test(
      cmd,
    )
  const trace =
    code &&
    /\b(?:prints?|returns?|outputs?|evaluates?|evaluat(?:e[sd]?|ing)|trace|run this)\b/.test(cmd) &&
    (codeBlock ||
      /\b(?:code|program|snippet|script)\b/.test(cmd) ||
      /(?:print\(|console\.log\(|\breturn\b.+[(){}=:])/.test(cmd))
  const multipleFields =
    (cmd.match(/\b(?:first|last|second|third|fourth|fifth|sixth|next|final|\d+(?:st|nd|th|rd))\b/g) || [])
      .length >= 2 && /\b(?:and|both|each|then|join\w*|combin\w*|respectively|concatenat\w*)\b/.test(cmd)
  const implementation =
    code &&
    /\b(?:function|method|class|script|program|regex|parser|command.line tool|query)\b/.test(cmd) &&
    /\b(?:give me|write|create|make|build|implement|need|show me|return|code|match(?:es)?|check(?:s)?|test(?:s)?)\b/.test(
      cmd,
    ) &&
    !/^(?:what is|define|name|translate|rephrase|extract|copy|return (?:only|just))\b/.test(cmd)
  const simple =
    !trace &&
    !multipleFields &&
    !codeBlock &&
    !files.length &&
    !implementation &&
    !interacting &&
    !engineering &&
    !mathWork &&
    wordCount <= 44 &&
    !/\b(?:troubleshoot|debug|why|explain|compare|review (?:all|my|the)|outline|draft|rewrite the whole|generate|risk|trade.?off|optimi[sz]\w*|research|steps?|strategy|because|what if)\b/.test(
      cmd,
    )
  const smallRevision =
    !codeBlock &&
    !implementation &&
    !interacting &&
    !engineering &&
    !files.length &&
    wordCount <= 24 &&
    (/\b(?:capitalization|(?:headline|sentence|title) case|(?:shorter|shorten).{0,40}(?:characters?|words?)|(?:in|to|under|max|just) (?:[1-9]|one|two|three|four|five|six|ten)(?:[ -])(?:words?|characters?|phrase)|(?:one|two|three|[1-9]) words? (?:max|only)|one phrase|(?:step|point|line|item|heading|bullet) \d+ (?:to|just|say|read)|(?:first|last|second|column) (?:column )?(?:heading|label|line)|(?:change|make|set) (?:its|the|that|this) (?:heading|title|label))\b/.test(
      cmd,
    ) ||
      /^(?:fix|proofread|correct|tidy|edit) (?:this|the) (?:wording|line|text|label|sign|sentence|caption|heading|typo)\b.{0,24}[:\n]/.test(
        cmd,
      )) &&
    !/\b(?:prove|proof|solve|equation|calculate|algorithm|steps? (?:for|to)|recurrence|write a function|math)\b/.test(
      cmd,
    )
  const multipleEdits =
    /\b(?:opinions?|judg(?:e)?ment|assess|evaluate|whether|critique|feedback|separate (?:column|field|line)|(?:and|then) (?:put|split|parse|extract|group|classify|check|analy[sz]e))\b/.test(
      cmd,
    )
  const singleCopyEdit =
    wordCount <= 25 &&
    !codeBlock &&
    !files.length &&
    !implementation &&
    !trace &&
    !mathWork &&
    !/\b(?:explain|debug|list all|compare|algorithm|proof|derive|function|step by step|analy[sz]e|review|argument|implement|whole|entire|every|suggestions|options|alternatives)\b/.test(
      cmd,
    ) &&
    /\b(?:abbreviate|(?:would|does|is)\b.{0,85}(?:sounds? (?:okay|good|right|clear|fine|friendly|natural|too)|reads? (?:well|clearly|okay|better|naturally)|worded|work better|clearer|good wording)|(?:short|shorter|catchy|friendlier|politer|clearer|better|alternative|different|new) (?:phrase|way to say|label|labels|heading|caption|tagline|subject line)|one[ -](?:short )?(?:line|sentence|phrase|word|title|name|tagline)|single (?:line|sentence)|less (?:stiff|formal|wordy|awkward))\b/.test(
      cmd,
    ) &&
    !/\b(?:how does .+ work|story|tutorial|debug|fix the bug|because|plan for|steps|clauses)\b/.test(cmd)
  const term =
    wordCount <= 15 &&
    /\b(?:what (?:do|does) [\w.-]+ stand for|(?:abbreviation|acronym) for)\b/.test(cmd) &&
    !/\b(?:how|explain|why|compare)\b/.test(cmd)
  const composing =
    /\b(?:write|compose|draft|craft|create|design|invent|generate|plan|help me (?:come up|think))\b/.test(
      cmd,
    ) &&
    /\b(?:paragraph|article|story|essay|description|blog|outline|speech|scene|script|chapter|proposal|poem|song)\b/.test(
      cmd,
    )
  const editing =
    !multipleEdits &&
    !composing &&
    !/\b(?:but (?:keep|retain|include)|preserv\w* (?:the|all)|work together)\b/.test(cmd) &&
    (smallRevision ||
      singleCopyEdit ||
      (simple &&
        tinyText.test(cmd) &&
        !/\b(?:expand|add (?:more|a)|rethink|critic\w+|analyse|analyze)\b/.test(cmd)))
  const quickCheck =
    wordCount <= 16 &&
    /\b(?:(?:where|how) (?:do|would|can|should) i (?:click|press|turn on|add an?|insert an?|enable|disable|access|see|display|open|find)|which (?:button|key|setting|option|menu)|make (?:this|that|the) .{0,22}return (?:true|false|null)|(?:tell me|check) if (?:it|this|that) (?:sounds|looks)|is (?:there|this|that) (?:an?|any|the) \w+|does .{0,25} have any|how many (?:are )?left)\b/.test(
      cmd,
    )
  const diagnosis =
    /\b(?:intermittent\w*|occasionally|sometimes|randomly|every time|keeps?|won't|can't|cannot|stops?|problem|doesn't|failed|crash\w*|error|unexpected\w*|wrong|goes (?:black|blank))\b/.test(
      cmd,
    ) &&
    /\b(?:what (?:should|could|can)|how (?:do|should|can|would)|where (?:should|do)|what first|diagnose|fix|troubleshoot|check first)\b/.test(
      cmd,
    )
  const explanation =
    /\b(?:how (?:do|does|can|should|would|could) .{1,68}(?:affect|change|influence|work|differ|compare|improve)|what (?:would be|are) (?:sensible|appropriate|reasonable|suitable|useful|the main|recommended)|why (?:do|does|is|can|would|are))\b/.test(
      cmd,
    )
  const lookup =
    term ||
    (wordCount <= 10 &&
      /^(?:which|what) (?:property|field|setting|key|button|value|column|file|name|version)\b/i.test(cmd) &&
      !/\b(?:best|should|trade.?off|why|if|between)\b/.test(cmd)) ||
    (simple &&
      (quickCheck ||
        smallLookup.test(cmd) ||
        (wordCount <= 12 &&
          /(?:,? (?:right|correct|yes|yeah|is that (?:right|correct)))[?!. ]*$/.test(cmd)) ||
        (wordCount <= 20 &&
          /\b(?:am or pm|pm or am|morning or afternoon|is it .{1,35} or .{1,35}$)\b/.test(cmd))))
  return {
    interacting,
    engineering,
    reconciliation,
    implementation,
    editing,
    lookup,
    trace,
    multipleFields,
    diagnosis,
    explanation,
    composing,
  }
}

// Score the deliverable separately from its subject matter. A paragraph about
// a hard subject, or a document containing technical words, isn't itself a
// request to solve every problem discussed in the source material.
export function deliverable(cmd) {
  const lead = cmd.slice(0, 320)
  const boundedCopy =
    /\b(?:draft|write|compose|rephrase|revise|rewrite|rework|summari[sz]e|construct|prepare|craft|develop|generate|create|outline|help me (?:write|with))\b/.test(
      lead,
    ) &&
    /\b(?:e-?mail|note|invitation|paragraph|short story|letter|blog post|outline|postcard|announcement|poem|headline|dialogue|lesson plan|blurb|short speech|memo|text message|abstract|bio|social media post)\b/.test(
      lead,
    )
  const prose =
    !/\b(?:words?|names?) (?:that )?rhyme with\b/.test(lead) &&
    /\b(?:limerick|sonnet|haiku|simile|metaphor|rhym\w*|alliteration|acrostic|(?:begin|start|end|include|incorporate|in) (?:with )?(?:every|each) (?:sentence|line)|(?:\w+|\d+)[- ]word sentences)\b/.test(
      lead,
    ) &&
    /\b(?:convert|revise|rephrase|write|rework|compose|rewrite|transform|same|sentence|sentences|poem|previous|story|draft)\b/.test(
      lead,
    )
  const sourceTask =
    /\b(?:following|below|provided|here (?:is|are)|given|these|presented)\b/.test(lead) &&
    /\b(?:extract|identify|list|classify|categori[sz]e|label|rate|tag|score|named entit\w*|on a scale|categories|classifications?)\b/.test(
      lead,
    )
  const explain =
    /^(?:provide insights? (?:into|about)|describe (?:the |\d+ |one |two |three |four |five )|what are some|what are the main|give (?:me )?(?:some|a few) examples)\b/.test(
      lead,
    )
  const critique =
    /\b(?:evaluate|critique|review|assess)\b.{0,40}\b(?:your|the) (?:previous |own |last )?(?:answer|reply|response|draft)\b/.test(
      lead,
    )
  const optimize =
    /\b(?:better|improve|reduce|lower|faster|optimal|less|sublinear)\b.{0,45}\b(?:(?:time|space|computational) complexity|asymptotic|running time)\b/.test(
      cmd,
    )
  // A single pure function with an explicit linear scan is ordinarily
  // easier than inventing a faster algorithm or proving a bound.
  const routineFunction =
    /\b(?:implement|write|create|give me|make|code|build)\b.{0,25}\b(?:function|method|snippet|regex)\b/.test(
      lead,
    ) &&
    cmd.length < 260 &&
    !/\b(?:each request|edge cases?|thread|concurrent|constant time|logarithmic|faster|optimal|faster than|in.place|without|stream\w*|schema|recover|error handling|performance|large|million|real.time|test cases?|invariant|refactor|cache|engine|distribut\w*)\b|\bo\(\s*(?:log|n\s*log)/.test(
      cmd,
    )
  const styleEdit =
    /\b(?:css|stylesheet|style rule|inline style)\b/.test(lead) &&
    /\b(?:change|set|make|apply|adjust)\b.{0,40}\b(?:colou?r|font size|background|padding|margin|bold|border|italic)\b/.test(
      lead,
    ) &&
    cmd.length < 120 &&
    !/\b(?:responsive|multiple|all|except|across|mobile|why|not working|fix|debug|breakpoint|animate|javascript|component)\b/.test(
      lead,
    )
  const recode =
    /\b(?:reformat|replac\w*|substitute|relabel|capitaliz\w*|format)\b/.test(lead) &&
    /\b(?:every|each|all|the|this|that)\b.{0,45}\b(?:values?|entries|keys?|fields?|labels?|rows?|json|output)\b/.test(
      lead,
    ) &&
    /\b(?:letters?|upper.?case|lower.?case|single line|no spaces?|indentation|one line|capital\w*|abbreviat\w*|first character)\b/.test(
      lead,
    ) &&
    !/\b(?:compute|calculate|rank|sort|merge|sum|join|convert units|logic|function|code|equation|script)\b/.test(
      lead,
    )
  return { boundedCopy, prose, sourceTask, explain, critique, optimize, routineFunction, styleEdit, recode }
}
