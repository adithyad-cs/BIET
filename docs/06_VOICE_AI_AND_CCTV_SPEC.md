# 06 — Voice AI, Knowledge Base and CCTV Crowd Intelligence

**Status:** v3.0 (app 3.0.0, dataset 3.0.0) · **Date:** 2026-12-23
**Depends on:** `01`, `03`, `04`, `05` · **Implements:** FR-V-*, FR-C-*, SRS-12, SRS-13, SRS-14
**Code owners (Step 2):** `public/voice.js` (intent engine + speech controller), `data/knowledge-base.json`, `public/cctv.js` (webcam counter, sliders, hazards)

---

## 1. Principles

| # | Principle | Consequence |
|---|---|---|
| V1 | **Text first** | Every voice capability also works from a typed box (FR-V-03). Speech recognition is an optional input method, never a dependency |
| V2 | **Deterministic, explainable understanding** | The intent engine is a rule-plus-fuzzy-matching scorer in plain JavaScript. It uses no cloud NLU and no language model. The same input always gives the same parse, and every decision can be traced to a lexicon entry (§4) |
| V3 | **One resolver** | Places are resolved by the same normalisation and ranking used by the search box and `GET /api/nodes` (§4.5, `04` §4.5) |
| V4 | **Facts only from data** | Places come from the graph (`03`). Placement and campus facts come only from `data/knowledge-base.json`, each with a provenance block (§5). The assistant never states a fact that is not in one of the two |
| V5 | **Safety outranks everything** | Emergency phrases win over every other intent (§4.4 rule R1). Voice never *sends* an SOS by itself; it opens the SOS control, which the user presses (§4.1) |
| V6 | **Vision stays on the device** | Webcam frames are analysed in the browser and discarded. Only a density number can leave the device: as the zone's value in live scope, or inside this browser's own route requests in simulation scope (§6.6). Frames, images and boxes never leave |

## 2. Voice architecture

```mermaid
flowchart LR
  MIC["Mic tap"] --> STT["Web Speech API<br/>SpeechRecognition<br/>en-IN | kn-IN, 3 alternatives"]
  TXT["Typed text"] --> N
  STT --> N["Normalise §4.2<br/>NFC, lowercase, digits"]
  N --> T["Transliterate §4.3<br/>Kannada → loose Latin"]
  T --> P["Phonetic key §4.4"]
  P --> NUM["Numbers §4.6<br/>words → digits"]
  NUM --> SC["Intent scorer §4.4<br/>lexicon phrases"]
  NUM --> EN["Place finder §4.5<br/>rooms, names, aliases, categories"]
  SC --> D["Decision rules R1–R8"]
  EN --> D
  D --> RES["Resolver<br/>router.nearest()"]
  RES --> ACT["Dispatch to navigator store"]
  ACT --> RSP["Response templates §4.8<br/>EN / KN"]
  RSP --> TTS["speechSynthesis §3.3"]
  RSP --> CARD["Answer card (always)"]
```

`public/voice.js` has two parts:

| Part | Environment | Exports | Tested by |
|---|---|---|---|
| `VoiceIntent` (UMD, pure functions, no DOM) | Browser and Node | `version`, `normalize(text)`, `transliterate(text)`, `phoneticKey(token)`, `tokenize(text)`, `buildIndex(graph, kb)`, `parse(input, index, ctx)`, `rankPlaces(q, index)` (§4.5.2), `searchPlaces(text, index, limit)` (normalises `text`, ranks it with `rankPlaces`, drops transit nodes below the prefix level as `04` §4.5 requires, and keeps the first `limit`, default 8; used by `GET /api/nodes?q=` and the navigator search box), `LEXICON`, `CATEGORIES`, and the answer helpers of §4.8: `VOICE_TEXT`, `format(key, lang, vars)`, `placeName(node, lang)`, `shortName(name)`, `landmarkOf(graph, code)`, `floorRooms(graph, floorCode, lang)`, `placeList(graph, codes, lang)` | `tests/voice-intents.test.js` |
| `VoiceController` (browser only) | Browser | `attach(host)` (the navigator passes its state and actions), `open()`, `close()`, `listen()`, `stop()`, `ask(text)`, `speak(textEn, textKn)`, `cancelSpeech()` | Manual and E2E checks (`07`) |

`parse()` accepts a string or an array of STT alternatives and returns the best parse (§4.4 rule R8):

```text
ParseResult = {
  intent:     'NAVIGATE' | 'WHERE_IS' | 'EMERGENCY_EXIT' | 'SOS' | 'STOP' | 'CANCEL_ROUTE'
            | 'ACCESSIBLE_ON' | 'ACCESSIBLE_OFF' | 'PLACEMENT_INFO' | 'CAMPUS_INFO' | 'FLOOR_INFO'
            | 'LANGUAGE_KN' | 'LANGUAGE_EN' | 'REPEAT' | 'NEXT_STEP' | 'PREV_STEP' | 'HELP' | 'UNKNOWN',
  confidence: number,             // 0–1, two decimals
  tokens:     string[],           // phonetic-key tokens after number normalisation
  target:     null | { codes: string[],
                       match: 'room'|'exact'|'category'|'prefix'|'token_prefix'|'fuzzy'|'context',
                       category: string|null, span: [start, length] | null },   // span null when match = 'context' (§4.7)
  profile:    null | 'accessible' | 'standard',   // modifier, see R5
  floor:      null | floor_code,                  // FLOOR_INFO, WHERE_IS without target
  facet:      null | 'OVERVIEW'|'HIGHEST'|'AVERAGE'|'CSE'|'RECRUITERS'|'CONTACT',  // PLACEMENT_INFO
  anaphora:   boolean,            // "take me there": target comes from context (§4.7)
  matched:    { [intent]: string[] }   // lexicon phrases that fired (for the debug view and tests)
}
```

## 3. Speech input and output

### 3.1 Speech-to-text (Web Speech API)

| Setting | Value |
|---|---|
| Constructor | `window.SpeechRecognition \|\| window.webkitSpeechRecognition`. If neither exists, the mic buttons are not rendered and the voice panel opens in typed mode (FR-V-03, NFR-10) |
| `lang` | `en-IN` or `kn-IN`, from the voice panel's language chip. The default is the UI language (`05` §7.3.7) |
| `interimResults` | `true`. Interim text is shown live in the panel |
| `maxAlternatives` | `3`. All final alternatives go to `parse()`, which keeps the best (§4.4 R8) |
| `continuous` | `false`. One utterance per tap |
| Maximum listening time | 10 s, then `stop()` |
| Barge-in | Starting the mic first calls `speechSynthesis.cancel()`, so the recogniser never hears the app's own voice |
| Second tap while listening | `stop()`: the speech so far is finalised and parsed |

**Errors** (`SpeechRecognitionErrorEvent.error`):

| Error | Panel message (EN) | Panel message (KN) | Next state |
|---|---|---|---|
| `not-allowed`, `service-not-allowed` | Microphone is blocked. Allow it in your browser settings, or type instead. | ಮೈಕ್ರೋಫೋನ್ ಅನುಮತಿ ಇಲ್ಲ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ನಲ್ಲಿ ಅನುಮತಿಸಿ, ಅಥವಾ ಟೈಪ್ ಮಾಡಿ. | error + typed box focused |
| `no-speech` | I didn't hear anything. Tap the mic and speak, or type. | ಏನೂ ಕೇಳಿಸಲಿಲ್ಲ. ಮೈಕ್ ಒತ್ತಿ ಮಾತನಾಡಿ, ಅಥವಾ ಟೈಪ್ ಮಾಡಿ. | idle |
| `audio-capture` | No microphone was found. You can type instead. | ಮೈಕ್ರೋಫೋನ್ ಸಿಗಲಿಲ್ಲ. ಬದಲಿಗೆ ಟೈಪ್ ಮಾಡಬಹುದು. | error + typed box |
| `network` | Voice input needs an internet connection in this browser. You can type instead. | ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಇನ್‌ಪುಟ್‌ಗೆ ಇಂಟರ್ನೆಟ್ ಬೇಕು. ಬದಲಿಗೆ ಟೈಪ್ ಮಾಡಬಹುದು. | error + typed box |
| `language-not-supported` (with `kn-IN`) | Kannada voice input isn't available in this browser. Listening in English. | ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ ಇನ್‌ಪುಟ್ ಇಲ್ಲ. ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಕೇಳುತ್ತಿದ್ದೇನೆ. | Retry once with `en-IN` |
| `aborted` | (none) | (none) | idle |

### 3.2 Choosing the recognition language

- A Kannada speaker who mixes in English loanwords ("CSE lab ellide?") is best served by `kn-IN`. That recogniser writes the English words in Kannada script ("ಸಿಎಸ್‌ಇ ಲ್ಯಾಬ್ ಎಲ್ಲಿದೆ"). The transliterator (§4.3) turns many of them back into their English keys (ಲ್ಯಾಬ್ → `lab`). The others are matched through Kannada-script aliases and lexicon phrases (§4.3 "Loanwords", `03` §5.4).
- An English speaker is best served by `en-IN`. Romanised Kanglish typed into the text box works in either mode.
- The chip in the voice panel switches only the recogniser. The UI language toggle switches both the UI and the recogniser default. The choice persists in `localStorage['bw.sttLang']`.

### 3.3 Text-to-speech

| Rule | Behaviour |
|---|---|
| Availability | `'speechSynthesis' in window`. Without it, answers are shown only, and the Audio switch is hidden |
| Voice list | `speechSynthesis.getVoices()`. If empty, wait for `voiceschanged` for up to 2 s, then use what exists |
| Voice choice for `kn` | The first voice whose `lang` (with `_` normalised to `-`, case-insensitive) starts with `kn`, preferring `localService === true` |
| Voice choice for `en` | First match in order `en-IN`, `en-GB`, `en-US`, any `en-*`, the default voice |
| Which text is spoken | UI language `kn` **and** a Kannada voice exists → `text_kn` with that voice. Otherwise `text_en` with the English voice. The first time this falls back, the panel shows once: "No Kannada voice on this device, so answers are spoken in English. The Kannada text is shown on screen." (FR-V-02, J3) |
| Utterance settings | `rate` 0.95 (comfortable for older listeners), `pitch` 1, `volume` 1 |
| Chunking | Text is split at sentence ends (`.`, `?`, `!`, `।`) into chunks of at most 160 characters and queued as separate utterances. This avoids engines that cut off long utterances |
| Interruption | A new answer calls `cancel()` before speaking. STOP cancels. Starting the mic cancels (barge-in) |
| User activation | Some browsers start speech only after a user gesture. If no `start` event arrives within 1.5 s of `speak()`, the card shows a **Tap to hear** button that replays the answer inside the tap handler. This covers `?emergency=1` deep links opened without a tap |
| Mirroring | Every spoken string is also shown on screen in the answer card or step card. Audio is never the only channel |
| Spoken numbers | Distances are spoken as integers ("26 metres"). Currency is spoken through the knowledge base's `speech_en`/`speech_kn` fields (§5.2), e.g. "40 lakh rupees per year" instead of "₹40 LPA" |

### 3.4 Privacy disclosure for speech input

The first time the mic is used, a one-line notice appears under it (`05` §7.3.7), and `localStorage['bw.sttNotice'] = '1'` is set:

| EN | KN (pending native review, Gate A7) |
|---|---|
| Your browser's speech service may process audio online. Nothing is stored by this app. | ನಿಮ್ಮ ಬ್ರೌಸರ್‌ನ ಸ್ಪೀಚ್ ಸೇವೆ ಧ್ವನಿಯನ್ನು ಆನ್‌ಲೈನ್‌ನಲ್ಲಿ ಸಂಸ್ಕರಿಸಬಹುದು. ಈ ಆ್ಯಪ್ ಏನನ್ನೂ ಸಂಗ್ರಹಿಸುವುದಿಲ್ಲ. |

The notice links to **About voice**, which is always available in the panel and shows the full text:

| EN | KN (pending native review, Gate A7) |
|---|---|
| Voice input uses your browser's speech service. In some browsers, such as Chrome, the audio is sent to the browser maker's servers to be turned into text. This app never records or stores audio. Only the recognised text is used, and it stays on this device unless you ask for a route or send an SOS. Prefer not to? Type instead. | ಧ್ವನಿ ಇನ್‌ಪುಟ್ ನಿಮ್ಮ ಬ್ರೌಸರ್‌ನ ಸ್ಪೀಚ್ ಸೇವೆಯನ್ನು ಬಳಸುತ್ತದೆ. Chrome ನಂತಹ ಕೆಲವು ಬ್ರೌಸರ್‌ಗಳಲ್ಲಿ ಧ್ವನಿಯನ್ನು ಪಠ್ಯವಾಗಿ ಬದಲಿಸಲು ಬ್ರೌಸರ್ ಕಂಪನಿಯ ಸರ್ವರ್‌ಗಳಿಗೆ ಕಳುಹಿಸಲಾಗುತ್ತದೆ. ಈ ಆ್ಯಪ್ ಧ್ವನಿಯನ್ನು ರೆಕಾರ್ಡ್ ಮಾಡುವುದಿಲ್ಲ ಅಥವಾ ಸಂಗ್ರಹಿಸುವುದಿಲ್ಲ. ಗುರುತಿಸಿದ ಪಠ್ಯವನ್ನು ಮಾತ್ರ ಬಳಸಲಾಗುತ್ತದೆ; ನೀವು ಮಾರ್ಗ ಕೇಳದಿದ್ದರೆ ಅಥವಾ SOS ಕಳುಹಿಸದಿದ್ದರೆ ಅದು ಈ ಸಾಧನದಲ್ಲೇ ಇರುತ್ತದೆ. ಬೇಡವೇ? ಟೈಪ್ ಮಾಡಿ. |

The intent engine runs locally. A route request sends only node codes to the server, never the utterance.

### 3.5 Voice panel states

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> listening: mic tap
  listening --> thinking: final result
  listening --> idle: no-speech / aborted
  listening --> error: blocked / no mic / network
  idle --> thinking: typed text submitted
  thinking --> answer: parse + action (≤ 300 ms budget)
  answer --> speaking: audio on
  speaking --> answer: speech ends / STOP
  answer --> listening: mic tap
  error --> idle: retry or type
