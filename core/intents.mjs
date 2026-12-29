import { calibrateDialogue } from './work-profile.mjs'
import { refineEffort, requestBody } from './effort.mjs'
import { workload, deliverable } from './demand.mjs'
import { semantic, interruptPrediction } from './semantic.mjs'

function normalize(text) {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
}
function direct(text) {
  return normalize(text).replace(
    /^(?:(?:okay|ok|hey|actually|please|pls|plz|wait|also|oh|well|like|just|btw|real quick|for now)[, ]+)*(?:(?:could|would|can|will) (?:you|u) (?:(?:please|just) )?)?/,
    '',
  )
}
// A prediction can strengthen a command but cannot by itself stop work. Quoting
// the word 'stop', changing a pause button, and asking a question are common.
function learnedControl(text) {
  const clean = normalize(unquoted(text))
  if (
    !clean ||
    clean.length > 240 ||
    /\b(?:never|do not|don'?t|won'?t|not to|without|shouldn'?t|can'?t|no need to (?:cancel|stop|pause))\b/.test(
      clean,
    )
  )
    return
  if (
    /^(?:what|which|why|when|is|was|will|does|did|how|where)\b|\b(?:button|label|color|colour|text|word|icon|sign|key|option|e-?mail|sentence|quote|link|animation|playback|timer|video|music|song|subscription|membership|my order)\b/.test(
      clean,
    )
  )
    return
  const stop =
    /\b(?:st+o+p+|stp|can+ce+l+|abort|quit|kill|drop|scratch|scrap|discard|terminate|end|forget|never ?mind|nvm|call .{1,20} off|no longer (?:need|want)|enough|done (?:with|here)|don'?t need|shut .{1,20} down)\b/.test(
      clean,
    )
  const pause =
    /\b(?:pause|paused|paus|paws|hold|hang on|wait|suspend|freeze|break|later|sec|second|moment|minute|stand by|standby|brb|back soon|be right back|put .{1,24} on (?:ice|hold)|for now|until i)\b/.test(
      clean,
    )
  if (!stop && !pause) return
  if (
    /\bstop (?!working\b|everything|the task|all )\w+ing (?:the |a |an |this |that |it |my |your |his |her |these |those )?\w+/.test(
      clean,
    )
  )
    return 'steer'
  if (
    /^(?:please )?(?:stop|hold|wait)(?: here| there)? (?:for now|until .+|a moment|for a bit)\b/.test(clean)
  )
    return 'pause'
  const p = interruptPrediction(clean)
  if (p.margin < 0.3) return
  if (stop && p.label === 'stop' && p.score >= 0.65) return 'stop'
  if (pause && p.label === 'pause' && p.score >= 0.65) return 'pause'
}
export function classify(input) {
  const t = normalize(input)
  if (smallTalk(t)) return 'side'
  if (
    /^(?:(?:ok|okay|yeah|yes|please)[, ]+)*(?:go ahead|continue|resume|carry on|keep (?:working|going)|go on|continue (?:working|the task)|resume (?:it|the task|working))[\s.!]*$/.test(
      t,
    )
  )
    return 'continue'
  if (/^(?:wait[, ]+)?which (?:one|version|file|thing)[?!. ]*$/.test(t)) return 'clarify'
  if (
    /^(?:(?:hold on|wait|hey|btw|quick question|actually|also|by the way)[ ,.!]+)*(?:can you |could you |would you )?(?:summari[sz]e|describe|explain|what|why|how|when|where|who|which|tell me)\b/.test(
      t,
    ) &&
    !/^(?:wait )?what about (?:that|this|it)[?. ]*$/.test(t) &&
    !/\binstead\b/.test(t)
  )
    return 'side'
  if (
    /^(?:please )?(?:don'?t|do not|never) (?:stop|pause|cancel|quit|abort)(?:\s+(?:now|working|it|this|the task))?[.! ]*$/.test(
      t,
    )
  )
    return 'continue'
  if (
    /^(?:please )?(?:cancel|stop|quit|abort)(?: working| what you'?re doing)? (?:on )?(?:(?:this|the|my|current) )?(?:job|task|request|work|it|this|that)(?: (?:right )?now)?[.! ]*$/.test(
      t,
    )
  )
    return 'stop'
  if (
    /^never ?mind\b.*\b(?:dropping|abandoning|scrapping|cancelling|canceling|done with|discarding|call it off)\b/.test(
      t,
    )
  )
    return 'stop'
  if (
    /^(?:wait[, ]+)?(?:which (?:one|version)|the other (?:one|version)|use (?:the )?(?:other|new|old|second|last) (?:one|version)|what about (?:it|this|that))[!.? ]*$/.test(
      t,
    )
  )
    return 'clarify'
  if (
    /^(?:please )?(?:stop|cancel|abort|quit|drop|abandon|end)\b[^?]*\b(?:only if|unless|if|after|once|as soon as|when)\b[^?]*$/.test(
      t,
    )
  )
    return 'steer'
  if (/^(?:please )?(?:stop|cancel|abort|quit|drop|abandon|end)\b[^?]*\?$/.test(t)) return 'clarify'
  // Distinguish dropping a subtask from cancelling the whole run.
  if (
    /^(?:please )?(?:scratch|scrap|skip|drop|cancel|omit|remove|stop) (?:the |that |this )?[^.!?]{1,70}\b(?:step|part|section|stage|phase|portion)\b[^?]{0,55}\b(?:still|but|keep|continue|finish|instead|carry on|go on)\b/.test(
      t,
    )
  )
    return 'steer'
  if (
    /^(?:please )?(?:never ?mind|forget) (?:about )?(?:the|that|this|my) [\w -]{1,54}[.,! ]+i (?:no longer (?:need|want)|don'?t (?:need|want)) (?:that|it|this) (?:anymore|any more|at all)[.! ]*$/.test(
      t,
    )
  )
    return 'stop'
  if (
    /^(?:please )?(?:abandon|cancel|stop|scrap|drop) (?:this |the )?(?:whole|entire) (?:[\w-]+ ){0,2}(?:task|job|request|project|build|redesign|rewrite|plan|run|operation)(?:[.!]|$)/.test(
      t,
    ) &&
    !/\b(?:except|but|instead|keep (?:going|working|doing)|still|without|only|unless|if|continue)\b|\?/.test(
      t,
    )
  )
    return 'stop'
  const command = learnedControl(t)
  if (command) return command
  if (
    /^(?:(?:can|could|would) (?:you|u) )?(?:please )?(?:wait|hold on)(?: (?:a (?:second|minute|moment|sec)|for (?:me|now)))?(?:[, ]+please)?[.!? ]*$/.test(
      t,
    )
  )
    return 'pause'
  const verb = direct(t).replace(/(?:[, ]+(?:please|pls|for me|thanks))?[.!? ]*$/, '')
  if (
    /^(?:stop|cancel|abort|quit|never ?mind|forget it|drop it|scratch that)(?: (?:everything|that|it|working|this(?: task| run| job| request| process)?|all(?: work)?|the (?:current |whole )?(?:task|run|job|process|request|export|download|build|operation)|what you'?re doing))?(?: (?:entirely|completely|immediately|(?:right )?now|and (?:end|cancel|stop) (?:it|(?:this|the)(?: (?:task|job|run))?)))?$/.test(
      verb,
    )
  )
    return 'stop'
  if (
    /^(?:pause|hold (?:on|up|off)|hang on|wait|one (?:second|sec)|give me (?:a|one) (?:second|sec|minute)|(?:leave|keep) (?:it|this|that) paused)(?: (?:now|here|there|a (?:sec|minute|second)|this(?: task| run)?|that|the (?:task|run|job)))?(?: (?:for (?:now|a (?:sec|minute|second)|a bit)|until (?:i|we) .+|while i .+|after .+|when .+))?(?:[, ]+i(?:'m| am| need| have) .+)?$/.test(
      verb,
    )
  )
    return 'pause'
  if (
    /^(?:(?:wait[, ]+)?what about (?:that|it|this)|use (?:the )?(?:latest|other|first|second|next|new|last)|maybe (?:that|this|the other one))[?!. ]*$/.test(
      t,
    )
  )
    return 'clarify'
  if (
    /^(?:for (?:this|the current) (?:task|run|job|version|project)[, ]+|actually[, ]+(?!(?:what|why|how|who|is|are|when|can i)\b)(?:the|my|i meant|our|we need|it should)\b|correction\b|one (?:more )?change\b)/.test(
      t,
    )
  )
    return 'steer'
  if (
    /^(?:side (?:note|question)|quick (?:question|aside)|unrelated|while you|how(?:'s| is| much| long)|what(?:'s| is| are| did| was| have)|status|progress|why (?:is|do|did|would|are)|where are|any updates?|tell me|explain|remind me|define|what does)\b/.test(
      verb,
    ) ||
    /\b(?:keep (?:going|working)|don'?t stop)\b.*\?/.test(t)
  )
    return 'side'
  if (
    /^(?:instead\b|no,? (?:i |let|do|use|make)|i (?:meant|want|need)|let'?s |change |use |replace |switch |update |add |skip |try |include |exclude |put |make |write |build |leave |keep |redo |remove |don'?t |do not |stop \w+ing|focus |go (?:with|back)|start over|set |turn |edit |revise |rename |avoid |move )/.test(
      verb,
    ) ||
    (/\b(?:instead|rather than|in place of)\b/.test(verb) && !verb.startsWith('why'))
  )
    return 'steer'
  if (
    /^(?:what|how|why|when|where|who|which|is|are|did|do|does|have|has|was|were|will|should|can i|could i|would it)\b/.test(
      verb,
    ) ||
    (/\?\s*$/.test(t) && !/^(?:maybe|what if|could you|can you|would you)\b/.test(t))
  )
    return 'side'
  const guess = interruptPrediction(t.slice(0, 1000))
  if (guess.label === 'side' && guess.score >= 0.62 && guess.margin >= 0.28) return 'side'
  if (guess.label === 'steer' && guess.score >= 0.7 && guess.margin >= 0.36) return 'steer'
  return 'clarify'
}

function unquoted(text) {
  return text
    .replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)/g, ' code ')
    .replace(/(?:^|\n)>[^\n]*/g, ' ')
    .replace(/"[^"\n]*"|“[^”\n]*”|‘[^’\n]*’|\x60[^\x60\n]*\x60/g, ' ')
}
export function participantCount(input) {
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
  const match = normalize(unquoted(input)).match(
    /\b(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:independent|different|separate|other|language|ai)\s+)*(?:models|agents|ais|assistants|independent answers)\b/,
  )
  return match ? Math.max(2, Number(match[1]) || words.indexOf(match[1])) : 2
}
export function pickMode(mode, input, settings, count) {
  if (mode !== 'auto' || count < 2) return mode
  const request = unquoted(input)
  if (
    /^\s*(?:(?:please|just) )?(?:rewrite|rephrase|translate|repeat|print|summari[sz]e|explain|spell.?check|fix (?:the )?(?:grammar|spelling))\b[^:\n]{0,70}[:\n]/i.test(
      request,
    )
  )
    return mode
  const text = normalize(request)
  // Comparing the objects *in* a task need not trigger another model call.
  if (
    /\b(?:one|single|only one) (?:model|agent) (?:only|please)\b|\b(?:don'?t|do not|without|no|avoid|never)\s+(?:(?:using|use|ask|run|want|get|compare|send|a|any|the) ){0,4}(?:multiple|two|another|other|team|models?|agents?|second opinion|independent|compare|side.by.side)\b/.test(
      text,
    )
  )
    return mode
  // Counts inside an artifact describe its contents, not how many AI calls to make.
  // An actual request for multiple independent answers still takes precedence.
  if (
    /\b(?:code|python|script|class|function|program|algorithm|diagram|tutorial|simulation|simulate|paper|documentation|dataset|table|chart)\b/.test(
      text,
    ) &&
    /\b(?:from|using|use|run|compare|with|between|of|over)\s+(?:two|three|four|five|several|multiple|\d+)\s+(?:(?:different|language|ai|trained)\s+)*(?:models|agents|assistants|ais)\b/.test(
      text,
    ) &&
    !/\b(?:ask|have|let|assign|send (?:this|it) to)\s+(?:(?:two|three|four|several|\d+)\s+)?(?:different |ai )?(?:models|agents|ais|assistants)\b|\b(?:independently|separately|second opinion|independent (?:answers|drafts|solutions)|each (?:answer|respond|write)|compare (?:their|the) (?:answers|responses)|work together|team up|collaborate|consensus)\b/.test(
      text,
    ) &&
    !/^(?:please )?(?:use|run|compare|show|get|give me)\s+(?:two|three|four|five|several|multiple|\d+)\s+(?:(?:different|language|ai)\s+)*(?:models|agents|assistants|ais)\b/.test(
      text,
    )
  )
    return mode
  const aiTeam =
    /\b(?:let|ask|use|have|get|form|assemble) (?:the |an? |our |your )?(?:ai|model|agent) team (?:collaborate|work together|come up with|review|combine|produce|give|reach|agree|to)\b/.test(
      text,
    )
  if (aiTeam && settings.autoTeam !== false) return 'team'
  const specialists =
    /\b(?:ask|assign|have|get|use|let|invite|bring in|from)\s+(?:(?:a few|several|multiple|both|two|three|four|five|\d+)\s+)(?:(?:different|separate|independent)\s+)?ai(?:s\b|\s+(?:[a-z-]+ ){0,2}[a-z-]+s\b)/.test(
      text,
    )
  const joint =
    /\b(?:together|settle on|one final|agree on|combine|synthesi[sz]e|consensus|critique each other|collaborate|team up|single joint|reach (?:an )?agreement|come up with one|one shared)\b/.test(
      text,
    )
  if (specialists && joint && settings.autoTeam !== false) return 'team'
  if (
    specialists &&
    /\b(?:independently|separately|independent|both (?:of|answers|responses|reviews)|side.by.side|each answer|each give)\b/.test(
      text,
    )
  )
    return 'compare'
  const assignedRoles =
    /\b(?:ask|assign|have|get|let|use) (?:one|an?|the first) (?:model|ai|agent|assistant)\b.{1,130}\b(?:another|a second|(?:the )?other|one|a different) (?:to |(?:ai|model|agent|assistant) )?(?:to )?[a-z]+/.test(
      text,
    )
  const team =
    assignedRoles ||
    /\b(?:assemble|use|start|run|form|create|work as) (?:an? |the )?(?:ai |model |agent )?team (?:to|for|of|on|and|mode)\b/.test(
      text,
    ) ||
    /\b(?:get|give|provide|need|want|ask for|take|use|have|bring in) (?:me )?(?:a |an )?(?:second opinion|independent (?:review|critique))\b|\bteam of (?:models|agents|ais)\b|\b(?:models|agents|ais) (?:to )?(?:work together|collaborate|debate|cross.check|review|team up)\b|\b(?:another|second|other|one|different) (?:ai|agent|model|assistant) (?:to )?(?:check|verify|review|critique|proofread|cross.check)\b|\b(?:first|one) (?:model|agent|ai).{0,100}\b(?:second|another|other)\b|\b(?:combine|merge|synthesi[sz]e|reconcile|critique|review each other).{0,60}\b(?:answers|outputs|results|responses|opinions|drafts)\b|\b(?:answers|outputs|results|responses|opinions|drafts)\b.{0,60}\b(?:consensus|combine|merge|synthesi[sz]e|reconcile|final answer)\b/.test(
      text,
    )
  const multiple =
    /\b(?:two|[2-9]|three|four|five|six|seven|eight|nine|ten|different|multiple|separate|several|both|other) (?:different |independent |separate )?(?:ai |language )?(?:models|agents|ais|assistants)\b/.test(
      text,
    )
  if (
    settings.autoTeam !== false &&
    (team ||
      (multiple &&
        /\b(?:work together|joint|consensus|one answer|single answer|each other|review|synthesi[sz]e|combine|merge)\b/.test(
          text,
        )))
  )
    return 'team'
  if (
    /\b(?:independent|separate) (?:model |ai )?(?:answers|responses|opinions|perspectives|takes|solutions)\b|\b(?:models|model answers|model responses|answers|responses|outputs) side.by.side\b|\bside.by.side (?:model |ai )?(?:answers|responses|outputs)\b|\b(?:ask|use|run|show|compare|give me|let|from|have|send (?:it|this) to) (?:two|[2-9]|three|four|five|six|seven|eight|nine|ten|different|both|multiple|several|other|separate) (?:different |independent |separate )?(?:ai |language )?(?:models|ais|assistants|agents)\b/.test(
      text,
    ) ||
    (multiple && /\b(?:independently|separately|each|answers|side.by.side|respond|reply)\b/.test(text))
  )
    return 'compare'
  return mode
}