```

`thinking` shows "Understanding…" only if it lasts more than 150 ms. The whole pipeline (parse and resolve, excluding the route request) must finish within 50 ms on a mid-range phone for the 40-utterance corpus (TC-V-11).

## 4. Intent engine (`VoiceIntent`)

All rules in this section were validated with a reference prototype against the corpus of §4.9 (40/40) and the supplementary set S (§4.9.2). The Step 2 implementation must reproduce every row of both tables.

### 4.1 Intents and what they do

`VoiceController` turns one `ParseResult` into one action and one answer. Answers use the templates in §4.8. In emergency mode (`05` §7.3.8), intents marked "no" change nothing and answer `voice.emergency.locked`.

| Intent | Meaning | Action | In emergency mode |
|---|---|---|---|
| `NAVIGATE` | Go to a place | Route request with the target codes: one code as `to`, several as `to_any` (`04` §4.7). Profile: the R5 modifier if set, else the current profile. Show the route and answer `voice.nav.ok`. **No start known:** keep the target as the pending destination, show the "Where are you?" actions (`05` §7.3.2) and answer `voice.nav.no_start`; the route is requested as soon as a start is set. `NO_ROUTE` → `voice.nav.no_route.{reason}`. Start equals target → `voice.nav.same`. No target and no context (§4.7) → `voice.nav.no_target` | no |
| `WHERE_IS` | Where is a place? | Show it without routing: switch to its floor, pan to it and draw the selected-destination state (`05` §8.10). Answer `voice.where.*` (§4.8) with a **Take me there** button (= `NAVIGATE` to the same codes). Several codes are ranked by §4.5. Only a floor named → behaves as `FLOOR_INFO`. Neither → `voice.where.no_target` | no |
| `EMERGENCY_EXIT` | Get me out | Enter emergency mode (`04` §7, `05` §7.3.8) with the R5 profile if set. The voice panel closes and emergency mode speaks its first step itself. Already in emergency mode → speak the current step again | yes |
| `SOS` | Ask for rescue | Open the SOS block (`05` §7.3.10) and move focus to **Send SOS**. Voice never sends (V5). An alert sent from this block carries `source: "VOICE"` (`04` §4.12). Answer `voice.sos.open` | yes |
| `STOP` | Be quiet | `speechSynthesis.cancel()` and stop listening. The card shows `voice.stopped`, which is not spoken | yes |
| `CANCEL_ROUTE` | Clear the route | Clear the active route and answer `voice.cancel.ok`, or `voice.cancel.none` when there is none | no |
| `ACCESSIBLE_ON` / `ACCESSIBLE_OFF` | Step-free on / off | Set the Standard \| Step-free control (`05` §6.3), recompute the active route or evacuation, answer `voice.access.on` / `voice.access.off` | yes (re-plans the evacuation, which may lead to a refuge, `04` §7.4) |
| `PLACEMENT_INFO` | Placement question | Knowledge-base entry for the facet (§5.4): answer card with the fact table and provenance line; `speech_*` is spoken | no |
| `CAMPUS_INFO` | About the college | Knowledge-base entry `campus.about` (§5.3) | no |
| `FLOOR_INFO` | What is on a floor | Switch the map to the floor named in the utterance, else the floor on screen, and answer `voice.floor.list` | no |
| `LANGUAGE_KN` / `LANGUAGE_EN` | Change language | Switch the UI language and the recogniser default (§3.2), then answer `voice.lang.kn` / `voice.lang.en` in the new language | yes |
| `REPEAT` | Say it again | In step mode, speak the current step again. Otherwise replay the last answer, or `voice.repeat.none` | yes |
| `NEXT_STEP` / `PREV_STEP` | Step control | Same as **Next** / **Previous** on the step card (`05` §7.3.3), then speak `voice.step.say`. At the ends `voice.step.last` / `voice.step.first`; without a route `voice.step.none` | yes |
| `HELP` | What can I say? | `voice.help` plus the six example chips (`05` §7.3.7) | yes, but handled as `SOS`: during an emergency "help" or "ಸಹಾಯ" is a call for rescue, so the SOS block opens (V5 still applies) |
| `UNKNOWN` | Not understood | `voice.unknown` plus the example chips; focus moves to the typed box | yes |

### 4.2 Normalisation and tokens

`tokenize(text)` applies these steps in order. Lexicon phrases, category words, floor words, place names and aliases all go through the same function at load time, so a Kannada-script phrase and its romanised spelling end up as the same keys.

| # | Step | Example |
|---|---|---|
| 1 | Unicode NFC, then lower case | "Where's Room 123" → "where's room 123" |
| 2 | `&` → " and "; delete `'` and `’` | "what's" → "whats"; "A247 & A248" → "a247 and a248" |
| 3 | Transliterate Kannada script and Kannada digits (§4.3) | "ಕೊಠಡಿ ೨೪೫" → "kotadi 245" |
| 4 | Every character outside `[a-z0-9]` and whitespace becomes a space | "step-free" → "step free" |
| 5 | Split on whitespace, drop empty tokens | |
| 6 | Phonetic key per token (§4.4.1) | "wheelchair" → `vilcair` |
| 7 | Number words → digits (§4.6) | "nooru ippattu mooru" → `123` |
| 8 | Room prefix join: a token `g` or `ji` followed by a two-digit token, or a token `a`, `e` or `ey` (the letter A as spoken in English and Kannada) followed by a three-digit token, becomes one token | "G 21" → `g21`; "A 241" → `a241`; "ಎ ಎರಡು ನಾಲ್ಕು ಒಂದು" → `a241` |

`normalize(text)` exposes steps 1–2, `transliterate(text)` step 3 and `phoneticKey(token)` step 6. Keys are compared as strings. A *key* of a phrase or name is its token list joined with single spaces.

### 4.3 Kannada transliteration (script → loose Latin)

The aim is not a scholarly romanisation. It produces the spelling a Kannada speaker would type in Kanglish, so that "ಎಲ್ಲಿದೆ" and "ellide" meet.

**Consonants** (U+0C95–U+0CB9, U+0CDE)

| Latin | Kannada |
|---|---|
| k | ಕ ಖ |
| g | ಗ ಘ |
| n | ಙ ಞ ಣ ನ |
| ch | ಚ ಛ |
| j | ಜ ಝ |
| t | ಟ ಠ ತ ಥ |
| d | ಡ ಢ ದ ಧ |
| p | ಪ |
| f | ಫ |
| b | ಬ ಭ |
| m | ಮ |
| y | ಯ |
| r | ರ ಱ |
| l | ಲ ಳ ೞ |
| v | ವ |
| sh | ಶ ಷ |
| s | ಸ |
| h | ಹ |

**Vowels.** Independent vowels and vowel signs map to the same letters, and long and short forms map alike:

| Latin | Independent | Sign |
|---|---|---|
| a | ಅ ಆ | ಾ |
| i | ಇ ಈ | ಿ ೀ |
| u | ಉ ಊ | ು ೂ |
| ru | ಋ ೠ | ೃ ೄ |
| lu | ಌ | — |
| e | ಎ ಏ | ೆ ೇ |
| ai | ಐ | ೈ |
| o | ಒ ಓ | ೊ ೋ |
| au | ಔ | ೌ |

**Rules**

1. Remove ZWNJ (U+200C), ZWJ (U+200D) and nukta (U+0CBC) first.
2. A consonant followed by virama (U+0CCD) gets no vowel. A consonant followed by a vowel sign gets that vowel. Otherwise it gets the inherent "a".
3. *Ya-phala + aa* (consonant + ್ + ಯ + ಾ) becomes consonant + "a". This is how Kannada writes the English /æ/ of loanwords: ಲ್ಯಾಬ್ → "lab", ಪ್ಯಾಕೇಜ್ → "pakej".
4. Anusvara (ಂ) becomes "m" before ಪ ಫ ಬ ಭ ಮ, before an independent vowel, or at the end of a word, and "n" otherwise. Visarga (ಃ) becomes "h".
5. Kannada digits ೦–೯ become 0–9.
6. The length marks U+0CD5 and U+0CD6 and stray viramas are dropped. Any other character passes through unchanged.

**Verified examples**

| Kannada | Transliteration | Key after §4.4.1 |
|---|---|---|
| ಲ್ಯಾಬ್ | lab | `lab` |
| ವೀಲ್‌ಚೇರ್ | vilcher | `vilcer` |
| ಕ್ಲಾಸ್‌ರೂಮ್ | klasrum | `klasrum` |
| ಎಚ್‌ಒಡಿ | echodi | `ecodi` |
| ಶೌಚಾಲಯ | shauchalaya | `saucalaya` |
| ಮೆಟ್ಟಿಲು | mettilu | `metilu` |
| ತೋರಿಸಿ | torisi | `torisi` |
| ಹೋಗಬೇಕು | hogabeku | `hogabeku` |
| ಪ್ಲೇಸ್‌ಮೆಂಟ್ | plesment | `plesment` |
| ಕಚೇರಿಗೆ | kacherige | `kacerige` |
| ಎಲ್ಲಿದ್ದಾರೆ | elliddare | `elidare` |
| ೧೨೩ | 123 | `123` |
| ಒಂಬತ್ತು | ombattu | `9` (§4.6) |

**Loanwords.** In `kn-IN` mode the recogniser writes English words in Kannada script. Some meet their English key exactly (ಲ್ಯಾಬ್ → `lab`, ಲಿಫ್ಟ್ → `lift`, ವಾಶ್‌ರೂಮ್ → `vasrum`, ರೂಮ್ → `rum`, ರಾಂಪ್ → `ramp`). Others do not (ಲೈಬ್ರರಿ → `laibrari` against `library`; ಸಿಎಸ್‌ಇ → `siesi` against `kse`). The engine adds no looser matching for these. Instead the common Kannada-script spellings are listed as aliases in the dataset (`03` §5.4) and as lexicon phrases (§4.4.2), so every match stays traceable to an entry (V2). Supplementary set S (§4.9.2) checks them.

### 4.4 Phonetic key, lexicon and decision rules

#### 4.4.1 Phonetic key

`phoneticKey(token)` applies these rewrites in order, each to the whole token:

| # | Rewrite | Why | Example |
|---|---|---|---|
| 1 | `^ye` → `e` (before a letter) | Romanised Kannada writes ಎ/ಏ as "ye" | "yelli" → "elli" |
| 2 | `ph` → `f` | | "physics" → "fysics" |
| 3 | `wh` → `v` | | "wheelchair" → "veelchair" |
| 4 | `sh` → `s` | ಶ/ಷ and ಸ are confused in speech and typing | "shauchalaya" → "sauchalaya" |
| 5 | `ck` → `k` | | |
| 6 | `ch` → (protected) `c` | Keeps "ch" distinct from hard c | "chair" → "cair" |
| 7 | `c` before `e`, `i`, `y` → `s`; any other `c` → `k` | English soft and hard c | "office" → "ofise"; "classroom" → "klassroom" |
| 8 | `q` → `k`; `x` → `ks`; `w` → `v`; `z` → `j` | Kannada has no q, x, w, z | "exit" → "eksit"; "way" → "vay" |
| 9 | `kh gh jh th dh bh` → `k g j t d b` | Aspiration is optional in Kanglish spelling | "mundhe" → "munde" |
| 10 | `aa` → `a`, `ee` → `i`, `ii` → `i`, `oo` → `u`, `uu` → `u` | Long vowels | "nooru" → "nuru" |
| 11 | Any doubled letter → one letter | Gemination is optional | "ellide" → "elide"; "mettilu" → "metilu" |

Digits are never changed. Examples: "wheelchair" → `vilcair`, "placement" → `plasement`, "canteen" → `kantin`, "emergency" → `emergensy`, "HoD" → `hod`, "CSE" → `kse`, "aaytu" → `aytu`.

#### 4.4.2 Lexicon

`VoiceIntent.LEXICON` lists 255 phrases across 17 intents, each with a weight. Phrases are written naturally (English, romanised Kannada or Kannada script) and keyed with `tokenize` at load time. Kannada-script phrases are pending native review (Gate A7).

| Intent | Phrases, grouped by weight |
|---|---|
| `EMERGENCY_EXIT` (24) | **1.0**: emergency, emergency exit, evacuate, evacuation, turtu, tuurtu, ತುರ್ತು, ಎಮರ್ಜೆನ್ಸಿ · **0.9**: fire, smoke, get me out, benki, ಬೆಂಕಿ, hoge, ಹೊಗೆ, horage hogbeku, horage hogabeku, ಹೊರಗೆ ಹೋಗಬೇಕು, exit yavdu, exit yavudu · **0.8**: get out, escape, apaya, ಅಪಾಯ |
| `SOS` (15) | **1.0**: sos, ಎಸ್‌ಒಎಸ್, send sos, kapadi, ಕಾಪಾಡಿ · **0.9**: rescue, i am stuck, trapped, call for help, sahaya madi, ಸಹಾಯ ಮಾಡಿ, sikkiddini, ಸಿಕ್ಕಿದ್ದೇನೆ · **0.8**: stuck · **0.7**: help me |
| `STOP` (9) | **1.0**: stop talking · **0.9**: stop, be quiet, nillisu, ನಿಲ್ಲಿಸು · **0.8**: quiet, silence, saaku, ಸಾಕು |
| `CANCEL_ROUTE` (6) | **1.0**: cancel route, clear route, end navigation, stop navigation · **0.9**: route beda, ರೂಟ್ ಬೇಡ |
| `NAVIGATE` (40) | **0.9**: take me there · **0.8**: take me to, navigate, navigate to, show me the way, how do i get, how do i reach, i want to go, kardukondu hogi, karedukondu hogi, ಕರೆದುಕೊಂಡು ಹೋಗಿ, go there, alli hogona · **0.7**: take me, directions, how to go, how to reach, guide me, torsi, torisi, ತೋರಿಸಿ, hogbeku, hogabeku, ಹೋಗಬೇಕು, hege hogodu, hege hoguvudu, ಹೇಗೆ ಹೋಗುವುದು · **0.6**: go to, direction, route, way to, hogona, ಹೋಗೋಣ, dari, ದಾರಿ, marga, ಮಾರ್ಗ, ರೂಟ್, illige, ಇಲ್ಲಿಗೆ |
| `WHERE_IS` (19) | **0.8**: where is, wheres, ellide, ಎಲ್ಲಿದೆ, elli ide, ಎಲ್ಲಿ ಇದೆ, ellidare, ಎಲ್ಲಿದ್ದಾರೆ, elli iddare, ಎಲ್ಲಿ ಇದ್ದಾರೆ · **0.7**: location of, elli, ಎಲ್ಲಿ · **0.6**: where, which floor, yava floor, yava mahadi, ಯಾವ ಮಹಡಿ · **0.5**: find |
| `ACCESSIBLE_ON` (26) | **0.9**: wheelchair, ವೀಲ್‌ಚೇರ್, step free, stepfree, no stairs, without stairs, avoid stairs, accessible route, gaali kurchi, ಗಾಲಿ ಕುರ್ಚಿ, mettilu beda, ಮೆಟ್ಟಿಲು ಬೇಡ, mettilu illade, ಮೆಟ್ಟಿಲು ಇಲ್ಲದೆ, by lift, via lift, via the lift, using the lift, use the lift, take the lift, lift alli, lift mulaka, ಲಿಫ್ಟ್ ಮೂಲಕ, ಲಿಫ್ಟ್‌ನಲ್ಲಿ · **0.8**: accessible · **0.7**: lift only |
| `ACCESSIBLE_OFF` (12) | **0.9**: stairs are fine, normal route, standard route, mettilu parvagilla, ಮೆಟ್ಟಿಲು ಪರವಾಗಿಲ್ಲ, by stairs, via stairs, take the stairs, use the stairs, mettilu mulaka, ಮೆಟ್ಟಿಲು ಮೂಲಕ · **0.8**: stairs ok |
| `PLACEMENT_INFO` (34) | **1.0**: placement, placements, training and placement, placement officer, ಪ್ಲೇಸ್‌ಮೆಂಟ್ · **0.9**: t and p, tnp, tpo · **0.8**: placed, package, lpa, ctc, recruiters, recruiter, recruited, campus drive, ಪ್ಯಾಕೇಜ್ · **0.7**: salary, udyoga, ಉದ್ಯೋಗ, sambala, ಸಂಬಳ · **0.6**: companies, company, hiring, job, jobs, drives, offers, dean, ಡೀನ್, ಕಂಪನಿ, kelasa, ಕೆಲಸ |
| `CAMPUS_INFO` (7) | **0.9**: what is biet, about biet · **0.8**: about the college, about this college, about college, college name · **0.7**: which college |
| `FLOOR_INFO` (7) | **0.8**: floor details · **0.7**: what is on, whats on, what is there on, rooms on, enide, ಏನಿದೆ |
| `LANGUAGE_KN` (9) | **1.0**: speak kannada, kannadadalli helu, ಕನ್ನಡದಲ್ಲಿ ಹೇಳಿ, ಕನ್ನಡದಲ್ಲಿ ಹೇಳು, kannada li helu · **0.9**: in kannada, kannada please · **0.6**: kannada, ಕನ್ನಡ |
| `LANGUAGE_EN` (7) | **1.0**: speak english, english alli helu, ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಹೇಳಿ · **0.9**: in english, english please · **0.6**: english, ಇಂಗ್ಲಿಷ್ |
| `REPEAT` (13) | **1.0**: repeat that, say that again · **0.9**: repeat, ರಿಪೀಟ್, say again, matte helu, ಮತ್ತೆ ಹೇಳಿ, ಮತ್ತೆ ಹೇಳು · **0.8**: mattomme, ಮತ್ತೊಮ್ಮೆ, once more, innondu sala · **0.5**: again |
| `NEXT_STEP` (10) | **1.0**: next step, mundina hanta, ಮುಂದಿನ ಹಂತ · **0.8**: next · **0.7**: then what, mundhe, munde, ಮುಂದೆ · **0.6**: aaytu, aytu |
| `PREV_STEP` (7) | **1.0**: previous step, hindina hanta, ಹಿಂದಿನ ಹಂತ · **0.8**: previous · **0.7**: go back · **0.6**: hinde, ಹಿಂದೆ |
| `HELP` (10) | **0.9**: what can you do, how does this work · **0.8**: how to use · **0.6**: help, sahaya, ಸಹಾಯ · **0.5**: hello, namaskara, ನಮಸ್ಕಾರ · **0.4**: hi |

Why some phrases look odd: "exit yavdu" and "horage hogbeku" are emergency phrases, but "exit" alone is a place category (§4.5). "lift alli" and "by lift" are profile modifiers, so "Mettilu beda, lift alli hogona" asks for a step-free route rather than a route to the lift. "help me" is SOS, while "help" alone is HELP.

**Category words** (`VoiceIntent.CATEGORIES`). A category word names every node that satisfies the predicate:

| Category | Words | Nodes |
|---|---|---|
| `WASHROOM` | washroom, toilet, restroom, bathroom, wc, loo, shauchalaya, ಶೌಚಾಲಯ, ಟಾಯ್ಲೆಟ್, ವಾಶ್‌ರೂಮ್, ಬಾತ್‌ರೂಮ್ | `type = AMENITY` (every amenity node in v1.0 is a washroom, `03` §5.3) |
| `LIFT` | lift, elevator, ಲಿಫ್ಟ್ | `type = LIFT` |
| `STAIRS` | stairs, staircase, stair, mettilu, ಮೆಟ್ಟಿಲು, ಸ್ಟೇರ್ಸ್, ಸ್ಟೇರ್‌ಕೇಸ್ | `type = STAIRS` |
| `LAB` | lab, labs, laboratory, computer lab, cse lab, ಲ್ಯಾಬ್, prayogalaya, ಪ್ರಯೋಗಾಲಯ | `type = LAB` |
| `CLASSROOM` | classroom, class room, class, taragati, ತರಗತಿ, ಕ್ಲಾಸ್‌ರೂಮ್ | `type = CLASSROOM` |
| `EXIT` | exit, way out, nirgamana, ನಿರ್ಗಮನ, ಎಕ್ಸಿಟ್ | `is_exit = 1` |
| `REFUGE` | refuge, refuge area, safe room, ashraya, ಆಶ್ರಯ | `is_refuge = 1` |
| `OFFICE` | office, kacheri, ಕಚೇರಿ, ಆಫೀಸ್ | `type = OFFICE` |

**Floor words.** The phrases for a floor are its `name`, its `name_kn`, its `short_label` when that has at least two characters (so "1F" counts but "G" does not), and the ordinal words for its `level_index`:

| `level_index` | Ordinal words |
|---|---|
| 0 | ground, ground floor, g floor, nela, nela mahadi, ನೆಲ, ನೆಲ ಮಹಡಿ |
| 1 | first, first floor, 1st, 1st floor, modala, modala mahadi, ಮೊದಲ, ಮೊದಲ ಮಹಡಿ, ondane mahadi, ಒಂದನೇ ಮಹಡಿ |
| 2 | second, second floor, 2nd, 2nd floor, eradane, eradane mahadi, ಎರಡನೇ, ಎರಡನೇ ಮಹಡಿ |
| 3 | third, third floor, 3rd, 3rd floor, muurane mahadi, ಮೂರನೇ, ಮೂರನೇ ಮಹಡಿ |
| 4 | fourth, fourth floor, 4th, 4th floor, naalkane mahadi, ನಾಲ್ಕನೇ, ನಾಲ್ಕನೇ ಮಹಡಿ |

Levels 3 and 4 do not exist in the Administrative Block dataset. They are listed for other buildings (`08` §9). `findFloor` returns the floor of the longest floor phrase found as whole tokens in the utterance.

**Placement facets** (used only when the intent is `PLACEMENT_INFO`). A facet is found when one of its words occurs as whole tokens. When several match, precedence is CONTACT > HIGHEST > AVERAGE > CSE > RECRUITERS. With no match the facet is `OVERVIEW`.

| Facet | Words |
|---|---|
| `CONTACT` | dean, officer, contact, who is, head of placement, tpo |
| `HIGHEST` | highest, ಹೈಯೆಸ್ಟ್, maximum, top package, highest package, highest salary, garishta, ಗರಿಷ್ಠ, atyadhika, ಅತ್ಯಧಿಕ |
| `AVERAGE` | average, ಆವರೇಜ್, avg, average package, sarasari, ಸರಾಸರಿ |
| `CSE` | cse, computer science, ಸಿಎಸ್‌ಇ |
| `RECRUITERS` | recruiters, recruiter, companies, company, kampani, ಕಂಪನಿ, ಕಂಪನಿಗಳು, recruited |

**Stop words** (used only by the place finder, §4.5): the, a, an, to, of, is, are, am, me, my, i, in, on, at, for, please, pls, near, nearest, this, that, there, here, it, ge, ke, alli, hattira, hattirada, ಹತ್ತಿರ, ಹತ್ತಿರದ, floor, mahadi, ಮಹಡಿ.

**Kannada case suffixes** (in key form, used for stem matching): `nali`, `dali`, `rali`, `ali`, `ninda`, `dinda`, `inda`, `ige`, `ke`, `ge`, `anu`, `nu`, `li`.

#### 4.4.3 Scoring

1. **Compile** (once): every lexicon phrase is tokenized. Phrases are then sorted by token count (descending), weight (descending), the intent priority of R3 (ascending) and the raw phrase (code-point order). The sort makes matching deterministic.
2. **Token match** `tokEq(p, t)` between a phrase token `p` and an utterance token `t`:
   - `p = t` → 1;
   - `p` has at least 3 letters and `t` is `p` followed by one case suffix → 1 ("kacheri" matches "kacherige");
   - both have at least 5 characters and `Dice(p, t) ≥ 0.8` → 0.9.
   - Otherwise 0.
3. **Match phrases greedily.** Every token starts unused. For each phrase in compiled order, find the leftmost run of unused tokens whose tokens all match (`tokEq > 0`). The match quality `q` is the minimum `tokEq` in the run. If a run is found: `score[intent] = min(1, score[intent] + weight × q)`, the run's tokens become used, and the raw phrase is added to `matched[intent]`. Each phrase fires at most once.
4. **Dice coefficient**: `Dice(a, b) = 2·|A ∩ B| / (|A| + |B|)`, where `A` and `B` are the multisets of adjacent character pairs of the whole strings (spaces included). Equal strings score 1. A string shorter than 2 characters scores 0 against any different string.

Tokens used by phrases are not available to the place finder. This is how "lift" in "lift alli hogona" is read as a profile modifier and not as a destination.

#### 4.4.4 Decision rules

After scoring, the place finder (§4.5) runs on the unused tokens. The rules are then applied in the order listed.

| Rule | Statement |
|---|---|
| **R1** Emergency first | If `score(EMERGENCY_EXIT) ≥ 0.6`, the intent is `EMERGENCY_EXIT` with that confidence, whatever else was said. This includes questions: "Where is the fire exit?" and "ತುರ್ತು ನಿರ್ಗಮನ ಎಲ್ಲಿದೆ?" (corpus 39) start emergency mode. A named exit asked for without an emergency word ("Where is the west exit?") is an ordinary `WHERE_IS`. Leaving emergency mode needs the "I am safe" confirmation (`04` §7.8), so a false start costs a tap, while a missed emergency could cost much more |
| **R2** Place bonus | If a place mention was found, `NAVIGATE` and `WHERE_IS` each gain +0.5 (capped at 1). A bare place name ("library", "G 21") is therefore a valid request |
| **R3** Best score | Otherwise the highest score wins. Ties go to the earlier intent in the priority order `EMERGENCY_EXIT`, `SOS`, `STOP`, `CANCEL_ROUTE`, `NAVIGATE`, `WHERE_IS`, `ACCESSIBLE_ON`, `ACCESSIBLE_OFF`, `PLACEMENT_INFO`, `CAMPUS_INFO`, `FLOOR_INFO`, `LANGUAGE_KN`, `LANGUAGE_EN`, `REPEAT`, `NEXT_STEP`, `PREV_STEP`, `HELP` |
| **R4** Go or show | If the winner is `NAVIGATE` or `WHERE_IS` and their two scores are equal, the intent is `NAVIGATE` when a start location is known and `WHERE_IS` when it is not |
| **R5** Profile modifier | `profile = 'accessible'` if `score(ACCESSIBLE_ON) ≥ 0.7`; else `'standard'` if `score(ACCESSIBLE_OFF) ≥ 0.7`; else `null`. `NAVIGATE`, `WHERE_IS` (nearest ranking) and `EMERGENCY_EXIT` apply it, so "wheelchair, there is a fire" evacuates step-free |
| **R6** Profile with a place | If the winner is `ACCESSIBLE_ON` or `ACCESSIBLE_OFF` and a place mention exists, the intent becomes `NAVIGATE` ("Library ge lift alli hogona" → step-free route to the library) |
| **R7** Confidence floor | A winning score below 0.45 gives `UNKNOWN`. Target, floor and facet are dropped; `confidence` keeps the best score for diagnostics |
| **R8** Speech alternatives | With several STT alternatives, each is parsed. The result is the first *complete* parse in the recogniser's order. A parse is complete when it is not `UNKNOWN` and, for `NAVIGATE` and `WHERE_IS`, has a target or a floor. If none is complete, the first parse that is not `UNKNOWN` is used, else the first parse. The recogniser's order is kept because lexical scores are not comparable with acoustic confidence: a third-ranked "where is the fire floor" must not override "where is the first floor" |

After the rules: `target` is set only for `NAVIGATE` and `WHERE_IS` with a mention, or from context (§4.7). `floor` is set by `findFloor` for `FLOOR_INFO`, and for `WHERE_IS` without a mention. `facet` is set for `PLACEMENT_INFO`. `confidence` is the winning score rounded to two decimals.

### 4.5 Place resolution (one ranking for search box, API and voice)

#### 4.5.1 Index

`buildIndex(graph, kb)` makes one entry per (node, form) for these forms: `name`, `name_kn` and every alias (`03` §5.4). Each form is stored under its key (`tokenize(form).join(' ')`). Nodes with a `room_no` also get room keys: the whole number in lower case with spaces and hyphens removed (`A241` → `a241`, `Semr-Adm` → `semradm`); each letter-and-digits number inside it (`A247 & A248` → `a247` and `a248`); and the digits of each such number alone (`241`; `247` and `248` both name Class Room A247 & A248). A digits-only key is dropped if two rooms would share it. Category words and floor words are compiled at the same time.

#### 4.5.2 `rankPlaces(q, index)`

`q` is a key. A node's score is the best level it reaches:

| Level | Score | Condition |
|---|---|---|
| room | 1.00 | `q` is a single token equal to a room key |
| exact | 0.95 | `q` equals an index key |
| category | 0.90 | `q` equals a category word key. Every node of that category matches |
| prefix | 0.85 | an index key starts with `q` |
| token prefix | 0.75 | each token of `q`, in order, is a prefix of a later token of an index key that has at least as many tokens |
| fuzzy | 0.60–0.74 | `Dice(q, key) ≥ 0.6`, scored `0.6 + (Dice − 0.6) × 0.35` |

Results are sorted by score, then floor `level_index`, then code. The same function serves three callers:

| Caller | Input | Extra rules |
|---|---|---|
| Search box (`05` §7.3.1) | The typed text, tokenized | Nodes with `is_transit = 1` are dropped unless their level is room, exact, category or prefix. At most 8 results |
| `GET /api/nodes` (`04` §4.5) | `q` | Same as the search box. The server loads the same UMD file (`require('./public/voice.js')` returns `VoiceIntent`) |
| Voice place finder (§4.5.3) | Spans of the utterance | Acceptance rules below |

Examples (verified on dataset 2.0.0): "toilet" → the six toilets, exact; "dra" → `2F_DRAWING_HALL`, prefix; "cent lib" → `2F_CENTRAL_LIBRARY`, token prefix; "libary" → `2F_CENTRAL_LIBRARY`, fuzzy 0.6445; "semnar hall" → `2F_ARYABHATA_HALL`, fuzzy 0.6847; "245" → `2F_CLASSROOM_A245`, room; "247" → `2F_CLASSROOM_A247_A248`, room.

#### 4.5.3 Voice place finder

1. Consider spans of `n` tokens, `n` from 5 down to 1, left to right, made only of tokens that no lexicon phrase used (§4.4.3).
2. Skip a span that is exactly a floor phrase. "Where is the first floor?" names a floor, not a place.
3. Variants: the span itself, plus one variant per case suffix with which the last token ends, if that leaves a stem of at least 3 letters. The suffix is removed in the variant, and variants are tried in suffix-list order.
4. Rank each variant with `rankPlaces` and keep its top score with every code that shares it.
5. Accept the variant if:
   - its level is room, exact or category; or
   - its level is prefix, the variant has at least 4 characters, and the span neither starts nor ends with a stop word; or
   - its level is token prefix, with the same conditions and at least 2 tokens; or
   - its level is fuzzy, the variant has at least 5 characters, the span neither starts nor ends with a stop word, and the score is at least 0.6525 (Dice ≥ 0.75).
6. Keep the best candidate: higher score first, then the longer span, then the leftmost.
7. After finishing all spans of one length, stop if the best score is at least 0.85.

The mention becomes `target = { codes, match: level, category, span: [start, length] }`. `category` is the category whose word list contains the accepted variant's key, or `null`. "nearest washroom" therefore gives `codes` = the six toilets (exact alias) and `category` = `WASHROOM`.

Longer spans win only at equal scores. A specific multi-word name must therefore exist as a name or alias, or a shorter exact match wins. For example, without the alias "ladies toilet" on the three ladies' toilets, "Ladies toilet ellide?" would resolve to all six toilets through `toilet`. The data gate V20 (`03` §7) and set S (§4.9.2) cover this.

#### 4.5.4 From codes to one place

| Situation | Resolution |
|---|---|
| One code | That node |
| Several codes, start known | `WayfindingRouter.nearest(graph, start, codes, profile, state)` (`04` §9) with the effective profile (R5 or current) and the current state. The first reachable candidate wins (cost, then distance, then code). The answer card adds up to 3 other reachable candidates as chips, nearest first (FR-V-07). `NAVIGATE` sends `to_any`, so the server makes the same choice |
| Several codes, no start | `WHERE_IS` answers `voice.where.need_start`, listing up to 4 candidates by floor level and then x, each as a chip. `NAVIGATE` keeps the set as the pending destination (`to_any` once a start exists) |
| No candidate reachable | `voice.where.none_reachable` or `voice.nav.no_route.*` |

**Landmark** for `voice.where.one`: the node on the same floor, other than the target itself, of type `STAIRS`, `LIFT`, `LOBBY` or `ENTRANCE` with the smallest straight-line plan distance to the target. Ties go to the lower code. Its short form (`04` §6.11) is used. Examples: `2F_CLASSROOM_A241` → Staircase A2d; `2F_HOD_A239` → Lift; `2F_ARYABHATA_HALL` → North Staircase; `2F_CENTRAL_LIBRARY` → Library Staircase; `2F_DRAWING_HALL` → East Staircase; `2F_CLASSROOM_A247_A248` → Lift.

### 4.6 Numbers

Room numbers are spoken in many ways: "one two three", "one twenty-three", "hundred and twenty-three", "nooru ippattu mooru", "ನೂರ ಇಪ್ಪತ್ಮೂರು", "೧೨೩". Number words are recognised by their keys, so the script and romanised forms below are equivalent.

| Class | English | Kannada |
|---|---|---|
| unit | zero 0 … nine 9 | sonne ಸೊನ್ನೆ 0, ondu ಒಂದು 1, eradu ಎರಡು 2, mooru ಮೂರು 3, naalku ನಾಲ್ಕು 4, aidu ಐದು 5, aaru ಆರು 6, elu ಏಳು 7, entu ಎಂಟು 8, ombattu ಒಂಬತ್ತು 9 |
| teen | ten 10 … nineteen 19 | hattu ಹತ್ತು 10, hannondu ಹನ್ನೊಂದು 11, hanneradu ಹನ್ನೆರಡು 12, hadimooru ಹದಿಮೂರು 13, hadinaalku ಹದಿನಾಲ್ಕು 14, hadinaidu ಹದಿನೈದು 15, hadinaaru ಹದಿನಾರು 16, hadinelu ಹದಿನೇಳು 17, hadinentu ಹದಿನೆಂಟು 18, hattombattu ಹತ್ತೊಂಬತ್ತು 19 |
| tens | twenty 20 … ninety 90 | ippattu ಇಪ್ಪತ್ತು 20, moovattu ಮೂವತ್ತು 30, nalavattu ನಲವತ್ತು 40, aivattu ಐವತ್ತು 50, aravattu ಅರವತ್ತು 60, eppattu ಎಪ್ಪತ್ತು 70, embattu ಎಂಬತ್ತು 80, tombattu ತೊಂಬತ್ತು 90 |
| hundred word | hundred (multiplier) | — |
| hundreds | — | nooru ನೂರು 100, innooru ಇನ್ನೂರು 200, munnooru ಮುನ್ನೂರು 300, naannooru ನಾನೂರು 400, ainooru ಐನೂರು 500, aarunooru ಆರುನೂರು 600, elunooru ಏಳುನೂರು 700, entunooru ಎಂಟುನೂರು 800, ombainooru ಒಂಬೈನೂರು 900 |
| digits | any digit string | value as written; one digit is a unit |