const typoMap = {
  diffrent: 'different',
  differnt: 'different',
  buld: 'build',
  biuld: 'build',
  buidl: 'build',
  buid: 'build',
  buil: 'build',
  deubg: 'debug',
  debbug: 'debug',
  reseach: 'research',
  reserach: 'research',
  anaylze: 'analyze',
  explian: 'explain',
  implment: 'implement',
  implemnt: 'implement',
  wrtie: 'write',
  writ: 'write',
  mdoel: 'model',
  modle: 'model',
  sumerize: 'summarize',
  sumarize: 'summarize',
  plz: 'please',
  pls: 'please',
  u: 'you',
  ur: 'your',
}
const shorten = (text, n) => (text.length > n ? text.slice(0, n * 0.65) + ' ' + text.slice(-n * 0.35) : text)
const greeting =
  /^(?:hi|hey|hello|yo|hiya|sup|thanks?|ty|thank you|thx|got it|okay|ok|cool|great|nice|yes|no|good (?:morning|afternoon|evening|night)|how are you)(?: (?:there|you|so much|again|for that|a lot|today|man|friend))?[!.? ]*$/
// Only an entire social message is standalone. “Hey, open my browser” and
// “yes, go ahead” need the same capabilities and context as any other task.
const salutation =
  /^(?:h+i+|h+e+y+|h+e+l+o+|yo+|hiya|howdy|hola|bonjour|salut|hallo|ciao|oi|heyya|你好|您好|早上好|こんにちは|안녕|مرحبا|привет|sup|good (?:morning|afternoon|evening|night)|morning|greetings)(?: (?:there|everyone|(?:my )?friend|man|bro|again|guys|buddy|ai hub|assistant))?(?=[ ,.!?:]|$)/i