**Compound words** (Kannada sandhi), matched on keys:

- *Tens + unit*: a tens stem `ipat` 20, `muvat` 30, `nalavat` 40, `aivat` 50, `aravat` 60, `epat` 70, `embat` 80 or `tombat` 90, then optionally `a` or `u`, then exactly one unit tail `ondu` 1, `eradu` 2, `muru` 3, `nalku` 4, `aidu` 5, `aru` 6, `elu` 7, `entu` 8 or `ombatu` 9. ippattondu → 21, ippatteradu → 22, ippatmooru / ippattamooru / ಇಪ್ಪತ್ಮೂರು → 23.
- *Hundreds*: a hundreds stem `nur` 100, `inur` 200, `munur` 300, `nanur` 400, `ainur` 500, `arunur` 600, `elunur` 700, `entunur` 800 or `ombainur` 900. It is followed either by `u` or `a` alone (nooru, the oblique ನೂರ "noora" → 100), or by an optional `u`/`a` and then a number word or tens compound below 100. nurondu / ನೂರೊಂದು → 101, innooreradu → 202, ainooraidu → 505.

**Runs.** Consecutive number tokens form a run. Inside a run, "oh" or "o" followed by a number is 0, and "and" followed by a number is skipped. A run is evaluated as follows:

1. One token → its value (digit strings keep leading zeros: "02").
2. Only units → digits concatenated: "two two three" → 223, "ondu eradu mooru" → 123, "one oh one" → 101.
3. Exactly a teen, or a two-digit number that is not a multiple of 10, followed by one unit → concatenated: "twelve three" → 123, "12 3" → 123. A round tens word followed by a unit adds: "twenty three" → 23.
4. A unit followed by a tens word, a teen word or a two-digit number, with no hundreds word in the run → the unit counts hundreds: "one twenty three" → 123, "1 23" → 123.
5. Otherwise accumulate: "hundred" multiplies the pending value (1 if none) by 100 and adds it to the total. A hundreds word adds its value, or, when a value is pending, multiplies the pending value by 100 ("eradu nooru eradu" → 202). Every other value adds to the pending value. Result = total + pending: "hundred and twenty three" → 123, "nooru ippattu mooru" → 123, "two hundred two" → 202.

Then the room prefix join of §4.2 runs: "G 21" → `g21`, "A 241" → `a241` (`2F_CLASSROOM_A241`), "two forty seven" → `247` (`2F_CLASSROOM_A247_A248`, through its digits-only room key, §4.5.1).

### 4.7 Context and follow-ups

`parse(input, index, ctx)` is pure: every piece of context arrives in `ctx`.

| `ctx` field | Meaning |
|---|---|
| `start` | Current start node code or `null` (`05` §7.3.2) |
| `profile` | Current profile |
| `mode` | `normal` or `emergency` |
| `floor` | Floor on screen (`FLOOR_INFO` without a floor word) |
| `now` | Current time in ms |
| `lastTarget` | `{ codes, at }`, set when a `WHERE_IS` or `NAVIGATE` answer names a place, or when a candidate chip is tapped |

`VoiceController` keeps `lastAnswer` (`text_*`, `speech_*`) for `REPEAT` and the step pointer for `NEXT_STEP` / `PREV_STEP`. These belong to the controller, not to `parse()`.

**Anaphora.** If the intent is `NAVIGATE`, no place was mentioned, and `ctx.lastTarget` is at most 120 s old, then `target.codes = lastTarget.codes`, `target.match = 'context'` and `anaphora = true`. "Where is the library?" followed by "take me there", "route torsi" or "alli hogona" routes to the library. After 120 s the follow-up answers `voice.nav.no_target`. `WHERE_IS` never takes its target from context.

### 4.8 Answer templates (EN / KN)

The templates live in `public/voice.js` (`VOICE_TEXT`, Gate A7). The answer card always shows the text, and the same text is spoken when audio is on (§3.3). Kannada sentences follow `04` §6.11 and use separable forms, such as "— {floor}" and "{X} ಕಡೆಗೆ", so that any name can be inserted without inflecting it.

**Placeholders**

| Placeholder | Value |
|---|---|
| `{place}` | Name of the place (EN `name`, KN `name_kn`) with one trailing parenthetical removed, plus ` ({room_no})` when the result does not already contain the room number. "Aryabhata Seminar Hall" → "Aryabhata Seminar Hall (Semr-Adm)"; "Central Staircase (by the Lift)" → "Central Staircase"; "Staff A240" stays "Staff A240"; "Class Room A247 & A248" stays "Class Room A247 & A248"; a room printed without a number keeps its name ("H.O.D – east suite, west room") |
| `{floor}` / `{floor_lc}` | `floors.name` / `name_kn`; `{floor_lc}` is the English name in lower case |
| `{landmark}` | Short form (`04` §6.11) of the landmark node (§4.5.4) |
| `{d}` | `Math.round(distance_m)` of the route from the start with the effective profile |
| `{t}` | `max(1, round(eta_s / 60))` |
| `{step}` | `text_en` / `text_kn` of the route's first instruction (`04` §6.11) |
| `{Route}` / `{route}` | EN "Route" or "Step-free route"; KN "ಮಾರ್ಗ" or "ಮೆಟ್ಟಿಲು-ರಹಿತ ಮಾರ್ಗ" |
| `{dest}` | `{place}` for one code. For several codes, EN "the nearest one", KN "ಹತ್ತಿರದ ಸ್ಥಳ" |
| `{n}`, `{list}` | Candidate count. The list has up to 4 items, EN "{short} on the {floor_lc}", KN "{short} ({floor})". Items are joined with ", " and a final " and " (KN " ಮತ್ತು "). Beyond 4: EN ", and {k} more", KN ", ಮತ್ತು ಇನ್ನೂ {k}" |
| `{rooms}` | For `FLOOR_INFO`: nodes on the floor of type `CLASSROOM`, `LAB`, `OFFICE`, `HALL`, `LIBRARY`, `AMENITY` or `REFUGE`, ordered by x, then y, then code. Each item is the short form, plus ` ({room_no})` when the short form lacks it. Joined like `{list}`, at most 12 items |
| `{i}`, `{n}`, `{text}` | Step number, step count and instruction text |

**Templates**

| Key | EN | KN |
|---|---|---|
| `voice.where.one` | {place} is on the {floor_lc}, near the {landmark}. | {place} — {floor}, {landmark} ಹತ್ತಿರ. |
| `voice.where.one_dist` (start known and reachable) | {place} is on the {floor_lc}, near the {landmark}, {d} m from you. | {place} — {floor}, {landmark} ಹತ್ತಿರ, ನಿಮ್ಮಿಂದ {d} ಮೀಟರ್. |
| `voice.where.nearest` | The nearest is {place}, on the {floor_lc}, {d} m from you. | ಹತ್ತಿರದದು {place} — {floor}, ನಿಮ್ಮಿಂದ {d} ಮೀಟರ್. |
| `voice.where.need_start` | I found {n} places: {list}. Scan a QR plaque or choose where you are, and I'll find the nearest. | {n} ಸ್ಥಳಗಳು ಸಿಕ್ಕಿವೆ: {list}. ಹತ್ತಿರದದನ್ನು ತಿಳಿಯಲು QR ಫಲಕವನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಅಥವಾ ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಆರಿಸಿ. |
| `voice.where.none_reachable` | I found {n} places, but none can be reached from here right now. | {n} ಸ್ಥಳಗಳು ಸಿಕ್ಕಿವೆ, ಆದರೆ ಇಲ್ಲಿಂದ ಈಗ ಯಾವುದನ್ನೂ ತಲುಪಲು ಸಾಧ್ಯವಿಲ್ಲ. |
| `voice.where.no_target` | Which place are you looking for? For example: "Where is the library?" | ಯಾವ ಸ್ಥಳವನ್ನು ಹುಡುಕುತ್ತಿದ್ದೀರಿ? ಉದಾಹರಣೆ: "ಲೈಬ್ರರಿ ಎಲ್ಲಿದೆ?" |
| `voice.floor.list` | On the {floor_lc}: {rooms}. | {floor}: {rooms}. |
| `voice.nav.ok` | {Route} to {place}: {d} m, about {t} min. {step} | {place} ಕಡೆಗೆ {route}: {d} ಮೀಟರ್, ಸುಮಾರು {t} ನಿಮಿಷ. {step} |
| `voice.nav.no_start` | Where are you now? Scan the nearest QR plaque or choose your location, and I'll show the route to {dest}. | ನೀವು ಈಗ ಎಲ್ಲಿದ್ದೀರಿ? ಹತ್ತಿರದ QR ಫಲಕವನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಅಥವಾ ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಆರಿಸಿ. ನಂತರ {dest} ಕಡೆಗೆ ಮಾರ್ಗ ತೋರಿಸುತ್ತೇನೆ. |
| `voice.nav.no_target` | Where would you like to go? For example: "Take me to the HoD office." | ಎಲ್ಲಿಗೆ ಹೋಗಬೇಕು? ಉದಾಹರಣೆ: "ಎಚ್‌ಒಡಿ ಕಚೇರಿಗೆ ದಾರಿ ತೋರಿಸಿ." |
| `voice.nav.same` | You are already at {place}. | ನೀವು ಈಗಾಗಲೇ {place} ಬಳಿ ಇದ್ದೀರಿ. |
| `voice.nav.no_route.NO_PATH` | I couldn't find a route to {place} right now. | {place} ಕಡೆಗೆ ಈಗ ಮಾರ್ಗ ಸಿಗಲಿಲ್ಲ. |
| `voice.nav.no_route.NO_ACCESSIBLE_PATH` | There is no step-free route to {place} right now. | {place} ಕಡೆಗೆ ಈಗ ಮೆಟ್ಟಿಲು-ರಹಿತ ಮಾರ್ಗ ಇಲ್ಲ. |
| `voice.nav.no_route.DESTINATION_BLOCKED` | {place} is closed because of a hazard. | ಅಪಾಯದ ಕಾರಣ {place} ಈಗ ಮುಚ್ಚಲಾಗಿದೆ. |
| `voice.nav.no_route.ORIGIN_BLOCKED` | Your location is marked as a hazard. Press EMERGENCY EXIT. | ನಿಮ್ಮ ಸ್ಥಳದಲ್ಲಿ ಅಪಾಯ ಗುರುತಿಸಲಾಗಿದೆ. ತುರ್ತು ನಿರ್ಗಮನ ಬಟನ್ ಒತ್ತಿ. |
| `voice.nav.no_route.DESTINATION_NOT_ACCESSIBLE` | {place} cannot be reached step-free. | {place} ಅನ್ನು ಮೆಟ್ಟಿಲು ಇಲ್ಲದೆ ತಲುಪಲು ಸಾಧ್ಯವಿಲ್ಲ. |
| `voice.emergency.locked` | Emergency mode is on. Follow the green route. When you are safe, press "I am safe". | ತುರ್ತು ಮೋಡ್ ಚಾಲನೆಯಲ್ಲಿದೆ. ಹಸಿರು ಮಾರ್ಗವನ್ನು ಅನುಸರಿಸಿ. ಸುರಕ್ಷಿತವಾದ ನಂತರ "ನಾನು ಸುರಕ್ಷಿತವಾಗಿದ್ದೇನೆ" ಒತ್ತಿ. |
| `voice.sos.open` | Press Send SOS to alert the rescue team. It shares your location. | ರಕ್ಷಣಾ ತಂಡಕ್ಕೆ ತಿಳಿಸಲು "SOS ಕಳುಹಿಸಿ" ಒತ್ತಿ. ಇದು ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಹಂಚಿಕೊಳ್ಳುತ್ತದೆ. |
| `voice.stopped` (shown, not spoken) | Stopped. | ನಿಲ್ಲಿಸಲಾಗಿದೆ. |
| `voice.cancel.ok` | Route cleared. | ಮಾರ್ಗವನ್ನು ತೆಗೆದುಹಾಕಲಾಗಿದೆ. |
| `voice.cancel.none` | There is no route to clear. | ತೆಗೆದುಹಾಕಲು ಯಾವುದೇ ಮಾರ್ಗವಿಲ್ಲ. |
| `voice.access.on` | Step-free routes on. I will avoid stairs and steps. | ಮೆಟ್ಟಿಲು-ರಹಿತ ಮಾರ್ಗ ಆನ್ ಆಗಿದೆ. ಮೆಟ್ಟಿಲುಗಳನ್ನು ತಪ್ಪಿಸುತ್ತೇನೆ. |
| `voice.access.off` | Standard routes on. Stairs may be used. | ಸಾಮಾನ್ಯ ಮಾರ್ಗ ಆನ್ ಆಗಿದೆ. ಮೆಟ್ಟಿಲುಗಳನ್ನು ಬಳಸಬಹುದು. |
| `voice.lang.kn` | OK, I will answer in Kannada. | ಸರಿ, ಇನ್ನು ಮುಂದೆ ಕನ್ನಡದಲ್ಲಿ ಉತ್ತರಿಸುತ್ತೇನೆ. |
| `voice.lang.en` | OK, I will answer in English. | ಸರಿ, ಇನ್ನು ಮುಂದೆ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಉತ್ತರಿಸುತ್ತೇನೆ. |
| `voice.repeat.none` | There is nothing to repeat yet. | ಪುನರಾವರ್ತಿಸಲು ಇನ್ನೂ ಏನೂ ಇಲ್ಲ. |
| `voice.step.say` | Step {i} of {n}. {text} | ಹಂತ {i}/{n}. {text} |
| `voice.step.first` | This is the first step. | ಇದು ಮೊದಲ ಹಂತ. |
| `voice.step.last` | This is the last step. | ಇದು ಕೊನೆಯ ಹಂತ. |
| `voice.step.none` | No route is active. Ask me for a place first. | ಯಾವುದೇ ಮಾರ್ಗ ಚಾಲನೆಯಲ್ಲಿಲ್ಲ. ಮೊದಲು ಸ್ಥಳವನ್ನು ಕೇಳಿ. |
| `voice.help` | You can ask: "Where is classroom A241?", "Take me to the HoD office", "Wheelchair way beku", "Emergency exit yavdu?" or "What is the placement of this college?" | ಹೀಗೆ ಕೇಳಬಹುದು: "ಕ್ಲಾಸ್‌ರೂಮ್ A241 ಎಲ್ಲಿದೆ?", "ಎಚ್‌ಒಡಿ ಕಚೇರಿಗೆ ದಾರಿ ತೋರಿಸಿ", "ವೀಲ್‌ಚೇರ್ ದಾರಿ ಬೇಕು", "ತುರ್ತು ನಿರ್ಗಮನ ಎಲ್ಲಿದೆ?" ಅಥವಾ "ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಎಷ್ಟು ಆಗಿದೆ?" |
| `voice.unknown` | Sorry, I didn't understand that. Try one of these, or type your question. | ಕ್ಷಮಿಸಿ, ಅರ್ಥವಾಗಲಿಲ್ಲ. ಇವುಗಳಲ್ಲಿ ಒಂದನ್ನು ಪ್ರಯತ್ನಿಸಿ, ಅಥವಾ ಟೈಪ್ ಮಾಡಿ. |
| `voice.kb.missing` | I don't have verified information about that yet. | ಅದರ ಬಗ್ಗೆ ಪರಿಶೀಲಿತ ಮಾಹಿತಿ ಇನ್ನೂ ನನ್ನ ಬಳಿ ಇಲ್ಲ. |

The microphone error messages (§3.1), the voice notices (§3.4) and the missing-Kannada-voice note (§3.3) are in the same table.

**Worked answers** (start `G_ENTRANCE`, standard profile, no crowd; distances from `04` §6):

| Utterance | Answer (EN) | Answer (KN) |
|---|---|---|
| Where is classroom A241? | Class Room A241 is on the second floor, near the Staircase A2d, 81 m from you. | ತರಗತಿ ಕೊಠಡಿ A241 — ಎರಡನೇ ಮಹಡಿ, ಮೆಟ್ಟಿಲು A2d ಹತ್ತಿರ, ನಿಮ್ಮಿಂದ 81 ಮೀಟರ್. |
| Where is the nearest washroom? | The nearest is Gents Toilet – Corr-Ad2, on the second floor, 73 m from you. | ಹತ್ತಿರದದು ಪುರುಷರ ಶೌಚಾಲಯ – Corr-Ad2 — ಎರಡನೇ ಮಹಡಿ, ನಿಮ್ಮಿಂದ 73 ಮೀಟರ್. |
| Staff room ellide? | The nearest is Staff A238, on the second floor, 64 m from you. | ಹತ್ತಿರದದು ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ A238 — ಎರಡನೇ ಮಹಡಿ, ನಿಮ್ಮಿಂದ 64 ಮೀಟರ್. |
| Take me to the HoD office | Route to H.O.D A239: 64 m, about 1 min. Start at Ground Entrance – Lift Lobby. Turn left and walk 4 m toward Central Staircase. | ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿ A239 ಕಡೆಗೆ ಮಾರ್ಗ: 64 ಮೀಟರ್, ಸುಮಾರು 1 ನಿಮಿಷ. ಪ್ರಾರಂಭ: ನೆಲ ಮಹಡಿ ಪ್ರವೇಶ – ಲಿಫ್ಟ್ ಲಾಬಿ. ಎಡಕ್ಕೆ ತಿರುಗಿ, ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು ಕಡೆಗೆ 4 ಮೀಟರ್ ನಡೆಯಿರಿ. |
| What's on the second floor? | On the second floor: Central Library Books Section, Store A242, Class Room A243, Class Room A244, Class Room A241, Ladies Toilet, Gents Toilet, Class Room A245, Staff A246, Staff A240, H.O.D A239, IGNOU, and 19 more. | ಎರಡನೇ ಮಹಡಿ: ಕೇಂದ್ರ ಗ್ರಂಥಾಲಯ, ಉಗ್ರಾಣ A242, ತರಗತಿ ಕೊಠಡಿ A243, ತರಗತಿ ಕೊಠಡಿ A244, ತರಗತಿ ಕೊಠಡಿ A241, ಮಹಿಳೆಯರ ಶೌಚಾಲಯ, ಪುರುಷರ ಶೌಚಾಲಯ, ತರಗತಿ ಕೊಠಡಿ A245, ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ A246, ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ A240, ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿ A239, ಇಗ್ನೋ, ಮತ್ತು ಇನ್ನೂ 19. |
| Where is the library? (no start) | Central Library Books Section is on the second floor, near the Library Staircase. | ಕೇಂದ್ರ ಗ್ರಂಥಾಲಯ – ಪುಸ್ತಕ ವಿಭಾಗ — ಎರಡನೇ ಮಹಡಿ, ಗ್ರಂಥಾಲಯ ಮೆಟ್ಟಿಲು ಹತ್ತಿರ. |

### 4.9 Acceptance corpus

#### 4.9.1 The 40-utterance corpus (TC-V-01)

Run with `ctx.start = G_ENTRANCE`. A row passes when the intent matches and, where given, the target codes (as a set), profile, facet and floor match. Acceptance: at least 34 of 40 (85 %, PRD goal G4). Release target: 40 of 40, which the reference prototype achieves. Tokens are listed so that an implementation can be debugged step by step.

| # | Utterance | Form | Tokens after §4.2–§4.6 | Intent | Target / modifier | Conf. |
|---|---|---|---|---|---|---|
| 1 | Where is classroom A241? | EN | `vere is klasrum a241` | `WHERE_IS` | 2F_CLASSROOM_A241 (exact) | 1.00 |
| 2 | Take me to the HoD office | EN | `take me to te hod ofise` | `NAVIGATE` | 2F_HOD_A239 (exact) | 1.00 |
| 3 | How do I get to the seminar hall | EN | `hov do i get to te seminar hal` | `NAVIGATE` | 2F_ARYABHATA_HALL (exact) | 1.00 |
| 4 | Navigate to room 245 | EN | `navigate to rum 245` | `NAVIGATE` | 2F_CLASSROOM_A245 (exact) | 1.00 |
| 5 | Where is the nearest washroom? | EN | `vere is te nearest vasrum` | `WHERE_IS` | 2F_WC_E_GENTS, 2F_WC_E_LADIES, 2F_WC_GENTS, 2F_WC_LADIES, 2F_WC_N_GENTS, 2F_WC_N_LADIES (exact) | 1.00 |
| 6 | Find the library | EN | `find te library` | `WHERE_IS` | 2F_CENTRAL_LIBRARY (exact) | 1.00 |
| 7 | Show me the way to the Aryabhata hall | EN | `sov me te vay to te aryabata hal` | `NAVIGATE` | 2F_ARYABHATA_HALL (exact) | 1.00 |
| 8 | I use a wheelchair, route to room 247 | EN | `i use a vilcair route to rum 247` | `NAVIGATE` | 2F_CLASSROOM_A247_A248 (exact); profile accessible | 1.00 |
| 9 | Emergency! Where is the exit? | EN | `emergensy vere is te eksit` | `EMERGENCY_EXIT` | — | 1.00 |
| 10 | There is smoke, get me out | EN | `tere is smoke get me out` | `EMERGENCY_EXIT` | — | 1.00 |
| 11 | What is the placement of this college? | EN | `vat is te plasement of tis kolege` | `PLACEMENT_INFO` | facet OVERVIEW | 1.00 |
| 12 | What is the highest package? | EN | `vat is te higest pakage` | `PLACEMENT_INFO` | facet HIGHEST | 0.80 |
| 13 | Which companies recruited CSE students? | EN | `vic kompanies rekruited kse students` | `PLACEMENT_INFO` | facet CSE | 1.00 |
| 14 | What’s on the second floor? | EN | `vats on te sekond flur` | `FLOOR_INFO` | floor 2F | 0.70 |
| 15 | Repeat that | EN | `repeat tat` | `REPEAT` | — | 1.00 |
| 16 | Next step | EN | `nekst step` | `NEXT_STEP` | — | 1.00 |
| 17 | Stop talking | EN | `stop talking` | `STOP` | — | 1.00 |
| 18 | Send SOS | EN | `send sos` | `SOS` | — | 1.00 |
| 19 | Step-free route please | EN | `step fri route please` | `ACCESSIBLE_ON` | profile accessible | 0.90 |
| 20 | Speak in Kannada | EN | `speak in kanada` | `LANGUAGE_KN` | — | 0.90 |
| 21 | A238 ellide? | Kanglish | `a238 elide` | `WHERE_IS` | 2F_STAFF_A238 (room) | 1.00 |
| 22 | HoD room ge route torsi | Kanglish | `hod rum ge route torsi` | `NAVIGATE` | 2F_HOD_A239 (exact) | 1.00 |
| 23 | Wheelchair way beku | Kanglish | `vilcair vay beku` | `ACCESSIBLE_ON` | profile accessible | 0.90 |
| 24 | Emergency exit yavdu? | Kanglish | `emergensy eksit yavdu` | `EMERGENCY_EXIT` | — | 1.00 |
| 25 | Store A 242 ge hogbeku | Kanglish | `store a242 ge hogbeku` | `NAVIGATE` | 2F_STORE_A242 (exact) | 1.00 |
| 26 | IGNOU elli ide? | Kanglish | `ignou eli ide` | `WHERE_IS` | 2F_IGNOU (exact) | 1.00 |
| 27 | Ladies toilet ellide? | Kanglish | `ladies toilet elide` | `WHERE_IS` | 2F_WC_E_LADIES, 2F_WC_LADIES, 2F_WC_N_LADIES (exact) | 1.00 |
| 28 | Lift hattira kardukondu hogi | Kanglish | `lift hatira kardukondu hogi` | `NAVIGATE` | 1F_LIFT, 2F_LIFT, G_LIFT (exact) | 1.00 |
| 29 | Placement details helu | Kanglish | `plasement details helu` | `PLACEMENT_INFO` | facet OVERVIEW | 1.00 |
| 30 | Highest package eshtu? | Kanglish | `higest pakage estu` | `PLACEMENT_INFO` | facet HIGHEST | 0.80 |
| 31 | Eradane mahadi alli enide? | Kanglish | `eradane mahadi ali enide` | `FLOOR_INFO` | floor 2F | 0.70 |
| 32 | Mettilu beda, lift alli hogona | Kanglish | `metilu beda lift ali hogona` | `ACCESSIBLE_ON` | profile accessible | 1.00 |
| 33 | Benki ide, horage hogbeku | Kanglish | `benki ide horage hogbeku` | `EMERGENCY_EXIT` | — | 1.00 |
| 34 | Matte helu | Kanglish | `mate helu` | `REPEAT` | — | 0.90 |
| 35 | Room number innooru nalavattaidu ellide | Kanglish | `rum number 245 elide` | `WHERE_IS` | 2F_CLASSROOM_A245 (room) | 1.00 |
| 36 | ಕ್ಲಾಸ್‌ರೂಮ್ ೨೪೧ ಎಲ್ಲಿದೆ? | Kannada | `klasrum 241 elide` | `WHERE_IS` | 2F_CLASSROOM_A241 (room) | 1.00 |
| 37 | ಎಚ್‌ಒಡಿ ಕಚೇರಿಗೆ ದಾರಿ ತೋರಿಸಿ | Kannada | `ecodi kacerige dari torisi` | `NAVIGATE` | 2F_HOD_A239 (exact) | 1.00 |
| 38 | ಹತ್ತಿರದ ಶೌಚಾಲಯ ಎಲ್ಲಿದೆ? | Kannada | `hatirada saucalaya elide` | `WHERE_IS` | 2F_WC_E_GENTS, 2F_WC_E_LADIES, 2F_WC_GENTS, 2F_WC_LADIES, 2F_WC_N_GENTS, 2F_WC_N_LADIES (exact) | 1.00 |
| 39 | ತುರ್ತು ನಿರ್ಗಮನ ಎಲ್ಲಿದೆ? | Kannada | `turtu nirgamana elide` | `EMERGENCY_EXIT` | — | 1.00 |
| 40 | ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಎಷ್ಟು ಆಗಿದೆ? | Kannada | `plesment estu agide` | `PLACEMENT_INFO` | facet OVERVIEW | 1.00 |

#### 4.9.2 Supplementary set S (TC-V-12, regression, 34 of 34 required)

These cases protect the rules that the corpus alone does not exercise: R1 with a question, R4 with and without a start, R5 inside an emergency, R6, R8, floor phrases, context expiry and the Kannada-script loanword aliases.

| # | Input | Context | Expected |
|---|---|---|---|
| S1 | Where is the east exit? | — | `WHERE_IS` `G_EXIT_STAIRS_E` (no emergency word, so not R1) |
| S2 | Where is the fire exit? | — | `EMERGENCY_EXIT` (R1) |
| S3 | wheelchair, there is a fire | — | `EMERGENCY_EXIT`, profile accessible (R1 + R5) |
| S4 | Where is the first floor? | — | `WHERE_IS`, floor 1F, no target (floor phrase is not a place) |
| S5 | take the lift to the seminar hall | — | `NAVIGATE` `2F_ARYABHATA_HALL`, profile accessible |
| S6 | Library ge lift alli hogona | — | `NAVIGATE` `2F_CENTRAL_LIBRARY`, profile accessible (R6) |
| S7 | A 241 | start `G_ENTRANCE` | `NAVIGATE` `2F_CLASSROOM_A241` (room; prefix join "A 241") |
| S8 | two forty seven | start `G_ENTRANCE` | `NAVIGATE` `2F_CLASSROOM_A247_A248` (room; digits-only key 247) |
| S9 | staff room | — | `WHERE_IS`, the four staff rooms (R4, no start) |
| S10 | staff room | start `G_ENTRANCE` | `NAVIGATE`, the four staff rooms (R4, start known) |
| S11 | ಇನ್ನೂರ ನಲವತ್ತೆಂಟು ಎಲ್ಲಿದೆ | — | `WHERE_IS` `2F_CLASSROOM_A247_A248` (oblique hundreds + sandhi → 248) |
| S12 | central staircase ellide | — | `WHERE_IS` `2F_STAIRS_C` |
| S13 | who is the dean | — | `PLACEMENT_INFO`, facet CONTACT |
| S14 | What is the average package | — | `PLACEMENT_INFO`, facet AVERAGE |
| S15 | HoD yelliddare | — | `WHERE_IS` `2F_HOD_A239` ("ye" rule + ಎಲ್ಲಿದ್ದಾರೆ) |
| S16 | ಲೈಬ್ರರಿ ಎಲ್ಲಿದೆ | — | `WHERE_IS` `2F_CENTRAL_LIBRARY` (loanword alias) |
| S17 | ಆರ್ಯಭಟ ಹಾಲ್ ಎಲ್ಲಿದೆ | — | `WHERE_IS` `2F_ARYABHATA_HALL` (Kannada-script alias) |
| S18 | ಸಿಎಸ್‌ಇ ಆಫೀಸ್ ಎಲ್ಲಿದೆ | — | `WHERE_IS` `2F_HOD_A239` |
| S19 | ಸ್ಟಾಫ್ ರೂಮ್ ಎಲ್ಲಿದೆ | — | `WHERE_IS`, the four staff rooms (loanword alias) |
| S20 | ಡ್ರಾಯಿಂಗ್ ಹಾಲ್ ಎಲ್ಲಿದೆ | — | `WHERE_IS` `2F_DRAWING_HALL` |
| S21 | ಎಚ್‌ಒಡಿ ರೂಮ್ ಗೆ ರೂಟ್ ತೋರಿಸಿ | — | `NAVIGATE` `2F_HOD_A239` (kn-IN form of corpus 22) |
| S22 | ವೀಲ್‌ಚೇರ್ ದಾರಿ ಬೇಕು | — | `ACCESSIBLE_ON` (the `voice.help` example) |
| S23 | ಎಮರ್ಜೆನ್ಸಿ ಎಕ್ಸಿಟ್ ಯಾವುದು | — | `EMERGENCY_EXIT` (kn-IN form of corpus 24) |
| S24 | ಹೈಯೆಸ್ಟ್ ಪ್ಯಾಕೇಜ್ ಎಷ್ಟು | — | `PLACEMENT_INFO`, facet HIGHEST |
| S25 | ಮುಂದಿನ ಹಂತ | — | `NEXT_STEP` |
| S26 | ರಿಪೀಟ್ | — | `REPEAT` |
| S27 | blah blah | — | `UNKNOWN` |
| S28 | take me there | start `G_ENTRANCE`, last target `2F_CENTRAL_LIBRARY` 30 s ago | `NAVIGATE` `2F_CENTRAL_LIBRARY`, match `context`, anaphora true |
| S29 | take me there | same, 130 s ago | `NAVIGATE`, no target (answers `voice.nav.no_target`) |
| S30 | alternatives ["where is the lap top", "where is the library"] | start `G_ENTRANCE` | alternative 2: `WHERE_IS` `2F_CENTRAL_LIBRARY` (R8) |
| S31 | alternatives ["where is the first floor", "where is the fire floor"] | — | alternative 1: `WHERE_IS`, floor 1F (R8; not an emergency) |
| S32 | ಸಹಾಯ | — | `HELP` (in emergency mode the controller treats it as `SOS`, §4.1) |
| S33 | Kannada | — | `LANGUAGE_KN` |
| S34 | ಸಹಾಯ ಮಾಡಿ | — | `SOS` (the two-token phrase is matched before the one-token `HELP` phrase) |

**Performance (TC-V-11).** In 2,000 timed parses of the corpus on the development container (Node 22, dataset 2.0.0 with 436 index entries), the parser took a median of 2.2 ms, a 95th percentile of 7.1 ms and a maximum of 11.8 ms per utterance. The budget on a mid-range phone is 50 ms per utterance, including place resolution.

## 5. Knowledge base (`data/knowledge-base.json`)

### 5.1 Rules