export function withoutGreeting(text) {
  return text
    .trim()
    .replace(salutation, '')
    .replace(/^[\s,.!?:]+/, '')
}
function smallTalk(text) {
  const phrase = text
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D.,!?:;~()]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!phrase) return /[👋🙋👍🙏]/u.test(text)
  const rest = phrase.replace(salutation, '').trim()
  return (
    !rest ||
    /^(?:how (?:are|r) (?:you|u)(?: doing)?(?: today)?|how'?s (?:it going|your day|everything)|what'?s up|whatsup|(?:are )?(?:you|u) there|thanks?(?: (?:so much|a lot|again|for that))?|thank you(?: (?:so much|very much|again|for that))?|ty|thx|bye|goodbye)$/.test(
      rest,
    )
  )
}

// Tools is a persistent user preference. The format for requesting an action
// is turn-specific. Only omit it for self-contained language and chat turns.
function needsToolPrompt(task, text, { changes, actions, files, previous, helper }) {
  if (actions.length || changes.length) return true
  if (task.social) return false
  const prompt = normalize(text)
  if (
    /^(?:(?:please|just) )?(?:say|repeat|echo|quote|respond with|reply with|return|output|print)(?: (?:only|exactly|verbatim|this|the following|this json))*[ :]+(?:["“{]|\x60)/.test(
      prompt,
    )
  )
    return false
  if (task.action || task.follow || (task.refers && (previous?.tools || previous?.actions?.length)))
    return true
  const request = withoutGreeting(normalize(unquoted(text)))
  if (
    /^(?:my name is [\p{L}' -]{1,55}|what(?:'s| is) (?:my|your) name|(?:are (?:you|u)|is (?:it|this)) working|what are you up to|can (?:you|u) help(?: me)?|can we (?:talk|chat)|talk to me|i (?:just )?wanted to say (?:hi|hello))[?.! ]*$/u.test(
      request,
    )
  )
    return false
  if (
    /https?:\/\/|www\.|[a-z]:[\\/]|\b[\w-]+\.[a-z][a-z0-9]{0,9}\b|\b(?:my|on here|installed|processes|running|files?|folders?|paths?|directories|directory|clipboard|screen|computer|laptop|desktop|web(?:site|page)?s?|online|internet|browsers?|links?|url|apps?|project|workspace|repo|terminal|shell|powershell|commands?|system|windows|disk|drive|window|battery|cpu|storage|network|volume|tools?|search|look up|look into|find|fetch|research|verify|sources?|citations?|latest|recent|current|today|tonight|now|live|weather|news|forecast|price|time|calendar|download|install|execute|send|upload|print|deploy|compile|build|test|debug|scan|browse|visit|launch|play|schedule|screenshot|connect|turn on|turn off)\b/i.test(
      request,
    )
  )
    return true
  if (task.quick || task.shortChange || task.format) return false
  if (helper && task.tier === 'light') return false
  if (task.codeBlock || files.length || task.tier === 'deep') return true
  if (
    /^(?:(?:please|can you|could you|would you|just) )*(?:who|what|why|when|how|where|which|is|are|do you|does|describe|define|explain|tell me|teach me|give me|translate|spell|rewrite|rephrase|proofread|brainstorm|calculate|solve|write (?:a |an |me )|say|talk|let.s (?:talk|chat))\b/.test(
      request,
    )
  )
    return false
  return task.domain === 'tools' || task.tier !== 'light' || !/[a-z]/.test(request)
}
const revision =
  /^(?:(?:actually|ok|then|please|now)[, ]+)?(?:what if|how (?:would|does) (?:it|that)|rethink|redesign|rework|rebuild|start (?:again|over)|make (?:the whole|it|that)|change (?:that|it)|handle (?:this|that)|add (?:the|support for)|extend|adapt|do it|apply (?:this|that)|same (?:idea|approach))\b/
const systemContext =
  /\b(?:software|multi[\w-]+|system|service|pipeline|index|filesystem|data(?:base|set)|concurrent|protocol|server|architecture|model|rollout|editor|snapshot|state|sync|transaction|algorithm|collaborative|distributed|production|many (?:users|folders|clients))\b/
const shortFollowup =
  /^(?:and (?:now |then )?|also |ok(?:ay)?[, ]+|yes[, ]+|please )?(?:go (?:ahead|on)(?: and .*)?|continue\b.*|carry on\b.*|finish\b.*|keep going\b.*|do (?:that|it|this|the .+|both|all)\b.*|same (?:thing|for|as|but|with)\b.*|try again\b.*|what about\b.*|how about\b.*|the (?:next|last|second|first|other) one\b.*|now (?:do|implement|build|add|fix|write|make|test|use|apply)\b.*|yes|yep|next)[.!? ]*$/
const simpleEdit =
  /\b(?:shorten|condense|fix (?:the )?(?:grammar|spelling|typos?)|spell.?check|proofread (?:just |this )?(?:sentence|line)|make (?:it|that|this|the reply) (?:much |a bit |even |a little )?(?:shorter|briefer|punchier|friendlier|more casual)|in (?:one|1|a) (?:line|sentence)|tl[; ]?dr|just (?:give me )?(?:the )?(?:answer|title|number|headline|command)|bullet points only)\b/
const deepCue =
  /\b(?:zero.downtime|root cause|prove|proof of|counterexample|derive|derivation|invariants?|formally|rigorous(?:ly)?|mathematical induction|asymptotic|race condition|deadlock|concurrent|concurrency|distributed (?:system|data|cache)|replication|fault.tolerant|data loss|backward.compatib\w+|rollback|production.ready|end.to.end|system design|adversarial|comprehensive|multi.step|trade.offs? (?:between|across)|contradictory|conflicting (?:evidence|reports?|accounts?|requirements)|causal (?:analysis|inference)|edge cases|sensitivity analysis|monte carlo|constraint optimization|reconcil\w+|systematic review)\b/
const codeCue =
  /\b(?:code|python|javascript|typescript|rust|react|sql|java|html|css|regex|array|class|function|api|compiler|database|debug\w*|refactor\w*|bug|exception|stack trace|typescript|runtime|http|git|memory leak|deploy\w*|server|migration|repo|codebase|script|algorithm|software|unit tests?|pull request|programming|app|docker|kubernetes)\b/
const mathCue =
  /\b(?:calculate|arithmetic|algebra|geometry|equations?|percent|probability|integral|derivative|theorem|matrix|matrices|triangle|multiply|sum of|divided by|degrees?|polynomial|linear system|prime numbers?|combinatorics|limit of)\b|\d\s*(?:[+*\-×÷/^%=]|times|plus|minus|mod)\s*[\d(]/
const transform =
  /\b(?:plural|singular|punctuate|capitalize|extract|uppercase|lowercase|alphabeti[sz]e|sort|format|count (?:these|the|how)|remove duplicate|convert|csv|json|list (?:all |the )?(?:names|dates|ids|numbers|emails)|reformat|return only|output only|pull out)\b/
const writingCue =
  /\b(?:rewrite|write|draft|compose|translate|rephrase|polish|paragraph|email|poem|story|headline|blurb|essay|caption|summari[sz]e|tone|copyedit|proofread)\b/
const toolsCue =
  /\b(?:open|launch|visit|browse|read|save|rename|show|run|list|go to|create|check|inspect|edit|delete|move|copy|download|install)\b/
const lookup =
  /^(?:in (?:brief|one sentence)[, ]+)?(?:what(?:'s| is| are| was| does|s)|when (?:was|did|is)|where (?:is|was)|who (?:is|was|invented|wrote|discovered)|define|translate|spell|how (?:many|much|old|long)|give me (?:a |the )?(?:definition|capital|name)|name (?:one|the|a))\b/
const actionVerb =
  /\b(?:audit|architect|debug|diagnose|optimi[sz]e|implement|design|build|develop|migrate|refactor|investigate|analy[sz]e|research|evaluate|compare|trace|solve|review|verify|critique|test|predict|fix|propose|plan|write|create|deploy|integrate|validate|explain|recommend)\b/g
const creative =
  /\b(?:blog|article|novel|story|essay|speech|chapter|tutorial|proposal|strategy|lesson plan|presentation|script|report|project plan|roadmap|itinerary)\b/
const multiContext =
  /\b(?:previous|earlier|above|below|last|same|initial|already|again|you (?:just )?(?:said|made|wrote|gave)|our|that plan|those|these|your (?:answer|code|draft|plan))\b/
function identify(text, files, tools) {
  const snippet = shorten(text, 4400)
  const t = normalize(snippet).replace(/[a-z]+/g, (w) => (Object.hasOwn(typoMap, w) ? typoMap[w] : w))
  const d = direct(t)
  const cleared = unquoted(snippet)
  const cmd = direct(cleared).replace(/[a-z]+/g, (w) => (Object.hasOwn(typoMap, w) ? typoMap[w] : w))
  const codeBlock =
    /\x60\x60\x60|(?:^|\n)\s*(?:def|const|function|import|fn)\b|(?:^|\n)\s*class\s+[\w$]+(?:\s*(?:\(|:|\{)|\s+(?:extends|implements)\b)/.test(
      snippet,
    )
  const codeFile = files.some((f) =>
    /\.(?:[cm]?[jt]sx?|py|rs|sql|java|cpp|go|c|h|rb|sh|swift|vue|cs)$/i.test(f.name),
  )
  // Everyday references to a class or a code don't imply programming.
  const classInProse =
    /\b(?:e-?mail|notice|sign|poster|announcement|invitation|course|lesson|teacher|school|student|workshop|attend\w*|enroll\w*|room|classroom|timetable|syllabus|semester|tuition|instructor|starts?)\b/.test(
      cmd,
    ) &&
    !/\b(?:implement|instantiate|define|declare|extend|subclass|constructor|methods?|properties|inherit\w*|object.oriented|class (?:named|called)|(?:write|create|make|design|build) (?:a |the )?(?:new |base |data )?class)\b/.test(
      cmd,
    )
  const codes =
    /\b(?:zip|postal|area|airport|iata|country|currency|discount|promo|verification|tracking|booking|confirmation|access|product|order|two[ -]letter|three[ -]letter) codes?\b/g
  let cues = cmd.replace(codes, 'identifier')
  const identifier = cmd !== cues
  if (identifier) cues = cues.replace(/\b(?:just (?:the )?code|code only)\b/g, 'identifier only')
  if (classInProse) cues = cues.replace(/\bclass\b/g, 'course')
  const sem = semantic(shorten(cues || d || t, 1550))
  const code = codeCue.test(cues) || codeBlock || codeFile
  const math = mathCue.test(cmd)
  const format = transform.test(cmd)
  const writing = writingCue.test(cmd)
  const action = tools && toolsCue.test(cmd)
  const domain =
    action && !code && !math
      ? 'tools'
      : format &&
          !/\b(?:write|implement|debug|build|fix)\b.{0,25}\b(?:program|script|function|parser|query|code|api)\b/.test(
            cmd,
          )
        ? 'extraction'
        : code
          ? 'coding'
          : math
            ? 'math'
            : /\b(?:cite|sources?|research|studies|evidence|references?|verify|literature|latest|today'?s)\b/.test(
                  cmd,
                )
              ? 'research'
              : writing
                ? 'writing'
                : /\b(?:weigh|compare|trade.offs?|analy[sz]e|evaluate|decide|recommend|audit|cause|why)\b/.test(
                      cmd,
                    )
                  ? 'analysis'
                  : identifier
                    ? 'chat'
                    : sem.domain
  const complexity = Array.from(new Set(cmd.match(actionVerb) || [])).length
  const wordCount = cmd.split(/\s+/).length
  const advice =
    /\b(?:safest|best|fastest|most efficient|cheapest|recommend|better (?:than|for)|should i|would you|pros and cons|trade.?offs?|without (?:losing|breaking|causing))\b/.test(
      d,
    )
  const isLookup =
    lookup.test(d) &&
    !advice &&
    wordCount <= 15 &&
    !/\b(?:why|compare|and (?:how|why)|if|given|best|should|would|could|difference|between|happens|steps?|cost of|strategy|explained)\b/.test(
      d,
    )
  // A terse answer can require substantial work. Keep response length
  // independent of the reasoning needed to get there.
  const amounts = d.match(/\d+(?:\.\d+)?/g) || []
  const arithmetic =
    amounts.length >= 2 && /\d\s*(?:[+\-*/÷×^%]|times|minus|plus|divided by|mod|of)\s*[\d(]/.test(d)
  const nontrivialMath =
    arithmetic &&
    (amounts.length > 2 ||
      amounts.some((n) => n.replace('.', '').length >= 4) ||
      (/[×*÷/^%]|\b(?:times|divided by|mod)\b/.test(d) && amounts.every((n) => n.length >= 2)))
  // Treat quantities written in words like digits in relational problems.
  // Multiple references to a group can overlap. Counting them may require
  // reasoning even if the answer is a single short number.
  const quantifiedRelations =
    /\b(?:how many|how much|what (?:is|are) the (?:number|total)|what fraction)\b/.test(cmd) &&
    /\b(?:each (?:of|has|have|gets|receives|owns|contains)|every|all of|shared?|between them|per person|other than|altogether|among|remaining)\b/.test(
      cmd,
    ) &&
    (
      cmd.match(
        /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|hundred|half|twice)\b/g,
      ) || []
    ).length >= 2 &&
    wordCount >= 13
  // A flat charge plus a unit price and quantity needs multiple steps.
  // Keep single-operation questions eligible for a light model.
  const priceCalculation =
    amounts.length >= 3 &&
    /\b(?:per|each|apiece|hourly|split|flat fee|plus)\b/.test(cmd) &&
    /\b(?:costs?|charges?|prices?|pay|owe|spend|bill|fees?|profit)\b|[$€£]\s*\d/.test(cmd) &&
    /\b(?:how (?:much|many)|what (?:does|do|is|will|would|should|are)|calculate|compute|find|work out|total)\b/.test(
      cmd,
    )
  const mathWork =
    priceCalculation ||
    quantifiedRelations ||
    nontrivialMath ||
    /\b(?:probability|inequalit(?:y|ies)|polynomial|factorial|equation|permutation|combinations?|derivative|integral|triangle|circumscrib\w*|area of|solve for|total cost|how many (?:possible|different|ways|integers)|percentage|rate of change)\b/.test(
      cmd,
    ) ||
    /\b(?:find|solve|calculate|compute|evaluate)\b.{0,70}(?:\b\w\([^\)]+\)|\^|[<=>].*\d)/.test(d)
  const simpleMath =
    /^(?:compare |which (?:is|number is) (?:larger|bigger|smaller).{0,4})?[-.\d]+ (?:and|vs|or|versus) [-.\d]+[?!., ]*(?:which is (?:larger|bigger|smaller))?[?. ]*$/.test(
      cmd,
    ) ||
    (/^(?:(?:calculate|compute|what(?: is|'s|s)|evaluate|solve|find) )?[\d.,()\s%+\-*/×÷^=]+(?: (?:plus|minus|times|divided by|of) [\d.,%]+)?[?! .]*$/.test(
      d,
    ) &&
      /\d/.test(d) &&
      wordCount < 10)
  const contextual =
    shortFollowup.test(t) ||
    revision.test(t) ||
    (wordCount < 22 &&
      (multiContext.test(cmd) ||
        /^(?:fix|rewrite|explain|make|improve|shorten|expand|summari[sz]e|change|turn|revise|try|translate|add|remove|apply|use|do) (?:it|this|that|those|them|the|a)\b/.test(
          cmd,
        )))
  const social = smallTalk(t)
  const quick =
    social ||
    greeting.test(t) ||
    (simpleMath && !nontrivialMath) ||
    (/^(?:repeat|echo|say|reply with|respond with|print|output)(?: exactly| only)?\s.{1,70}$/.test(d) &&
      !/[+*/=]|\b(?:calculate|solve|answer|json|result|after)\b/.test(d))
  const planWork =
    /\b(?:design|implement|build|deploy|migrate|refactor|architect|audit|optimi[sz]e|fix|debug|develop|investigate|review|troubleshoot|test)\b/.test(
      cmd,
    )
  const investigate =
    /\b(?:why|debug|diagnose|find|fix|resolve|stop|avoid|prevent|explain)\b/.test(cmd) &&
    /\b(?:corrupt\w*|race condition|leaks? memory|memory leaks?|data loss|deadlock\w*|production (?:failure|log\w*)|out of memory|crash\w* (?:intermittently|under load))\b/.test(
      cmd,
    )
  const researchWork =
    domain === 'analysis' ||
    domain === 'research' ||
    /\b(?:effect|outcome|whether|assess|evaluate|compare|test|study)\b/.test(cmd)
  const specialAnalysis =
    researchWork &&
    wordCount >= 17 &&
    /\b(?:cohorts?|bias|sample|experimental|observational|forecasts?|forecasting|causality|measurement|selection effects?|evidence|estimating|statistical|methodology|benchmark|assumptions|confound\w*|uncertainty|simulat\w*)\b/.test(
      cmd,
    )
  const resourceLimited =
    code &&
    /\b(?:write|implement|design|build|handle|process|parse|optimi[sz]e|support|develop|solve)\b/.test(cmd) &&
    /\b(?:(?:constant|bounded|logarithmic) (?:time|space|memory)|without (?:loading|buffering|storing|holding) (?:the )?(?:entire|whole|full)|single pass|strict memory limit)\b/.test(
      cmd,
    ) &&
    /\b(?:arbitrary|partial|broken|missing|chunks?|incomplete|unbounded|malformed|stream\w*|outside|billion|million|duplicate\w*|nested|worst case|concurrent\w*)\b/.test(
      cmd,
    )
  const constraintWork =
    resourceLimited ||
    (/\b(?:design|develop|implement|build|redo|rethink|rework|revise|derive|solve|plan|walk thr(?:ough|u))\b/.test(
      cmd,
    ) &&
      /\b(?:recover|power (?:loss|cuts?)|failure|despite|crash|capacity|constraint|undo|simultaneously|complexity|at most|minimi[sz]es?|maximi[sz]es?|multiuser|dependencies)\b/.test(
        cmd,
      ) &&
      wordCount >= 12)
  const demand = workload(cmd, { code, files, codeBlock, wordCount, mathWork, format, planWork })
  const form = deliverable(cmd)
  // Topic similarity alone often promotes a long personal preamble to
  // the most expensive model. Look for a second signal of actual work.
  const depthEvidence =
    complexity >= 2 ||
    planWork ||
    mathWork ||
    codeBlock ||
    demand.implementation ||
    files.length > 0 ||
    /\b(?:redesign|ensure|guarantee\w*|recover\w*|bounded|memory|idempoten\w*|arbitrary|feasib\w+|incompatib\w*|equivalen\w*|causality|disaster|evacuat\w*|earthquake|tsunami|regulations?)\b/.test(
      cmd,
    ) ||
    /\b(?:risk\w*|consequences?|emergency|urgent|medicat\w*|dosage|symptoms?|diagnos\w*|treatment|injur\w*|allerg\w*|prescri\w*|medical|health|pregnan\w*|legal|financ\w*|invest\w*|taxes|lawsuit|unsafe|threat\w*|danger\w*|privacy|safety|security|sensitive|irreversible|harm\w*|crisis|suicid\w*|abuse\w*)\b/.test(
      cmd,
    ) ||
    /\b(?:plan|strategy|propos\w*|solve|argu\w+|infer\w*|calculate|determine|synthesi[sz]e|analy[sz]\w*|algorithm|logic|constraints?|dependencies|timeline|predict\w*|performance|research|assum\w*|schedule|multiple|trade.off\w*|compare|understand why|caus\w+|in detail|in.depth|step.by.step|everything|given (?:all|these)|without|at (?:most|least)|must|simultaneous\w*|conflicting)\b/.test(
      cmd,
    )
  const substantial =
    demand.interacting ||
    demand.engineering ||
    constraintWork ||
    deepCue.test(cmd) ||
    specialAnalysis ||
    investigate ||
    (/\b(?:build|implement|develop|design|create)\b/.test(cmd) &&
      ((/\b(?:editor|compiler|interpreter|language|renderer|dashboard|client|solver|workbench|integration|plugin|database|framework|emulator|scheduler|simulator|platform|website|pipeline|extension|webapp|operating system)\b/.test(
        cmd,
      ) &&
        (wordCount > 8 || cmd.includes(' with '))) ||
        (cmd.match(/,/g) || []).length >= 3)) ||
    (/\b(?:migrate|refactor|architect|redesign|audit|implement|build|debug|diagnose|investigate|optimi[sz]e|design)\b/.test(
      cmd,
    ) &&
      (code ||
        /\b(?:architecture|system|database|framework|experiment|pipeline|application|platform|migration|app|engine|product|simulator|plan|strategy|workflow|multi\w+|protocol|performance|business|platform|project|service)\b/.test(
          cmd,
        ))) ||
    /\b(?:implement|build|make|create|ship|develop)\b.{0,70}\b(?:complete|entire|full|production|web|desktop|mobile|multiplayer|3d|real.time|working|cross.platform)\b.{0,50}\b(?:app|site|application|game|platform|system|service|product|demo|tool|simulation|website)\b/.test(
      cmd,
    ) ||
    (complexity >= 3 && wordCount > 12) ||
    (complexity >= 2 && wordCount >= 24) ||
    (codeBlock && planWork && snippet.length > 500) ||
    (/\b(?:sources|citations|evidence|studies)\b/.test(cmd) &&
      /\b(?:synthesi[sz]e|evaluate|cross.check|investigate|research|reliability|bias|compare|assess)\b/.test(
        cmd,
      )) ||
    (sem.tier === 'deep' &&
      depthEvidence &&
      sem.scores.deep > 0.47 &&
      (wordCount >= 24 || complexity >= 2 || planWork || (sem.scores.deep > 0.72 && wordCount >= 10)))
  const shortChange =
    (form.recode &&
      !codeBlock &&
      !files.length &&
      !demand.implementation &&
      !demand.engineering &&
      !deepCue.test(cmd)) ||
    demand.editing ||
    (!demand.implementation &&
      !demand.trace &&
      !demand.multipleFields &&
      (simpleEdit.test(cmd) ||
        /\b(?:shorter(?: (?:pls|please))?$|make (?:it|that|this) (?:under |exactly |about |at most )?(?:\d+|one|two|three|four|five|six|ten) (?:words?|lines?|sentences?)|(?:give me |suggest )?(?:just |only )(?:a |the |one )?(?:name|title|heading|headline|subject line|tagline)|(?:one|single)[ -]sentence summary|(?:a |the )?title only)\b/.test(
          t,
        )) &&
      !mathWork &&
      !/\b(?:reason|derive|solve|calculate|proof|prove|show your work|first|then)\b/.test(cmd))
  const openEnded =
    /\b(?:ways to|ideas for|alternatives|options|how to|different ways|help me|advise|schedule|itinerary|routine|plan (?:a|my|for)|make me (?:a|an)|suggest)\b/.test(
      cmd,
    )
  const briefLanguage =
    /\b(?:past|present|future) tense\b|\b(?:a |one )?(?:rhyme|synonym|antonym) for\b|\bhow do (?:you|i|we) spell\b|\b(?:remove|strip|fix) (?:the )?(?:extra |double |trailing )?(?:spaces|whitespace|commas|line breaks)\b|\b(?:turn|make|convert) (?:this|it|that) (?:into )?(?:a |an )?(?:question|statement|negative|command|title|headline)\b/.test(
      cmd,
    ) &&
    wordCount <= 15 &&
    text.length < 290
  const routineFormat =
    !openEnded &&
    !writingCue.test(cmd.replace(/translate/g, '')) &&
    !/\b(?:sort (?:it|that) out|find (?:the |a )?(?:issue|bug|error)|console\.log)\b/.test(cmd) &&
    !/\b(?:sort|group|format|table)\b.{0,70}\b(?:and|into|by|where|without|also|according)\b/.test(cmd) &&
    !/\b(?:function|program|website|dropdown|component|html|algorithm|app|script)\b/.test(cmd) &&
    (format || /\b(?:translate|spelling|typos?|punctuation|grammar|synonym|antonym)\b/.test(cmd)) &&
    wordCount < 23 &&
    !/\b(?:schema|multiple|nested|validate|ambiguous|complex|explain|infer|missing|for each|group by|join|merge|calculate|deduplicat\w*|function|algorithm|code)\b/.test(
      cmd,
    )
  const trivialTool =
    /^(?:open|minimize|maximize|close|switch to|launch|visit|show|list|read|run|set (?:a |an |the )?(?:alarm|timer)|copy .{1,40} (?:to|onto) (?:the |my )?clipboard)\b/.test(
      cmd,
    ) &&
    wordCount < 10 &&
    !/\b(?:and|then|compare|debug|why|verify|fix)\b/.test(cmd)
  const simpleExample =
    wordCount < 28 &&
    !demand.engineering &&
    !demand.interacting &&
    !constraintWork &&
    /\b(?:simple|basic|tiny|short|one.line|example|hello world)\b/.test(cmd) &&
    !deepCue.test(cmd) &&
    complexity <= 1
  const dataLength = files.reduce((n, f) => n + (f.text?.length || f.size || 0), 0)
  let tier = 'standard'
  if (
    quick ||
    (/^continue (?:this|the) (?:sequence|pattern)\b/.test(cmd) && /\d/.test(cmd) && wordCount <= 13) ||
    (/\b(?:noun|verb|adjective|adverb|singular|plural)\b/.test(cmd) && wordCount < 19 && !planWork)
  )
    tier = 'light'
  else if (isLookup && !codeBlock && !files.length && !/\b(?:find|solve|prove|calculate|derive)\b/.test(cmd))
    tier = 'light'
  else if (substantial && !simpleExample && !(shortChange && !planWork)) tier = 'deep'
  else if (
    (trivialTool || briefLanguage || routineFormat || shortChange) &&
    !codeBlock &&
    dataLength < 1600 &&
    text.length < 900
  )
    tier = 'light'
  else if ((complexity >= 2 || planWork || domain === 'analysis') && dataLength + text.length > 9000)
    tier = 'deep'
  else if (
    /\b(?:make|turn|bug|issue|error|explain|why|how (?:do|does|can|to|would)|teach|summari[sz]e|rewrite|draft|plan|generate|describe|assess|recommend|analy[sz]e|evaluate|design|write|create|compare|solve|review|fix|calculate|help|prepare)\b/.test(
      cmd,
    ) ||
    advice ||
    openEnded ||
    creative.test(cmd) ||
    codeBlock ||
    files.length ||
    t.length > 200
  )
    tier = 'standard'
  else if (sem.tier === 'light' && sem.scores.light > sem.scores.standard + 0.025 && wordCount < 19)
    tier = 'light'
  else if (wordCount <= 5 && domain === 'chat' && !creative.test(cmd)) tier = 'light'
  if (
    tier === 'light' &&
    !quick &&
    !shortChange &&
    /(^|\W)(?:const|let|var|def|function)\s+\w+|\bfor\s+\w+\s+in\b|console\.log\(/.test(d)
  )
    tier = 'standard'
  if (tier === 'light' && dataLength > 2400 && !quick) tier = 'standard'
  const definition =
    /^(?:what (?:is (?:a |an )?|does (?:the word )?)|define )[\p{L}\- ]{1,44}(?: mean)?[?.! ]*$/u.test(d) &&
    !/\b(?:why|how|between|best|better|happens|safest|fastest|should|way|happening|what if)\b/.test(d)
  const plainTransform =
    !files.length &&
    !codeBlock &&
    t.length < 320 &&
    !mathWork &&
    !substantial &&
    (/\b(?:a )?(?:short|brief|quick|one.line) (?:greeting|tagline|caption|title|headline|line|salutation|subject line)\b/.test(
      d,
    ) ||
      /\b(?:repeat|copy|echo|return|extract)\s+(?:only |just |exactly )?(?:the |this )?(?:id|number|title|name|word|line|code|reference)\b/.test(
        d,
      ) ||
      /^(?:how (?:do|can) i|what(?:'s| is) (?:the )?(?:function|syntax) (?:for|to)) (?:get |print |check |find )?(?:the )?(?:size|length|type|first (?:item|element)|last (?:item|element)) (?:of|in)\b/.test(
        d,
      ))
  const easyPhrase =
    !planWork &&
    !substantial &&
    !code &&
    !files.length &&
    wordCount < 20 &&
    (/^(?:what does .{1,42} mean|what is the meaning of .{1,34}|(?:give me|name|write|list) (?:one|two|three|a few|\d) (?:words?|names?|rhymes?) (?:that rhyme|for|with|starting|ending))\b/.test(
      d,
    ) ||
      /^\D{0,18}\d{1,2}:\d{2}\s*(?:plus|minus|\+|\-)\s*\d{1,3} (?:minutes?|hours?)[.? !]*$/.test(d))
  if (plainTransform || easyPhrase || demand.lookup || demand.editing) tier = 'light'
  if (
    !deepCue.test(cmd) &&
    !files.length &&
    !codeBlock &&
    wordCount <= 21 &&
    /\b(?:team|ais?|agents|models)\b/.test(d) &&
    (/\b(?:shortening|shorten|rephrasing|rephrase|translate|proofread)\b/.test(d) ||
      (/\b\d{1,2} (?:divided by|times|plus|minus|[+*-]) \d{1,2}\b/.test(d) && amounts.length === 2))
  )
    tier = 'light'
  if (
    tier === 'light' &&
    /\b(?:diff(?:erence)?s? between|which (?:is|one is) better|pros and cons|how does .+ compare)\b/.test(
      cmd,
    ) &&
    !simpleMath
  )
    tier = 'standard'
  if (
    researchWork &&
    /\b(?:deriv\w+|model\w*|fit|optimi[sz]\w*)\b/.test(cmd) &&
    /\b(?:censor\w+|confound\w*|causal|forecast\w*|selection bias)\b/.test(cmd) &&
    wordCount >= 18
  )
    tier = 'deep'
  if (
    !social &&
    !plainTransform &&
    !easyPhrase &&
    !demand.lookup &&
    !shortChange &&
    !quick &&
    tier === 'light' &&
    ((mathWork && !definition) ||
      (code &&
        /\b(?:code|script|program|regex|sql|debug|write|implement|what if|convert|parse|change|use|function|database|replace)\b/.test(
          cmd,
        ) &&
        !/^(?:what (?:is|does)|define|name|which (?:command|method)|syntax for)\b/.test(d)) ||
      /\b(?:what if|how would|what happens|can you explain|point of view|perspective|trade.?offs?)\b/.test(
        d,
      ) ||
      (/\b(?:each|remaining|in total|altogether|combined|how many)\b/.test(cmd) && amounts.length >= 2))
  )
    tier = 'standard'
  if (
    !shortChange &&
    !quick &&
    substantial &&
    !simpleExample &&
    (mathWork || deepCue.test(cmd) || constraintWork || investigate)
  )
    tier = 'deep'
  if ((demand.implementation || demand.trace || demand.multipleFields) && tier === 'light') tier = 'standard'
  if (
    !demand.lookup &&
    !demand.editing &&
    tier === 'light' &&
    /\b(?:folders|documents|spreadsheets|records|pages|photos|sources|files|reports|slips|tickets|invoices)\b/.test(
      cmd,
    ) &&
    wordCount > 10 &&
    /\b(?:and|each|every|originals?|multiple|by|per|preserve|keep|as written)\b/.test(cmd)
  )
    tier = 'standard'
  if (
    tier === 'light' &&
    /\b(?:find|verify|check|validate|compare)\b.{0,50}\b(?:source|origin|evidence|original|claim|quote)\b/.test(
      cmd,
    ) &&
    /\b(?:verify|wording|matches|check|whether|accurate|reliable)\b/.test(cmd)
  )
    tier = 'standard'
  if ((demand.engineering || demand.interacting || demand.reconciliation) && !social && !shortChange)
    tier = 'deep'
  if (
    !files.length &&
    !code &&
    !mathWork &&
    amounts.length === 2 &&
    wordCount <= 16 &&
    /\b(?:per|each|every|total|altogether|in all|how many (?:are )?left)\b/.test(cmd) &&
    !/\b(?:percent|increase|discount|when|if|except|after|before|at least|at most|average)\b/.test(cmd) &&
    amounts.every((n) => /^\d{1,2}$/.test(n))
  )
    tier = 'light'
  // A short, verifiable output is the kind of work measured by the local
  // answer checks. Do not apply those scores to open-ended chats.
  // Several digits in a pasted label are often identifiers, not arithmetic.
  // A single field copied from supplied text is different from deriving one.
  const fieldLookup =
    !files.length &&
    !codeBlock &&
    !action &&
    !substantial &&
    !demand.trace &&
    wordCount <= 54 &&
    text.length < 430 &&
    /\b(?:what(?:'s| is)|which|extract|copy|give me|return|pull out)\s+(?:only |just )?(?:the )?(?:[\w-]+ ){0,2}(?:sku|id|reference|code|identifier|postal code|zip|tracking number|serial number|order number|email address)\b/i.test(
      cmd,
    ) &&
    /(?:\d|[|:;@])/.test(cmd) &&
    !/\b(?:sum|total|latest|earliest|largest|smallest|first or last|greater|average|sort|compute|calculate|convert|between|compare|explain|check whether|valid|deduplicat\w*|source code|program|script|function|regex|implementation|debug|why|which of|how many|formula)\b/.test(
      cmd,
    )
  if ((demand.diagnosis || demand.explanation || demand.composing) && !quick && !social && tier === 'light')
    tier = 'standard'
  if (!files.length && !codeBlock && !action && !quick) {
    // Familiar deliverables can still merit the strongest route if the task
    // actually requires research, a proof, optimization or competing constraints.
    const needsDepth =
      deepCue.test(cmd) ||
      demand.engineering ||
      demand.reconciliation ||
      constraintWork ||
      specialAnalysis ||
      investigate ||
      /\b(?:verify|audit|conflicts?|independent sources|citations?|counterarguments?|reliable sources|multiple perspectives|synthesi[sz]e|evaluate the evidence|diagnose|evaluate competing)\b/.test(
        cmd,
      )
    if (form.optimize) tier = 'deep'
    else if (form.styleEdit && !needsDepth) tier = 'light'
    else if (
      form.routineFunction &&
      !demand.engineering &&
      !demand.interacting &&
      !deepCue.test(cmd) &&
      !investigate &&
      !specialAnalysis &&
      !demand.reconciliation
    )
      tier = 'standard'
    else if (form.recode && !needsDepth && !demand.implementation) tier = 'light'
    else if (!needsDepth && !planWork && (form.critique || form.prose)) tier = 'standard'
    else if (
      !needsDepth &&
      form.sourceTask &&
      !demand.trace &&
      !demand.implementation &&
      !/\b(?:derive|compute|calculate|prove|verify|analyze why|reconcile|optimi[sz]e|forecast|rank by|identify the cause)\b/.test(
        cmd.slice(0, 260),
      ) &&
      tier === 'deep' &&
      cmd.length < 4500
    )
      tier = 'standard'
    else if (
      !needsDepth &&
      !demand.interacting &&
      !demand.trace &&
      wordCount <= 100 &&
      ((form.boundedCopy && !shortChange) || (form.explain && !mathWork && !demand.implementation))
    )
      tier = 'standard'
  }
  if (
    fieldLookup ||
    (identifier &&
      !code &&
      !action &&
      !files.length &&
      wordCount <= 18 &&
      /\b(?:what(?:'s| is|s)|which|give me|tell me|name)\b/.test(cmd) &&
      !/\b(?:why|explain|compare|best|how|difference|use|if|should)\b/.test(cmd))
  )
    tier = 'light'
  if ((priceCalculation || quantifiedRelations) && !fieldLookup && tier === 'light') tier = 'standard'
  if (
    tier === 'light' &&
    /\b(?:equations?|inequalit\w*)\b/.test(cmd) &&
    /\b(?:rearrange|simplify|substitute|combine|rewrite)\b/.test(cmd)
  )
    tier = 'standard'
  const checkable =
    !social &&
    !action &&
    !files.length &&
    !openEnded &&
    (!creative.test(cmd) ||
      /\b(?:translate|word for|(?:program|script) (?:outputs?|prints?)|(?:print|output|return) (?:only|just)|code (?:print|output))\b/.test(
        cmd,
      )) &&
    (fieldLookup ||
      arithmetic ||
      mathWork ||
      simpleMath ||
      format ||
      demand.trace ||
      demand.multipleFields ||
      (amounts.length > 1 &&
        /\b(?:time|numbers?|total|hours?|minutes?|times|units|calculate|price|weigh\w*)\b/.test(cmd)) ||
      /\b(?:translate|word for|what (?:does|will).{0,60}print|which value|in order|comma.separated|tracking (?:id|code)|(?:reply|return|give|output|write|respond) (?:with )?(?:only|just)|(?:answer|result|name|number|word|time|list|fraction|code) (?:alone|only))\b/.test(
        cmd,
      ))
  // A small edit or one line of copy is usually quick to produce.
  // Never infer cheap reasoning from a short requested answer alone.
  const compactWork =
    !action &&
    !files.length &&
    !code &&
    !mathWork &&
    !arithmetic &&
    !planWork &&
    !demand.interacting &&
    !demand.reconciliation &&
    !demand.multipleFields &&
    wordCount <= 44 &&
    (demand.lookup ||
      demand.editing ||
      (writing &&
        /\b(?:(?:one|1)[ -](?:sentence|line)|caption|short (?:note|message|email|post)|subject line)\b/.test(
          cmd,
        )))
  return {
    tier,
    compactWork,
    checkable,
    fieldLookup,
    quantifiedRelations,
    domain: fieldLookup
      ? 'extraction'
      : quick && !simpleMath
        ? 'chat'
        : arithmetic || (mathWork && !code && !writing)
          ? 'math'
          : domain,
    contextual,
    follow: shortFollowup.test(t),
    shortChange,
    action,
    social,
    quick,
    format,
    codeBlock,
  }
}

export function inspectTask({
  text,
  files = [],
  actions = [],
  changes = [],
  tools = false,
  previous,
  helper = false,
  actionResult,
  returning = false,
}) {
  const original = text
  if (!smallTalk(normalize(text))) text = requestBody(text)
  let task = identify(text, files, tools)
  const wording = direct(unquoted(text))
  const correction = wording.replace(
    /^(?:(?:no|nope|nah|sorry|wait|still|actually|well|again|ok(?:ay)?|but)[, .!]+)*/,
    '',
  )
  const repair =
    !!previous &&
    !helper &&
    (/^(?:wrong|incorrect|not right|not correct|doesn'?t work|didn'?t work|try again|you (?:missed|forgot|got .{0,20}wrong|made a mistake|misunderstood|misread|messed up))\b/.test(
      correction,
    ) ||
      /^(?:(?:this|that|it)(?:'s|s)?\s+|(?:(?:the|that|this|your) )?(?:answer|reply|result|code|math|calculation) )(?:(?:answer|result|code|reply|calculation) )?(?:(?:is|was|looks|seems) )?(?:still )?(?:wrong|incorrect|broken|off|not right|not correct|isn'?t right|isn'?t correct|doesn'?t (?:work|make sense|add up)|didn'?t work)\b/.test(
        correction,
      ))
  let refers =
    !!previous &&
    (task.contextual ||
      returning ||
      repair ||
      task.shortChange ||
      /^(?:what if|why did|now (?:tell|rewrite|update)|same (?:problem|task|request)|explain the (?:trade.?off|reason)|what happens if)\b/.test(
        wording,
      ))
  if (refers) {
    const earlier = previous.profile || identify(previous.text || '', previous.files || [], previous.tools)
    if (
      revision.test(normalize(text)) &&
      !task.shortChange &&
      (earlier.tier === 'deep' || systemContext.test(previous.text || '')) &&
      /\b(?:what if|incremental|still|must|account for|offline|redesign|across|support|multiple|whole|rethink|redo|optimi[sz]e|edge cases|update|rebuild|backward)\b/i.test(
        text,
      )
    ) {
      task.tier = 'deep'
      task.domain = earlier.domain
    } else if (task.follow && !task.shortChange) {
      if (earlier.tier === 'deep' || task.tier === 'deep') task.tier = 'deep'
      else if (earlier.tier === 'standard') task.tier = 'standard'
      task.domain = earlier.domain
    } else if (
      earlier.tier === 'deep' &&
      !task.shortChange &&
      /\b(?:it|that|those|them|again|same|above|this)\b/i.test(text) &&
      /\b(?:fix|improve|test|implement|extend|expand|complete|resolve|verify|optimi[sz]e|add|apply)\b/i.test(
        text,
      )
    ) {
      task.tier = 'deep'
      task.domain = earlier.domain
    }
  }
  if (refers && !task.shortChange && !task.social) {
    const earlier = previous.profile || identify(previous.text || '', previous.files || [], previous.tools)
    if (repair) {
      task.tier = earlier.tier === 'light' && task.tier !== 'deep' ? 'standard' : 'deep'
      task.domain = earlier.domain
      task.repair = true
      task.quick = false
    } else if (
      (returning ||
        /^(?:what if|same (?:problem|task)|what happens if|do the same|(?:now )?change it|(?:now )?update it)\b/.test(
          wording,
        )) &&
      earlier.tier === 'deep' &&
      !task.quick &&
      /\b(?:implement|design|update|redo|build|fix|continue|rethink|what if|what happens|offline|support|problem|test|prove|verify|finish|resume|carry on|go ahead|add|edge case|deploy|rework)\b/.test(
        wording,
      )
    ) {
      task.tier = 'deep'
      task.domain = earlier.domain
    }
  }
  if (
    refers &&
    !task.shortChange &&
    /\b(?:what if|suppose|same (?:thing|problem|plan)|account for)\b/.test(wording) &&
    /\b(?:constraints?|routes?|capacity|deadline|failures?|delivery|deliveries|conflicts?|schedule|resources|limits?)\b/.test(
      wording,
    ) &&
    /\b(?:up to|at least|at most|simultaneous\w*|only|twice|every|multiple|each)\b/.test(wording)
  )
    task.tier = 'deep'
  if (changes.length) {
    const updates = changes.join('\n')
    const change = identify(updates, files, tools)
    if (
      /^(?:instead[, ]|forget (?:that|it)|never ?mind|start over|scratch that|new task)/i.test(changes.at(-1))
    )
      task = identify(changes.at(-1), files, tools)
    else if (change.tier === 'deep' || task.tier === 'light') task = change
  }
  if (
    helper &&
    task.tier !== 'deep' &&
    (/\b(?:status|progress|how far|how much longer|how(?:'s| is) it going|done yet|what have you|so far|are you (?:doing|working)|eta|finished)\b/i.test(
      text,
    ) ||
      task.tier === 'light')
  ) {
    task.tier = 'light'
    task.domain = 'chat'
  }
  if (
    actionResult &&
    /^(?:app|browser|write)$/.test(actionResult.type) &&
    !/\b(?:then|next|after|also|verify|test|debug|check|investigate|audit|review|continue|finish|explain|analy[sz]e|fix|run|summari[sz]e|multiple|each|every)\b/i.test(
      [text, ...changes].join(' '),
    )
  ) {
    task = { ...task, tier: 'light', domain: 'chat', quick: true, action: false, confirmation: true }
  }
  const prompt = normalize(unquoted(changes.at(-1) || text))
  const detail =
    /\b(?:think (?:very )?(?:hard|deeply|carefully)|use (?:your |the )?(?:strongest|smartest|best|most (?:capable|powerful)) (?:model|ai)|take (?:all )?your time|go (?:very )?deep|maximum (?:reasoning|effort))\b/.test(
      prompt,
    )
  const economy =
    /\b(?:save (?:my )?tokens?|minimi[sz]e (?:cost|tokens?)|use (?:a |the )?(?:cheap|cheapest|small|smallest|fast|fastest|lightweight) (?:ai|model)|as (?:cheaply|quickly) as (?:possible|you can)|low.cost|token.efficient)\b/.test(
      prompt,
    )
  if (detail) task.tier = 'deep'
  else if (!files.length && !changes.length && !actions.length && !helper && !actionResult) {
    const linked = refineEffort(task, { text, wording, previous, refers })
    if (linked) refers = true
  }
  const social = task.social && !files.length && !changes.length && !actions.length
  const profile = { ...task, social, refers, helper, tools, economy }
  if (!detail && !files.length && !changes.length && !actions.length && !helper && !actionResult)
    calibrateDialogue(profile, text, previous)
  profile.toolPrompt =
    tools && needsToolPrompt(profile, original, { changes, actions, files, previous, helper })
  return profile
}