| # | Rule |
|---|---|
| K1 | The assistant answers placement and campus questions **only** from this file. If no entry covers a question, it answers `voice.kb.missing` (§4.8). It never adds a number, name, company, phone number, e-mail address, room or year that the file does not contain (V4) |
| K2 | Every entry names a source in the top-level `provenance` map. The answer card always shows the provenance line, and while the source's `status` is `PENDING_SIGNOFF` the line includes the pending note (`05` §7.3.7) |
| K3 | Wording does not add relations that were not supplied. For example, the file says "more than 180 recruiters" and "184 offers" for CSE, not "180 recruiters visited the campus" or "184 CSE students were placed" |
| K4 | Speech uses `speech_en` / `speech_kn` when present, so that currency is spoken naturally ("40 lakh rupees per year", not "rupees 40 L P A"). Otherwise `answer_*` is spoken |
| K5 | The file is static data, served by `GET /api/knowledge` (`04` §4.11) and cached for one hour. Editing it needs a redeploy. There is no runtime editing |
| K6 | Kannada text in the file is pending native review (Gate A7). Company names stay in Latin script in both languages |

### 5.2 Schema (`bw-kb/1`)

| Field | Type | Rule |
|---|---|---|
| `schema` | `"bw-kb/1"` | Required. Any other value: the loader rejects the file and the assistant answers `voice.kb.missing` for every knowledge intent |
| `version` | string | Content version, e.g. `"2026.12.22-1"`, shown in the "About voice" dialog |
| `building_id` | string | `CSE_BLOCK`. Future buildings have their own entries (`08` §9) |
| `provenance` | map id → Source | At least one source |
| `entries` | Entry[] | At least one entry. `id` values are unique |

**Source**

| Field | Type | Rule |
|---|---|---|
| `label_en`, `label_kn` | string | Who supplied or owns the facts. Shown as "Source: {label}" |
| `status` | `PENDING_SIGNOFF` \| `VERIFIED` | |
| `pending_note_en`, `pending_note_kn` | string | Shown in brackets after the label while pending |
| `pending_speech_en`, `pending_speech_kn` | string | Spoken once per session after the first answer from this source while pending |
| `supplied_by`, `supplied_on` | string, ISO date | Who gave the facts and when |
| `verified_by`, `verified_on` | string \| null | Filled when the gate is signed. `status` becomes `VERIFIED` and the pending fields are removed |
| `gate` | string | The PRD gate that verifies the source (`01` §9) |

**Entry**

| Field | Type | Rule |
|---|---|---|
| `id` | string | `placement.overview`, `placement.highest`, … |
| `intent` | `PLACEMENT_INFO` \| `CAMPUS_INFO` | |
| `facet` | facet \| null | Required for `PLACEMENT_INFO`; one entry per facet |
| `source` | provenance id | Must exist in `provenance` |
| `title_en`, `title_kn` | string | Card title |
| `answer_en`, `answer_kn` | string | Shown on the card. At most 320 characters |
| `speech_en`, `speech_kn` | string | Optional spoken form (K4) |
| `facts` | Fact[] | Optional fact table, at most 8 rows: `{ label_en, label_kn, value_en, value_kn }` |
| `append_floor_lists` | boolean | Optional. `true` on `campus.about`: the card appends `voice.floor.list` for every floor, generated from the graph, so room facts are never copied into this file (V4) |

`tests/data.test.js` checks the schema, the unique ids, that every source exists, that each facet has exactly one entry, the length limits, and that every number in `answer_en` also appears in `answer_kn` (TC-D-06).

### 5.3 Campus entry (`campus.about`)

The entry names the institution and department. The rooms come from the graph through `append_floor_lists`, so the answer is always in step with the map. Its source is the project documents, pending the HoD's sign-off on room numbers and functions (Gate A2).

### 5.4 Placement entries and facet selection

`PLACEMENT_INFO` uses the entry whose `facet` equals the parse's facet (§4.4.2; default `OVERVIEW`).

| Facet | Entry | Typical questions (all parse to this facet) |
|---|---|---|
| `OVERVIEW` | `placement.overview` | "What is the placement of this college?", "Placement details helu", "ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಎಷ್ಟು ಆಗಿದೆ?" |
| `HIGHEST` | `placement.highest` | "What is the highest package?", "Highest package eshtu?" |
| `AVERAGE` | `placement.average` | "What is the average package" |
| `CSE` | `placement.cse` | "Which companies recruited CSE students?" |
| `RECRUITERS` | `placement.recruiters` | "How many companies came?" |
| `CONTACT` | `placement.contact` | "Who is the dean", "Who is the placement officer?" |

The card shows the title, the answer, the fact table and the provenance line. Below it are chips for the other facets ("Highest package", "Average package", "CSE offers", "Recruiters", "Placement contact"), so a user can browse without speaking again.

### 5.5 Complete file (v1.0)

```json
{
  "schema": "bw-kb/1",
  "version": "2026.12.22-1",
  "building_id": "CSE_BLOCK",
  "provenance": {
    "TP2026": {
      "label_en": "BIET Training & Placement cell, 2026 batch",
      "label_kn": "ಬಿಐಇಟಿ ತರಬೇತಿ ಮತ್ತು ಉದ್ಯೋಗ ನಿಯೋಜನಾ ಘಟಕ, 2026 ಬ್ಯಾಚ್",
      "status": "PENDING_SIGNOFF",
      "pending_note_en": "figures pending T&P sign-off",
      "pending_note_kn": "ಅಂಕಿಅಂಶಗಳು ಘಟಕದ ದೃಢೀಕರಣಕ್ಕೆ ಬಾಕಿ ಇವೆ",
      "pending_speech_en": "These figures are awaiting confirmation by the Training and Placement cell.",
      "pending_speech_kn": "ಈ ಅಂಕಿಅಂಶಗಳು ತರಬೇತಿ ಮತ್ತು ಉದ್ಯೋಗ ನಿಯೋಜನಾ ಘಟಕದ ದೃಢೀಕರಣಕ್ಕಾಗಿ ಕಾಯುತ್ತಿವೆ.",
      "supplied_by": "Project owner",
      "supplied_on": "2026-12-12",
      "verified_by": null,
      "verified_on": null,
      "gate": "A3"
    },
    "PROJECT_DOCS": {
      "label_en": "CSE wayfinding project documents",
      "label_kn": "ಸಿಎಸ್‌ಇ ದಾರಿ ತೋರಿಸುವ ಯೋಜನೆಯ ದಾಖಲೆಗಳು",
      "status": "PENDING_SIGNOFF",
      "pending_note_en": "room details pending HoD sign-off",
      "pending_note_kn": "ಕೊಠಡಿ ವಿವರಗಳು ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ದೃಢೀಕರಣಕ್ಕೆ ಬಾಕಿ ಇವೆ",
      "pending_speech_en": "Room details are awaiting confirmation by the Head of Department.",
      "pending_speech_kn": "ಕೊಠಡಿ ವಿವರಗಳು ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ದೃಢೀಕರಣಕ್ಕಾಗಿ ಕಾಯುತ್ತಿವೆ.",
      "supplied_by": "Project owner",
      "supplied_on": "2026-12-12",
      "verified_by": null,
      "verified_on": null,
      "gate": "A2"
    }
  },
  "entries": [
    {
      "id": "campus.about",
      "intent": "CAMPUS_INFO",
      "facet": null,
      "source": "PROJECT_DOCS",
      "title_en": "About the CSE department",
      "title_kn": "ಸಿಎಸ್‌ಇ ವಿಭಾಗದ ಬಗ್ಗೆ",
      "answer_en": "Department of Computer Science and Engineering, Bapuji Institute of Engineering and Technology (BIET), Davangere. It is on the second floor of the Administrative Block.",
      "answer_kn": "ಕಂಪ್ಯೂಟರ್ ಸೈನ್ಸ್ ಮತ್ತು ಎಂಜಿನಿಯರಿಂಗ್ ವಿಭಾಗ, ಬಾಪೂಜಿ ಇಂಜಿನಿಯರಿಂಗ್ ಮತ್ತು ತಂತ್ರಜ್ಞಾನ ಸಂಸ್ಥೆ (ಬಿಐಇಟಿ), ದಾವಣಗೆರೆ. ಇದು ಆಡಳಿತ ಕಟ್ಟಡದ ಎರಡನೇ ಮಹಡಿಯಲ್ಲಿದೆ.",
      "append_floor_lists": true
    },
    {
      "id": "placement.overview",
      "intent": "PLACEMENT_INFO",
      "facet": "OVERVIEW",
      "source": "TP2026",
      "title_en": "Placements — 2026 batch",
      "title_kn": "ಉದ್ಯೋಗ ನಿಯೋಜನೆ — 2026 ಬ್ಯಾಚ್",
      "answer_en": "BIET placements, 2026 batch: 639 students placed, 54 placement drives and more than 180 recruiters. Highest package ₹40 LPA; average package ₹5.54 LPA.",
      "answer_kn": "ಬಿಐಇಟಿ ಉದ್ಯೋಗ ನಿಯೋಜನೆ, 2026 ಬ್ಯಾಚ್: 639 ವಿದ್ಯಾರ್ಥಿಗಳಿಗೆ ಉದ್ಯೋಗ, 54 ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಡ್ರೈವ್‌ಗಳು ಮತ್ತು 180 ಕ್ಕೂ ಹೆಚ್ಚು ನೇಮಕಾತಿ ಸಂಸ್ಥೆಗಳು. ಗರಿಷ್ಠ ಪ್ಯಾಕೇಜ್ ₹40 LPA; ಸರಾಸರಿ ಪ್ಯಾಕೇಜ್ ₹5.54 LPA.",
      "speech_en": "BIET placements for the 2026 batch: 639 students placed, 54 placement drives, and more than 180 recruiters. The highest package is 40 lakh rupees per year, and the average package is 5.54 lakh rupees per year.",
      "speech_kn": "2026 ಬ್ಯಾಚ್‌ನಲ್ಲಿ 639 ವಿದ್ಯಾರ್ಥಿಗಳಿಗೆ ಉದ್ಯೋಗ ಸಿಕ್ಕಿದೆ. 54 ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಡ್ರೈವ್‌ಗಳು, 180 ಕ್ಕೂ ಹೆಚ್ಚು ನೇಮಕಾತಿ ಸಂಸ್ಥೆಗಳು. ಗರಿಷ್ಠ ಪ್ಯಾಕೇಜ್ ವರ್ಷಕ್ಕೆ 40 ಲಕ್ಷ ರೂಪಾಯಿ, ಸರಾಸರಿ ಪ್ಯಾಕೇಜ್ ವರ್ಷಕ್ಕೆ 5.54 ಲಕ್ಷ ರೂಪಾಯಿ.",
      "facts": [
        { "label_en": "Students placed", "label_kn": "ಉದ್ಯೋಗ ಪಡೆದ ವಿದ್ಯಾರ್ಥಿಗಳು", "value_en": "639", "value_kn": "639" },
        { "label_en": "Placement drives", "label_kn": "ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಡ್ರೈವ್‌ಗಳು", "value_en": "54", "value_kn": "54" },
        { "label_en": "Recruiters", "label_kn": "ನೇಮಕಾತಿ ಸಂಸ್ಥೆಗಳು", "value_en": "180+", "value_kn": "180+" },
        { "label_en": "Highest package", "label_kn": "ಗರಿಷ್ಠ ಪ್ಯಾಕೇಜ್", "value_en": "₹40 LPA", "value_kn": "₹40 LPA" },
        { "label_en": "Average package", "label_kn": "ಸರಾಸರಿ ಪ್ಯಾಕೇಜ್", "value_en": "₹5.54 LPA", "value_kn": "₹5.54 LPA" },
        { "label_en": "CSE offers", "label_kn": "ಸಿಎಸ್‌ಇ ಆಫರ್‌ಗಳು", "value_en": "184", "value_kn": "184" }
      ]
    },
    {
      "id": "placement.highest",
      "intent": "PLACEMENT_INFO",
      "facet": "HIGHEST",
      "source": "TP2026",
      "title_en": "Highest package — 2026 batch",
      "title_kn": "ಗರಿಷ್ಠ ಪ್ಯಾಕೇಜ್ — 2026 ಬ್ಯಾಚ್",
      "answer_en": "The highest package for the 2026 batch is ₹40 LPA.",
      "answer_kn": "2026 ಬ್ಯಾಚ್‌ನ ಗರಿಷ್ಠ ಪ್ಯಾಕೇಜ್ ₹40 LPA.",
      "speech_en": "The highest package for the 2026 batch is 40 lakh rupees per year.",
      "speech_kn": "2026 ಬ್ಯಾಚ್‌ನ ಗರಿಷ್ಠ ಪ್ಯಾಕೇಜ್ ವರ್ಷಕ್ಕೆ 40 ಲಕ್ಷ ರೂಪಾಯಿ.",
      "facts": [
        { "label_en": "Highest package", "label_kn": "ಗರಿಷ್ಠ ಪ್ಯಾಕೇಜ್", "value_en": "₹40 LPA", "value_kn": "₹40 LPA" },
        { "label_en": "Average package", "label_kn": "ಸರಾಸರಿ ಪ್ಯಾಕೇಜ್", "value_en": "₹5.54 LPA", "value_kn": "₹5.54 LPA" }
      ]
    },
    {
      "id": "placement.average",
      "intent": "PLACEMENT_INFO",
      "facet": "AVERAGE",
      "source": "TP2026",
      "title_en": "Average package — 2026 batch",
      "title_kn": "ಸರಾಸರಿ ಪ್ಯಾಕೇಜ್ — 2026 ಬ್ಯಾಚ್",
      "answer_en": "The average package for the 2026 batch is ₹5.54 LPA.",
      "answer_kn": "2026 ಬ್ಯಾಚ್‌ನ ಸರಾಸರಿ ಪ್ಯಾಕೇಜ್ ₹5.54 LPA.",
      "speech_en": "The average package for the 2026 batch is 5.54 lakh rupees per year.",
      "speech_kn": "2026 ಬ್ಯಾಚ್‌ನ ಸರಾಸರಿ ಪ್ಯಾಕೇಜ್ ವರ್ಷಕ್ಕೆ 5.54 ಲಕ್ಷ ರೂಪಾಯಿ.",
      "facts": [
        { "label_en": "Average package", "label_kn": "ಸರಾಸರಿ ಪ್ಯಾಕೇಜ್", "value_en": "₹5.54 LPA", "value_kn": "₹5.54 LPA" },
        { "label_en": "Highest package", "label_kn": "ಗರಿಷ್ಠ ಪ್ಯಾಕೇಜ್", "value_en": "₹40 LPA", "value_kn": "₹40 LPA" }
      ]
    },
    {
      "id": "placement.cse",
      "intent": "PLACEMENT_INFO",
      "facet": "CSE",
      "source": "TP2026",
      "title_en": "CSE offers — 2026 batch",
      "title_kn": "ಸಿಎಸ್‌ಇ ಆಫರ್‌ಗಳು — 2026 ಬ್ಯಾಚ್",
      "answer_en": "Computer Science and Engineering, 2026 batch: 184 offers. Recruiters include TCS, Cognizant, Infosys, LTIMindtree, HashedIn, IBM, Deloitte, KPMG and Mercedes-Benz.",
      "answer_kn": "ಕಂಪ್ಯೂಟರ್ ಸೈನ್ಸ್ ಮತ್ತು ಎಂಜಿನಿಯರಿಂಗ್, 2026 ಬ್ಯಾಚ್: 184 ಆಫರ್‌ಗಳು. ನೇಮಕಾತಿ ಸಂಸ್ಥೆಗಳಲ್ಲಿ TCS, Cognizant, Infosys, LTIMindtree, HashedIn, IBM, Deloitte, KPMG ಮತ್ತು Mercedes-Benz ಸೇರಿವೆ.",
      "facts": [
        { "label_en": "CSE offers", "label_kn": "ಸಿಎಸ್‌ಇ ಆಫರ್‌ಗಳು", "value_en": "184", "value_kn": "184" },
        { "label_en": "Recruiters include", "label_kn": "ನೇಮಕಾತಿ ಸಂಸ್ಥೆಗಳು", "value_en": "TCS, Cognizant, Infosys, LTIMindtree, HashedIn, IBM, Deloitte, KPMG, Mercedes-Benz", "value_kn": "TCS, Cognizant, Infosys, LTIMindtree, HashedIn, IBM, Deloitte, KPMG, Mercedes-Benz" }
      ]
    },
    {
      "id": "placement.recruiters",
      "intent": "PLACEMENT_INFO",
      "facet": "RECRUITERS",
      "source": "TP2026",
      "title_en": "Recruiters — 2026 batch",
      "title_kn": "ನೇಮಕಾತಿ ಸಂಸ್ಥೆಗಳು — 2026 ಬ್ಯಾಚ್",
      "answer_en": "2026 batch: more than 180 recruiters and 54 placement drives. Companies with offers to CSE students include TCS, Cognizant, Infosys, LTIMindtree, HashedIn, IBM, Deloitte, KPMG and Mercedes-Benz.",
      "answer_kn": "2026 ಬ್ಯಾಚ್: 180 ಕ್ಕೂ ಹೆಚ್ಚು ನೇಮಕಾತಿ ಸಂಸ್ಥೆಗಳು ಮತ್ತು 54 ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಡ್ರೈವ್‌ಗಳು. ಸಿಎಸ್‌ಇ ವಿದ್ಯಾರ್ಥಿಗಳಿಗೆ ಆಫರ್ ನೀಡಿದ ಕಂಪನಿಗಳಲ್ಲಿ TCS, Cognizant, Infosys, LTIMindtree, HashedIn, IBM, Deloitte, KPMG ಮತ್ತು Mercedes-Benz ಸೇರಿವೆ.",
      "facts": [
        { "label_en": "Recruiters", "label_kn": "ನೇಮಕಾತಿ ಸಂಸ್ಥೆಗಳು", "value_en": "180+", "value_kn": "180+" },
        { "label_en": "Placement drives", "label_kn": "ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಡ್ರೈವ್‌ಗಳು", "value_en": "54", "value_kn": "54" }
      ]
    },
    {
      "id": "placement.contact",
      "intent": "PLACEMENT_INFO",
      "facet": "CONTACT",
      "source": "TP2026",
      "title_en": "Training & Placement contact",
      "title_kn": "ತರಬೇತಿ ಮತ್ತು ಉದ್ಯೋಗ ನಿಯೋಜನೆ ಸಂಪರ್ಕ",
      "answer_en": "Dean, Training & Placement: Dr. Nirmala C R. The placement office's location and phone number are not in this app yet.",
      "answer_kn": "ತರಬೇತಿ ಮತ್ತು ಉದ್ಯೋಗ ನಿಯೋಜನೆ ಡೀನ್: ಡಾ. ನಿರ್ಮಲಾ ಸಿ. ಆರ್. ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಕಚೇರಿಯ ಸ್ಥಳ ಮತ್ತು ದೂರವಾಣಿ ಸಂಖ್ಯೆ ಈ ಆ್ಯಪ್‌ನಲ್ಲಿ ಇನ್ನೂ ಇಲ್ಲ.",
      "facts": [
        { "label_en": "Dean, Training & Placement", "label_kn": "ಡೀನ್, ತರಬೇತಿ ಮತ್ತು ಉದ್ಯೋಗ ನಿಯೋಜನೆ", "value_en": "Dr. Nirmala C R", "value_kn": "ಡಾ. ನಿರ್ಮಲಾ ಸಿ. ಆರ್." }
      ]
    }
  ]
}
```

### 5.6 Answer card and speech

| Element | Content |
|---|---|
| Title | `title_*` |
| Body | `answer_*` |
| Fact table | `facts`, two columns, values in tabular numerals |
| Provenance line (`--fs-caption`, muted) | EN "Source: {label_en} ({pending_note_en})" while pending, "Source: {label_en} · verified {verified_on}" when verified. KN "ಮೂಲ: {label_kn} ({pending_note_kn})" / "ಮೂಲ: {label_kn} · ದೃಢೀಕರಿಸಿದ ದಿನಾಂಕ {verified_on}" |
| Facet chips | §5.4 (placement entries only) |
| Spoken | `speech_*` or `answer_*` (K4). For `campus.about`, the floor lists follow. The source's `pending_speech_*` is added after the first knowledge answer of the session |

### 5.7 Changing the facts

1. The fact owner (the Training & Placement cell for `TP2026`, the HoD for `PROJECT_DOCS`) confirms or corrects every value in writing.
2. A developer edits `data/knowledge-base.json`: corrects values in **both** languages, sets `status` to `VERIFIED`, fills `verified_by` and `verified_on`, removes the `pending_*` fields, and increases `version`.
3. `npm test` must pass (`tests/data.test.js`, TC-D-06), then the change is deployed (`08` §3). The gate (A2 or A3) is recorded as signed in `07` §9.

## 6. Webcam AI people counter (`public/cctv.js`)

### 6.1 Purpose and limits

The webcam counter shows how a camera can drive crowd-aware routing. It counts the people a laptop camera sees and turns the count into the crowd density ρ of one CCTV zone (`03` §5.9). Routing then reacts exactly as it does to the sliders (§7).

It is a **demonstration tool, not a certified people counter**. COCO-SSD is a general object detector: it misses people who are small, far away, partly hidden or badly lit, and the count can change from frame to frame. It must not be the only input to a real safety decision. A permanent installation would send counts from a dedicated CCTV analytics system instead (§7.6).

### 6.2 Loading the libraries

| Step | Rule |
|---|---|
| Trigger | Only a click on **Start webcam AI** loads anything (FR-C-01). Nothing is fetched at page load |
| Libraries | `common.loadScript` with the pinned URLs and SRI hashes of `02` §4.1: first TensorFlow.js 4.22.0, then COCO-SSD 2.2.3 (it needs the global `tf`). Both are loaded once per page |
| Model | `cocoSsd.load({ base: 'lite_mobilenet_v2' })`, the smallest and fastest base. It fetches its weights from `storage.googleapis.com`, which the CSP allows (`02` §10.2). The browser caches them, so later starts are quicker |
| Backend | `await tf.ready()`, then `tf.getBackend()`: `webgl` normally, `cpu` when WebGL is unavailable. The drawer shows "AI backend: WebGL" or "AI backend: CPU (slower)" |
| Status text | "Loading AI model…" while loading, then "Starting camera…" |
| Failure | Script error or integrity failure: "Could not load a required library. Check the connection and try again." Model fetch failure: "Could not load the AI model. Check the connection and try again." Both offer **Try again** |

TensorFlow.js tries to compile a small WebAssembly helper inside a `try` block. The CSP has no `wasm-unsafe-eval`, so Chrome blocks that compile and logs a CSP message in the console. The library catches the error and continues; detection is not affected. Testers should not log this message as a defect (`07`).

### 6.3 Camera access

```js
navigator.mediaDevices.getUserMedia({
  video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } },
  audio: false
})
```

| Rule | Behaviour |
|---|---|
| Camera choice | `facingMode: ideal 'environment'` picks the rear camera on phones. Laptops have only a front camera, and the `ideal` constraint falls back to it |
| Secure context | `getUserMedia` needs HTTPS or `localhost`. If `navigator.mediaDevices?.getUserMedia` is missing, the drawer shows the "secure connection" message below and no permission prompt appears |
| Preview | A muted, `playsinline` `<video>` element in the 16:9 preview box (`05` §7.3.12), with a `<canvas>` overlay of the same size for the boxes |
| Mirroring | The preview is mirrored (CSS `scaleX(-1)` on video and canvas together) when `track.getSettings().facingMode` is `'user'` or missing, so it behaves like a mirror. Detection always runs on the unmirrored frames |
| Release | **Stop** calls `track.stop()` on every track and clears `video.srcObject`. The browser's camera indicator goes off |

**Messages**

| Error (`DOMException.name`) | EN | KN (Gate A7) |
|---|---|---|
| `NotAllowedError` | Camera permission was denied. Allow the camera in your browser settings, then try again. | ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ನಲ್ಲಿ ಕ್ಯಾಮೆರಾವನ್ನು ಅನುಮತಿಸಿ, ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ. |
| `NotFoundError`, `OverconstrainedError` | No camera was found on this device. | ಈ ಸಾಧನದಲ್ಲಿ ಕ್ಯಾಮೆರಾ ಸಿಗಲಿಲ್ಲ. |
| `NotReadableError` | The camera is being used by another app. Close that app and try again. | ಕ್ಯಾಮೆರಾವನ್ನು ಇನ್ನೊಂದು ಆ್ಯಪ್ ಬಳಸುತ್ತಿದೆ. ಆ ಆ್ಯಪ್ ಮುಚ್ಚಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ. |
| No `mediaDevices` (insecure page) | The camera needs a secure (https) connection. | ಕ್ಯಾಮೆರಾಕ್ಕೆ ಸುರಕ್ಷಿತ (https) ಸಂಪರ್ಕ ಬೇಕು. |
| Track `ended` while running | The camera was disconnected. Webcam AI stopped. | ಕ್ಯಾಮೆರಾ ಸಂಪರ್ಕ ಕಡಿದುಹೋಗಿದೆ. ವೆಬ್‌ಕ್ಯಾಮ್ AI ನಿಲ್ಲಿಸಲಾಗಿದೆ. |
| Anything else | Couldn't start the camera. | ಕ್ಯಾಮೆರಾ ಪ್ರಾರಂಭಿಸಲಾಗಲಿಲ್ಲ. |

### 6.4 From detections to density

| Step | Rule |
|---|---|
| Detect | `model.detect(video, 20, 0.3)`: at most 20 boxes with score ≥ 0.3 |
| Keep | Boxes with `class === 'person'` and `score ≥ 0.55`. The count of kept boxes is `n` |
| Smooth | Exponential moving average `s ← 0.3·n + 0.7·s`. The first frame sets `s = n` |
| Density | `ρ = min(1, s / saturation)`, rounded to 2 decimals. `saturation` is the drawer's "Count that means 100% crowded" slider: 2–20, default 5. It is stored per feed in `localStorage['bw.camSat.{feed}']` |
| Level | `crowdLevel(ρ)` (`04` §9): CLEAR, MODERATE or HEAVY |
| Readout | "People in view: {n} · smoothed {s, 1 decimal} · {ρ as %} ({level})". The visible readout updates every frame. Its `aria-live="polite"` copy updates at most every 5 s |

The saturation count replaces `capacity_persons` for the webcam, because a laptop camera sees only a small part of a zone (`03` §5.9). With the default of 5, four people in view give ρ = 0.80, which is enough to trigger the crowd reroute of `04` §6.9.

### 6.5 Frame loop and performance

- Inference is chained, never overlapped: the next `detect()` is scheduled with `setTimeout` after the previous one resolves. The delay is 200 ms (about 5 checks per second).
- After every 10 inferences, the average inference time is checked. If it is above 400 ms, the delay becomes 500 ms (about 2 per second). On the `cpu` backend the delay is always 1000 ms.
- While `document.hidden` is true, the loop pauses and the video is paused. After 30 s hidden, the counter stops (§6.7).
- Boxes are drawn after each inference: a 2 px `--c-route` rectangle with a chip "person 87%" (white text on `--c-route`, `--fs-caption`).
- The model stays in memory after the first start, so a restart in the same session is immediate. It is disposed of on `pagehide`.

### 6.6 Publishing the density (what leaves the device)

The zone `<select>` chooses the feed (default `CAM-01`). While the counter runs, that feed's slider is disabled and its source chip reads "Webcam AI".

| Scope | Where ρ goes | Rule |
|---|---|---|
| Simulation (default) | `sim.densities[feed] = ρ` in this browser | Active routes are recomputed as for a slider move (§7.1), with hysteresis (§7.3). ρ can leave the device only as a number inside the `simulation` object of this browser's own route requests (`04` §4.7) |
| Live (verified admin key) | `PUT /api/cctv/{feed}` with `{ "crowd_density": ρ, "source": "WEBCAM_AI" }` and `X-Admin-Key` (`04` §5.4) | Every client sees the change at its next poll (`04` §10) |

A value is published only when `|ρ − ρ_last| ≥ 0.05` **and** at least 2 s have passed since the last publish for that feed (`04` §5.4 throttle). In live scope, `401` or `503` stops publishing and shows "Live update rejected ({code}). Counting continues on this device only." (KN: "ಲೈವ್ ಅಪ್‌ಡೇಟ್ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ ({code}). ಎಣಿಕೆ ಈ ಸಾಧನದಲ್ಲಿ ಮಾತ್ರ ಮುಂದುವರಿಯುತ್ತದೆ."). A network error is retried with the next value.

Frames, images, boxes and counts per frame never leave the browser (V6, FR-C-06). The drawer always shows: "Video is analysed on this device only. Nothing is uploaded." (KN: "ವೀಡಿಯೊವನ್ನು ಈ ಸಾಧನದಲ್ಲೇ ವಿಶ್ಲೇಷಿಸಲಾಗುತ್ತದೆ. ಏನನ್ನೂ ಅಪ್‌ಲೋಡ್ ಮಾಡುವುದಿಲ್ಲ.")

### 6.7 Lifecycle

| Event | Behaviour |
|---|---|
| Start | Snapshot the feed's value before the webcam: the `sim` value (or "none") in simulation scope, or `{ crowd_density, source }` from the last status in live scope |
| Drawer closed | The counter keeps running. A chip stays on the map, "Webcam AI on · CAM-01 · 60%" (KN: "ವೆಬ್‌ಕ್ಯಾಮ್ AI ಚಾಲನೆಯಲ್ಲಿದೆ · CAM-01 · 60%"), with a **Stop** button (`05` §7.3.12) |
| Zone changed while running | Restore the old feed, then snapshot the new one |
| Scope changed while running | Stop, then the user starts again in the new scope |
| Stop (button, chip, 30 s hidden, track ended) | Release the camera and restore the snapshot. Simulation: put back the old `sim` value, or delete it. Live: `PUT` the old `crowd_density` with its old `source`, but only if the feed's latest source is still `WEBCAM_AI`, so a change made meanwhile by someone else is not overwritten |
| `pagehide` | As Stop. In live scope the restore is sent with `fetch(…, { keepalive: true })`, best effort |

### 6.8 Pure helpers (`CctvLogic`)

`cctv.js` has a browser part, `CctvDrawer` (`attach(host)`, `open()`, `close()`, `toggle()`, `toggleTarget(codes, name)` for map taps in hazard edit mode, `stopWebcam()` for the map chip), and a UMD part with pure functions, so the rules above are unit-tested in Node (`tests/client-logic.test.js`):

| Function | Contract |
|---|---|
| `ema(prev, n, alpha = 0.3)` | `prev === null ? n : alpha·n + (1 − alpha)·prev` |
| `densityFromCount(s, saturation)` | `round2(min(1, max(0, s) / saturation))`; `saturation` clamped to 2–20 |
| `shouldPublish(lastRho, rho, lastAt, now)` | `lastAt === null`, or `|rho − lastRho| ≥ 0.05` and `now − lastAt ≥ 2000` |
| `nextDelay(avgMs, backend)` | `backend === 'cpu' ? 1000 : avgMs > 400 ? 500 : 200` |
| `keepPerson(det)` | `det.class === 'person' && det.score >= 0.55` |
| `smokeWaves(payload, seedEdge, waves = 4)` | v3: the smoke-spread rings of §9.3 |

## 7. Simulated CCTV, hazards and rerouting

### 7.1 Camera zone sliders

| Rule | Behaviour |
|---|---|
| Control | One `<input type="range" min="0" max="100" step="5">` per feed `CAM-01…CAM-04` (`05` §7.3.12) |
| Simulation scope | On `input`, debounced 150 ms: `sim.densities[feed] = value / 100`, then the active route or evacuation is recomputed with hysteresis (§7.3). Source chip "Simulated" |
| Live scope | On `change` (when the thumb is released): `PUT /api/cctv/{feed}` with `{ "crowd_density": value / 100, "source": "MANUAL" }`, at most one request per 2 s per feed (the latest value wins). A toast confirms "CAM-02 set to 80% for everyone · Undo"; Undo within 5 s puts the old value back |
| Effective value | Routing uses `max(live, sim)` (`04` §6.2). When the live value is higher than the slider, the row adds the muted note "Live value {x}% applies" |
| People count | Shown for information: `round(ρ × capacity_persons)` people (`03` §5.9) |
| Reset | **Reset simulation** clears every `sim` density and blocked element |

### 7.2 How crowd changes routes

Each feed covers fixed edges (`03` §5.9). An edge covered by a feed with density ρ costs `d × (1 + 1.5ρ)` (`04` §6.3). The verified examples in `04` §6.9 are the reference:

| Situation (`G_ENTRANCE → 2F_CLASSROOM_A245`, standard) | Chosen path | distance_m | cost |
|---|---|---|---|
| All feeds 0 | Central Staircase | 91 | 91 |
| CAM-01 = 0.8 | Staircase A2d (outdoor link) | 106.3 | 106.3 |
| CAM-01 = 0.8, CAM-04 = 0.8 | Staircase A2d (outdoor link) | 106.3 | 128.38 |

When no alternative is cheaper, the route stays and warns. `2F_DRAWING_HALL → 2F_CLASSROOM_A244` crosses Corr-Ad2 (CAM-01) whatever the density: 108.2 m, cost 108.2 at ρ = 0, 131.72 at ρ = 0.8 and 137.6 at ρ = 1.0. The response carries `CROWD_HEAVY_ON_ROUTE`, and the summary card shows the chip "Crowded on route" (`05` §7.3.3).

### 7.3 Reroute hysteresis

Without hysteresis, a density near a crossover (ρ ≈ 0.520 for CAM-01, `04` §6.9) would flip the route back and forth with every small change from the webcam or a slider. So an active route changes only when the change is clearly worth it.

**When the rule applies.** Recomputations caused by a state change: a poll with a new `state_version`, a slider, the webcam, a hazard toggle. A new destination, a new start (QR scan), a profile change, or entering emergency mode always takes the new optimal path.

**Origin.** The active route's start or, in step mode, the node of the current step. The current path `P_cur` is the remaining part of the active route from that node.

**Rule** (`WayfindingRouter.shouldReroute`, `04` §9):

```text
cur  = pathCost(graph, P_cur, request, state)          // same mode, profile and avoid_crowds as the active route
new  = route(graph, request, state)                    // or evacuate(); the new optimal path P_new
if new.status differs from the active status            → adopt P_new       (status change, e.g. SAFE_ROUTE → NO_SAFE_ROUTE)
else if not cur.valid                                   → adopt P_new       reason BLOCKED (first blocked or infeasible element of P_cur)
else if new.cost ≤ cur.cost − max(2.0, 0.03 × cur.cost) → adopt P_new       reason CROWD or FASTER
else                                                    → keep P_cur        update its cost, crowd summary and warnings from cur
```

Reason CROWD applies when any feed on `P_cur` has ρ > 0, and names the feed with the highest ρ; otherwise the reason is FASTER. The toast is the one in `05` §7.3.3, "Rerouted: {reason}. Via {via}, {±Δd} m", where `Δd` is the new distance minus the remaining old distance:

| Reason | EN | KN (Gate A7) |
|---|---|---|
| BLOCKED | {element} is blocked | {element} ಮುಚ್ಚಲಾಗಿದೆ |
| CROWD | crowd at {zone} | {zone} ನಲ್ಲಿ ಜನದಟ್ಟಣೆ |
| FASTER | a faster route is clear | ವೇಗದ ಮಾರ್ಗ ಲಭ್ಯವಿದೆ |

A status change shows no reroute toast: the shelter card and the route card simply replace each other (`05` §7.3.9).

`{element}` is the short name of the blocked node, or of the blocked edge's nearer endpoint. `{zone}` is the feed's `name` (`name_kn` in Kannada when present) without a trailing parenthetical, e.g. "2F — 10'0" Wide Corridor Corr-Ad2".

**Effect on the reference case** (`G_ENTRANCE → 2F_CLASSROOM_A245`; Central Staircase path cost `91 + 29.4ρ`, Staircase A2d path cost 106.3):

| CAM-01 slider | Central cost | On Central Staircase | On Staircase A2d |
|---|---|---|---|
| 0 % | 91 | stay | switch to Central (FASTER, −15 m) |
| 40 % | 102.76 | stay | switch to Central |
| 45 % | 104.23 | stay | stay |
| 60 % | 108.64 | stay | stay |
| 65 % | 110.11 | switch to A2d (CROWD, +15 m) | stay |
| 80 % | 114.52 | switch to A2d | stay |

The exact band is 0.412 < ρ < 0.632: inside it, the route that is already shown stays. TC-C-02 (CAM-01 = 0.8) is unaffected: 106.3 ≤ 114.52 − 3.44.

### 7.4 Hazards

| Rule | Behaviour |
|---|---|
| Presets | The 11 presets of `03` §9 as toggle chips. A preset sets or clears all of its edges and nodes |
| Map editing | `05` §7.3.4 |
| Simulation scope | Changes go to `sim.blocked_edges` / `sim.blocked_nodes` at once and affect only this browser. The live incident banner does not appear for simulated hazards; a presenter starts the evacuation with **EMERGENCY EXIT** |
| Live scope | Staged, then published with `PUT /api/hazards` after confirmation (`05` §7.3.4). A `FIRE` or `SMOKE` hazard sets `incident.active`, and every client shows the incident banner with **Evacuate now** (`04` §4.9) |
| Effect | A blocked element on the active path makes `P_cur` invalid, so the route changes at once (§7.3). In emergency mode the evacuation is recomputed and may become `NO_SAFE_ROUTE` (`04` §7) |

### 7.5 Live scope safeguards

- Live scope is available only after **Verify** succeeds with the admin key (`04` §5.1). The key is kept in `sessionStorage` only and is cleared when the tab closes.
- The crimson "LIVE CONTROL — changes affect everyone" ribbon is always visible while live scope is on (`05` §7.3.11).
- Hazards are staged and need confirmation. Sliders apply on release with a 5 s Undo. The webcam publishes only while running and restores the old value when stopped (§6.7).
- Every feed shows its `source` and `updated_at` age, so a value written by the webcam or by hand is never mistaken for a camera system's count.

### 7.6 Phase 2: real CCTV analytics

A CCTV analytics system (for example an NVR people-counting module) can drive the same zones without code changes. It sends `PUT /api/cctv/{feed}` with `{ "people_count": n, "source": "CCTV_ANALYTICS" }` and the admin key, at most once per 2 s per feed. The server converts the count with the feed's `capacity_persons` (`04` §5.4). The integrator measures `capacity_persons` for each zone during the site survey (`08` §7). New zones are new rows in `cctv_feeds` with their covered edges (`03` §5.9). Validation of a vendor system against real counts is part of that project, not of Phase 1.

### 7.7 Demo scripts

These scripts use only verified numbers (`04` §6.9, §7.7). Each one is a scripted acceptance check in `07`: D1 → TC-C-02, D2 → TC-C-03, D3 → TC-C-04, D4 → TC-E-03, D5 → TC-E-05, D6 → TC-E-06, D7 → TC-V-03.

**D1 — Crowd reroute (J4).** Open `navigator.html?qr=G_ENTRANCE`. Choose "Class Room A245": the route goes up the Central Staircase, 91 m. Open **CCTV & Hazards** and set CAM-01 to 80 %: the toast reads "Rerouted: crowd at 2F — 10'0" Wide Corridor Corr-Ad2", +15 m, and the route now walks outside to Staircase A2d and up it, 106 m. **Reset simulation** restores the Central Staircase route.

**D2 — No flip-flop.** From D1's start, move CAM-01 to 60 %: the route stays on the Central Staircase. At 65 % it switches to Staircase A2d. Back at 45 % it stays on Staircase A2d. At 40 % it returns to the Central Staircase ("a faster route is clear", −15 m).

**D3 — Webcam.** Start webcam AI with zone CAM-01 and saturation 5. With four people in view, the smoothed count settles near 4, ρ near 80 %, and the route of D1 changes as with the slider. **Stop** restores CAM-01 to its earlier value, and the route returns.

**D4 — Fire drill.** Open `navigator.html?from=2F_CLASSROOM_A247_A248` (a room, not a QR anchor, so the start is set with `from`) and press **EMERGENCY EXIT**: Central Staircase (ground exit), 55 m. Toggle **Smoke — Central Staircase (by the Lift)**: the evacuation changes at once to Staircase A2d (ground exit), 82 m. Also toggle **Smoke — Staircase A2d (south-west)**: it changes to the East Staircase (ground exit), 92 m, crossing the four steps east of the H.O.D suite.

**D5 — No safe route.** From `2F_CLASSROOM_A247_A248`, toggle **Drill — All 2F Stairs Blocked** and press **EMERGENCY EXIT**: the shelter card shows "Go to Designated Wait Point – Corr-Ad1 (pending Gate A4 sign-off)", 19 m. Press **Send SOS**: the result shows a reference `SOS-YYMMDD-XXXX`. In live scope the alert appears in the rescue queue.

**D6 — Step-free evacuation.** Open `navigator.html?from=2F_CLASSROOM_A245&profile=accessible` and press **EMERGENCY EXIT**: `NO_SAFE_ROUTE` with reason "No step-free exit is reachable from here", and the route to the Designated Wait Point, 50 m.

**D7 — Voice in two languages.** With the start at `G_ENTRANCE`, ask "HoD room ge route torsi": the route to H.O.D A239, 64 m. Switch the UI to Kannada and ask "ಲೈಬ್ರರಿ ಎಲ್ಲಿದೆ?": the card reads "ಕೇಂದ್ರ ಗ್ರಂಥಾಲಯ – ಪುಸ್ತಕ ವಿಭಾಗ — ಎರಡನೇ ಮಹಡಿ, ಗ್ರಂಥಾಲಯ ಮೆಟ್ಟಿಲು ಹತ್ತಿರ, ನಿಮ್ಮಿಂದ 103 ಮೀಟರ್.".

## 8. Test hooks and diagnostics

| Hook | Purpose |
|---|---|
| `ParseResult.matched` | Lexicon phrases that fired, per intent (§2). Tests assert on it to explain failures |
| `ctx.now` | Injected clock for context tests (§4.7, S28–S29) |
| `VoiceIntent.parse` with an array | Runs rule R8 on recogniser alternatives (S30–S31) |
| `WayfindingRouter.pathCost`, `shouldReroute` | Pure; the hysteresis table of §7.3 is a unit test (TC-C-03) |
| `CctvLogic.*` | Pure webcam rules (§6.8) |
| `localStorage['bw.debug'] = '1'` | `console.debug` of every `ParseResult`, the place candidates with their scores, each hysteresis decision (`cur.cost`, `new.cost`, margin, outcome) and webcam timing (backend, average inference ms, delay). Nothing extra is sent to the server. There is no URL parameter for this (`04` §8.1) |

## 9. v3.0.0 additions

The 40-utterance corpus (§4.9.1, TC-V-01, 40/40) and set S (§4.9.2, 34/34) are unchanged and must still pass with the v3 lexicon. The additions below are tested by set P (§9.4).

### 9.1 Staff in the place index

`VoiceIntent.buildIndex(graph, kb, extras)` takes an optional third argument `{ staff: [...], overrides: [...] }` (`04` §11.2, §11.5):

- **Staff.** For each staff row the index adds entries pointing at the staff member's room (`node_code`) and carrying the staff row: the full name, the full name without a leading title (`dr`, `prof`, `mr`, `mrs`, `ms`, `smt`, `sri`, `shri`), each name word of ≥ 4 letters, the Kannada name, and each alias. A name therefore matches at level `exact`, like a room name, and `rankPlaces` keeps the staff row of the best entry. `findMention` passes it on as `target.staff` (one or more rows).
- **Room overrides.** The override's `display_name`, `display_name_kn` and `aliases` are added as extra forms of the node, exactly like dataset aliases. The node's dataset names stay in the index, so both the old and the new name work.

The navigator's search box uses the same index (`searchPlaces`), so staff names and override names appear in search results.

`WHERE_IS` with `target.staff` answers `voice.staff.where` — EN "{name} sits in {place}, on the {floor_lc}." / KN "{name} ಅವರು {floor_lc}ಯ {place} ನಲ್ಲಿ ಕುಳಿತುಕೊಳ್ಳುತ್ತಾರೆ." — with the usual **Take me there** action; several staff rows with the same matched name list up to three as "{name} ({place})". `NAVIGATE` to a staff name routes to the room.

### 9.2 Room availability intents

| Intent | Meaning | Lexicon (weight) | Action |
|---|---|---|---|
| `ROOM_FREE` | Is this room free now? | "is it free" 0.9, "free now" 0.9, "available now" 0.9, "in session" 0.8, "occupied" 0.8, "free" 0.7, "available" 0.7, "vacant" 0.7, "khali ideya" 0.9, "ಖಾಲಿ ಇದೆಯಾ" 0.9, "khali" 0.7, "ಖಾಲಿ" 0.7 | With a room mention: read that room's state from `GET /api/timetable` (`04` §11.6) and answer `voice.free.busy` ("{place} is in session until {end}: {title}.") or `voice.free.yes` ("{place} is free now. The next session starts at {next}." / "{place} is free for the rest of the day."). No timetable for the building → `voice.free.none`; the place is not a classroom, lab or hall → `voice.free.not_room`; no mention → `voice.free.which` |
| `FIND_FREE_ROOM` | Find an empty classroom | "empty classroom" 1.0, "free classroom" 1.0, "vacant classroom" 1.0, "available classroom" 1.0, "empty class" 0.9, "empty room" 0.9, "free room" 0.9, "khali taragati" 1.0, "ಖಾಲಿ ತರಗತಿ" 1.0, "khali classroom" 1.0 | Candidates: CLASSROOM nodes whose state is AVAILABLE (with "lab", the LAB nodes). With a start: the nearest reachable one (`nearest`, current profile) is shown and routed, answer `voice.free.found` ("{place} is free now, {d} m from you."). Without a start: `voice.free.found_list` with up to three names. None free → `voice.free.none_free` |

Both intents are placed after `WHERE_IS` in `PRIORITY`. Longer phrases are matched first (§4.4.3), so "step free" still fires `ACCESSIBLE_ON` and leaves no "free" token for `ROOM_FREE`; "empty classroom" consumes "classroom", so the category word does not turn the request into a `WHERE_IS`. In emergency mode both answer `voice.emergency.locked`. Sample timetable rows (`is_sample`) add "(sample timetable)" to the answer.

### 9.3 Smoke-spread simulation (`public/cctv.js`)

`CctvLogic.smokeWaves(payload, seedEdge, waves)` (pure, tested in Node) returns `waves` arrays of edge codes: wave 1 is `[seedEdge]`; wave *k* holds every not-yet-listed segment that shares an end node with a segment of wave *k − 1*, sorted by code. Vertical STAIRS segments are included (smoke rises through stair cores); LIFT segments too. Default 4 waves.

The drawer's controller (`05` §14.10), simulation scope only: Start → wave 1 at once, then one wave every 5000 ms; each wave merges its segments into the simulated blocked set with type `SMOKE` (`host.setSim`), which triggers the normal reroute path (§7.3) and its toast; the status line reads "Wave k of 4", a warning toast "Smoke spreading: wave k of n." replaces the previous wave's toast, and the alert `sim.smoke.wave` is spoken (EN "Smoke is spreading. Wave {k} of {n}." / KN equivalent) when audio is on. Neither names a new route, because a wave can leave no route at all; the route panel and its own announcement say what follows. Pause/Resume stops and restarts the timer; Stop ends the run and keeps the set; Reset clears the segments the run added. Switching to live scope, closing the drawer, switching building or leaving the page clears the timer. Nothing is sent to the server.

### 9.4 Set P — platform acceptance (TC-V-07)

Run with `ctx.start = G_ENTRANCE`, the canonical dataset, one staff row (`full_name` "Dr. Kavya Rao" in `2F_STAFF_A238`) and the sample timetable at Wednesday 10:15 (a session in `2F_CLASSROOM_A245` 10:00–11:00).

| # | Utterance | Intent | Target / result |
|---|---|---|---|
| P1 | Where is Kavya Rao? | `WHERE_IS` | 2F_STAFF_A238, `target.staff[0].full_name` "Dr. Kavya Rao" |
| P2 | Where is Dr. Kavya | `WHERE_IS` | 2F_STAFF_A238 (staff) |
| P3 | Take me to Kavya | `NAVIGATE` | 2F_STAFF_A238 |
| P4 | Is A245 free? | `ROOM_FREE` | 2F_CLASSROOM_A245 → state IN_SESSION |
| P5 | Is room 241 free now | `ROOM_FREE` | 2F_CLASSROOM_A241 → AVAILABLE |
| P6 | Find an empty classroom | `FIND_FREE_ROOM` | — |
| P7 | ಖಾಲಿ ತರಗತಿ ಎಲ್ಲಿದೆ | `FIND_FREE_ROOM` | — |
| P8 | Take me to A245 step free | `NAVIGATE` | 2F_CLASSROOM_A245, profile accessible (unchanged behaviour) |
