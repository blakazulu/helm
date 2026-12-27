//! The word lists Nova AI listens by (stop, goodbye, request, "can't") and the pure rules over them, `MissGuard` included.

/// Words that only tell Nova AI to stop talking (`stop_only`), English and Hebrew.
const STOP_WORDS: &[&str] = &[
    "stop", "enough", "quiet", "wait", "hush", "shush", "shh", "silence", "shut", "עצור", "עצרי", "עצרו", "די", "מספיק",
    "שקט", "רגע", "חכה", "חכי", "תפסיק", "תפסיקי", "הפסק", "הפסיקי", "שתקי", "תשתקי",
];
/// Words that may come with them: Nova AI's name, please, "be quiet", "stop talking", "shut up",
/// "די כבר". Never "is", "that", "it": "is that enough", "wait, is that it" are questions.
const STOP_FILL: &[&str] = &[
    "nova", "ai", "please", "ok", "okay", "hey", "now", "just", "be", "talking", "up", "נובה", "בבקשה", "היי", "אוקיי",
    "כבר", "לדבר", "עכשיו",
];

/// The user's words say only "stop" (or "enough", "quiet", "wait", "עצור", "די", "שקט", ...), maybe
/// with Nova AI's name or "please": Nova AI stays quiet. Case and punctuation do not count, but a
/// question ("enough?") is never only a stop word.
pub fn stop_only(text: &str) -> bool {
    if text.contains('?') {
        return false;
    }
    let lower = text.to_lowercase();
    let words: Vec<&str> = lower
        .split(|c: char| !(c.is_alphanumeric() || c == '\''))
        .map(|w| w.trim_matches('\''))
        .filter(|w| !w.is_empty())
        .collect();
    !words.is_empty()
        && words.iter().any(|w| STOP_WORDS.contains(w))
        && words.iter().all(|w| STOP_WORDS.contains(w) || STOP_FILL.contains(w))
}

/// Nova AI's name as the transcriber writes it (`bye_said`).
const BYE_NAME: &[&str] = &["nova", "novah", "nowa", "נובה", "נובא"];
/// The goodbyes before her name (`bye_said`): "bye", "bye bye", "goodbye", "good bye", the
/// transcriber's "by" and "buy", "ביי", "להתראות"; "שלום" only after an exchange (at a talk's
/// start it greets).
const BYE_WORDS: &[&[&str]] = &[
    &["bye", "bye"],
    &["good", "bye"],
    &["bye"],
    &["goodbye"],
    &["byebye"],
    &["by"],
    &["buy"],
    &["ביי", "ביי"],
    &["ביי"],
    &["וביי"],
    &["להתראות"],
    &["ולהתראות"],
];
/// Words that may come before the goodbye in its clause ("ok, thanks, bye Nova AI", "טוב תודה ביי
/// נובה"); anything else there ("made by Nova AI", "say bye Nova AI to ...") is not a goodbye.
const BYE_LEAD: &[&str] = &[
    "ok", "okay", "thanks", "thank", "you", "alright", "all", "right", "great", "cool", "so", "well", "then", "and", "now",
    "good", "night", "for", "today", "that's", "thats", "it", "oh", "yeah", "yes", "אוקיי", "אוקי", "טוב", "תודה", "רבה",
    "יאללה", "סבבה", "אז", "בסדר", "זהו", "לילה", "כן", "אחלה", "מעולה",
];

/// Words of a transcript: lower case, Hebrew points dropped, split on anything but letters,
/// digits and an apostrophe. Her whole name counts as one word ("Nova AI" as "Nova").
fn bye_words(s: &str) -> Vec<String> {
    let mut ws: Vec<String> = s
        .to_lowercase()
        .chars()
        .filter(|c| !('\u{0591}'..='\u{05C7}').contains(c))
        .collect::<String>()
        .split(|c: char| !(c.is_alphanumeric() || c == '\''))
        .map(|w| w.trim_matches('\'').to_string())
        .filter(|w| !w.is_empty())
        .collect();
    let mut named = false;
    ws.retain(|w| {
        let keep = !(named && w == "ai");
        named = BYE_NAME.contains(&w.as_str());
        keep
    });
    ws
}

/// The goodbye's words that end at `end` (exclusive) of `ws`: how many.
fn bye_before(ws: &[String], end: usize) -> Option<usize> {
    BYE_WORDS.iter().find_map(|f| (f.len() <= end && ws[end - f.len()..end].iter().zip(f.iter()).all(|(a, b)| a == b)).then_some(f.len()))
}

/// Closing words, a goodbye and her name, and nothing else ("ok thanks, bye Nova AI").
fn bye_clause(ws: &[String]) -> bool {
    let n = ws.len();
    n >= 2 && BYE_NAME.contains(&ws[n - 1].as_str()) && bye_before(ws, n - 1).is_some_and(|k| ws[..n - 1 - k].iter().all(|w| BYE_LEAD.contains(&w.as_str())))
}

/// "Nova AI, bye" / "נובה ביי": her name, then only the goodbye.
fn bye_named_first(ws: &[String]) -> bool {
    ws.len() >= 2 && BYE_NAME.contains(&ws[0].as_str()) && bye_before(ws, ws.len()) == Some(ws.len() - 1)
}

/// The user's words end the talk: "bye Nova AI", "goodbye Nova AI", "bye bye Nova AI", "ביי נובה" or
/// "להתראות נובה", as the whole utterance or its last clause after closing words ("ok thanks, bye
/// Nova AI"); also "Nova AI, bye". Never in the middle of a sentence ("say bye Nova AI to them", "made by
/// Nova AI") or as a question (a "?" ending the goodbye's own sentence; one earlier in the utterance
/// does not count). "שלום נובה" is never one: it also greets, and `end_conversation` covers a real
/// goodbye by context. Case, punctuation and Hebrew points do not count.
pub fn bye_said(text: &str) -> bool {
    let all = bye_words(text);
    if bye_named_first(&all) && !text.contains('?') {
        return true;
    }
    // the last sentence (with what ends it), or its end after a comma ("tell them later, bye
    // Nova AI"): closing words, the goodbye, her name
    let Some(sentence) = text.split_inclusive(['.', '!', ';', ':', '?', '\n', '\u{2026}']).rfind(|s| !bye_words(s).is_empty()) else {
        return false;
    };
    if sentence.trim_end().ends_with('?') {
        return false;
    }
    let parts: Vec<&str> = sentence.split(',').collect();
    (0..parts.len()).any(|i| bye_clause(&bye_words(&parts[i..].join(" "))))
}

/// The goodbye is the whole utterance (closing words, the goodbye and her name only): the talk
/// ends quickly. Otherwise a request came before it, and the turn is done first (`BYE_LONG`).
pub fn bye_alone(text: &str) -> bool {
    let all = bye_words(text);
    bye_clause(&all) || bye_named_first(&all)
}

/* The missed-action guard (2026-12-08, docs/ROADMAP.md "Now" 1): a user turn that ends
   (`turnComplete`) with no tool call, whose words sound like a request to act in Nova or whose
   reply says Nova cannot, gets ONE quiet text turn (`NUDGE_TEXT`) telling the model to call the
   tool now, or to say nothing when no action was asked for. Judged in memory only: the words are
   never logged, only that a nudge went (`nova nudge`, its fixed reason word) and the counts
   (`Diag::nudged`, `Diag::rescued`). `MissGuard` is pure so the live eval (`nova_eval`) runs the
   very same rule. */

/// English words that start a request to act (`sounds_like_command`): the first word of a clause
/// after the fillers (`ACT_FILL`).
const ACT_EN: &[&str] = &[
    "open", "reopen", "close", "tell", "write", "send", "type", "ask", "arrange", "move", "copy", "rename", "delete",
    "remove", "show", "hide", "switch", "start", "stop", "run", "find", "search", "put", "make", "minimize",
    "minimise", "maximize", "maximise", "fold", "unfold", "resume", "change", "turn", "set", "bring", "create", "save",
    "paste", "scroll", "get", "go", "launch", "kill", "restart", "check", "list", "focus", "jump", "pin", "zoom",
    "play", "pause", "mute", "unmute", "enable", "disable", "display", "give", "have", "let", "use", "fix", "split",
    "stack", "cascade", "tile", "fill", "restore", "end", "quit", "exit", "lay", "sort",
];
/// Words before the verb that keep it a request ("Nova AI, could you please open ...", "I want you to
/// open ...", "now go ahead and open ...").
const ACT_FILL: &[&str] = &[
    "nova", "ai", "hey", "hi", "ok", "okay", "please", "pls", "now", "then", "and", "so", "just", "also", "quickly", "can",
    "could", "would", "will", "you", "u", "i", "i'd", "want", "need", "like", "to", "ahead", "alright", "right", "yes",
    "yeah", "lets", "let's", "maybe", "kindly",
];
/// Hebrew words of a request to act (`sounds_like_command`), with or without a leading ו or ש: the
/// second person future and the imperative, feminine and masculine. Never a word that also means
/// something else ("שני" second, "הבא" next, "עבור" for).
const ACT_HE: &[&str] = &[
    "תפתח", "תפתחי", "פתח", "פתחי", "תסגור", "תסגר", "תסגרי", "סגור", "סגרי", "תכתוב", "תכתבי", "כתוב", "כתבי", "תגיד",
    "תגידי", "תשלח", "תשלחי", "שלח", "שלחי", "תקליד", "תקלידי", "הקלד", "הקלידי", "תבקש", "תבקשי", "בקש", "בקשי", "תסדר",
    "תסדרי", "סדר", "סדרי", "תעביר", "תעבירי", "העבר", "העבירי", "תעתיק", "תעתיקי", "העתק", "העתיקי", "תמחק", "תמחקי",
    "מחק", "מחקי", "תראה", "תראי", "הראה", "הראי", "תציג", "תציגי", "הצג", "הציגי", "תחליף", "תחליפי", "החלף", "החליפי",
    "תסתיר", "תסתירי", "הסתר", "הסתירי", "תסתתר", "תסתתרי", "תמצא", "תמצאי", "מצא", "מצאי", "תחפש", "תחפשי", "חפש",
    "חפשי", "תשנה", "תשני", "תמזער", "תמזערי", "מזער", "תגדיל", "תגדילי", "הגדל", "תקטין", "תקטיני", "הקטן", "תקפל",
    "תקפלי", "קפל", "תריץ", "תריצי", "הרץ", "תעצור", "תעצרי", "תתחיל", "תתחילי", "התחל", "תכבה", "תכבי", "כבה", "תדליק",
    "תדליקי", "הדלק", "תיצור", "תיצרי", "צור", "תשמור", "תשמרי", "שמור", "תמשיך", "תמשיכי", "המשך", "תעבור", "תעברי",
    "תביא", "תביאי", "תגלול", "תגללי", "תעשה", "תעשי", "תפעיל", "תפעילי", "הפעל", "תחזיר", "תחזירי", "תתקן", "תתקני",
    "תסיים", "תסיימי", "תנקה", "תנקי", "תוסיף", "תוסיפי",
];
/// Hebrew openings of a request ("I want", "I need", "can you", "is it possible").
const ACT_HE_LEAD: &[&[&str]] = &[
    &["אני", "רוצה"], &["אני", "צריך"], &["אני", "צריכה"], &["תוכלי"], &["תוכל"], &["את", "יכולה"], &["אתה", "יכול"], &["אפשר"],
];
/// A verb whose "me" makes it a question to Nova AI, not an act ("tell me a joke", "תגידי לי מה זה").
const ASK_ME: &[&str] = &["tell", "תגיד", "תגידי", "תספר", "תספרי", "תסביר", "תסבירי"];

/// The user's words sound like a request to act in Nova: a clause that starts (after fillers such
/// as "Nova AI", "please", "can you", "I want you to") with an action verb, or opens with "I need" /
/// "I want"; in Hebrew a second person future or imperative action verb anywhere in a clause, or
/// "אני רוצה", "אני צריך", "תוכלי", "אפשר" at its start. "tell me" / "תגידי לי" ask Nova AI something.
/// Questions without such a verb ("how do I open a terminal", "what can you do") are not
/// requests. Case, punctuation and Hebrew points do not count. In memory only, never logged.
pub fn sounds_like_command(text: &str) -> bool {
    let lower: String = text.to_lowercase().chars().filter(|c| !('\u{0591}'..='\u{05C7}').contains(c)).map(|c| if c == '\u{2019}' { '\'' } else { c }).collect();
    for clause in lower.split(['.', ',', '!', '?', ';', ':', '\n', '\u{2026}']) {
        let ws: Vec<&str> =
            clause.split(|c: char| !(c.is_alphanumeric() || c == '\'')).map(|w| w.trim_matches('\'')).filter(|w| !w.is_empty()).collect();
        if ws.is_empty() {
            continue;
        }
        // Hebrew: an action verb anywhere (a leading ו "and" or ש "that" taken off), or a request's opening
        for (i, w) in ws.iter().enumerate() {
            let bare = w.strip_prefix('ו').or_else(|| w.strip_prefix('ש')).filter(|b| b.chars().count() >= 2);
            let hit = |x: &str| ACT_HE.contains(&x);
            if hit(w) || bare.is_some_and(hit) {
                let verb = if hit(w) { *w } else { bare.unwrap_or(w) };
                if ASK_ME.contains(&verb) && ws.get(i + 1) == Some(&"לי") {
                    continue;
                }
                return true;
            }
        }
        if ACT_HE_LEAD.iter().any(|l| ws.len() > l.len() && ws[..l.len()] == **l) {
            return true;
        }
        // English: the first word after the fillers is an action verb
        if (ws[0] == "i" || ws[0] == "i'd") && ws.get(1).is_some_and(|w| ["need", "want", "like"].contains(w)) && ws.len() > 2 && ws[2] != "to" {
            return true;
        }
        let mut k = 0;
        while k < ws.len() && (ACT_FILL.contains(&ws[k]) || (ws[k] == "go" && ws.get(k + 1) == Some(&"ahead"))) {
            k += 1;
        }
        // "I have a question", "I run tests here": a statement, not a request
        if let Some(v) = ws.get(k)
            && ACT_EN.contains(v)
            && !(k > 0 && ws[k - 1] == "i")
            && !(ASK_ME.contains(v) && ws.get(k + 1) == Some(&"me"))
        {
            return true;
        }
    }
    false
}

/// Nova AI's reply says she cannot do it ("I can't", "I'm unable to", "לא יכולה", "אין לי אפשרות").
/// In memory only, never logged.
pub fn says_cant(said: &str) -> bool {
    const CANT: &[&str] = &[
        "can't", "cannot", "can not", "unable to", "not able to", "no way to", "don't have a way", "not possible",
        "isn't possible", "don't have the ability", "don't have access", "not something i can", "לא יכולה", "לא יכול",
        "איני יכולה", "אינני יכולה", "איני יכול", "אינני יכול", "אין לי אפשרות", "אין לי יכולת", "אין באפשרותי",
        "לא מסוגלת", "לא מסוגל", "לא אפשרי", "אי אפשר",
    ];
    let s: String = said.to_lowercase().chars().filter(|c| !('\u{0591}'..='\u{05C7}').contains(c)).map(|c| if c == '\u{2019}' { '\'' } else { c }).collect();
    // a figure of speech is no refusal: "I can't say the same", "can't wait", "לא יכול להגיד"
    CANT.iter().any(|c| {
        s.match_indices(c).any(|(i, _)| {
            let next = s[i + c.len()..].split(|ch: char| !ch.is_alphanumeric() && ch != '\'').find(|w| !w.is_empty());
            !next.is_some_and(|w| NOT_CANT.contains(&w))
        })
    })
}

/// Words after "can't" or "לא יכול" that make it a figure of speech, not a refusal (`says_cant`).
const NOT_CANT: &[&str] = &[
    "say", "tell", "wait", "believe", "help", "stop", "imagine", "blame", "complain", "argue", "promise", "stand",
    "decide", "להגיד", "לומר", "לחכות", "להאמין", "להתלונן", "לדמיין", "להבטיח", "לסבול", "להחליט",
];

/// The guard's memory of the user turn going on (see `NUDGE_TEXT`). The engine and `nova_eval`
/// feed it: `words` when the user's words of a new turn come, `call` for any tool call, `audio`
/// when a reply begins to play, `said` with Nova AI's transcript, and `turn_end` at `turnComplete`.
#[derive(Debug, Default)]
pub(crate) struct MissGuard {
    /// The user's words came since the last turn end.
    open: bool,
    /// A tool was called since they began.
    called: bool,
    /// A tool was called before the user's words of the turn came: Gemini often sends the call
    /// before the transcript, and those words still belong to the turn the call answers.
    early: bool,
    /// This user turn was nudged already (once per user turn).
    nudged: bool,
    /// A call came after the nudge (counted once).
    rescued: bool,
    /// Nova AI's reply sounded in this turn.
    spoke: bool,
    /// Nova AI's transcript of this turn (capped).
    said: String,
    /// User turns ended so far in the talk.
    turns: u32,
}

impl MissGuard {
    /// Words of a new user turn: a turn begins (only the first piece of it resets).
    pub fn words(&mut self) {
        if !self.open {
            self.open = true;
            self.called = std::mem::take(&mut self.early);
            self.nudged = false;
            self.rescued = false;
            self.spoke = false;
            self.said.clear();
        }
    }

    /// Any tool call. True for the first call after a nudge (the nudge rescued the turn).
    pub fn call(&mut self) -> bool {
        self.called = true;
        if !self.open {
            self.early = true;
        }
        let rescued = self.nudged && !self.rescued;
        self.rescued |= rescued;
        rescued
    }

    /// Google Search grounded the reply: the turn was acted on (no nudge), never a rescue.
    pub fn searched(&mut self) {
        self.called = true;
        if !self.open {
            self.early = true;
        }
    }

    /// A reply begins to play.
    pub fn audio(&mut self) {
        self.spoke = true;
    }

    /// A piece of Nova AI's transcript.
    pub fn said(&mut self, t: &str) {
        if self.said.len() < 4_000 {
            self.said.push_str(t);
        }
    }

    /// A `turnComplete`: the reason word for a nudge to send now (`command`, `cant`), or `None`.
    /// Never for a turn without the user's words (the nudge's own answer, a restyle's line), with
    /// a call, nudged already, of only a stop word, `blocked` (an approval wait, a goodbye, a hold),
    /// or the first turn of a wake's talk that Nova AI did not answer (she was not spoken to).
    pub fn turn_end(&mut self, heard: &str, wake: bool, blocked: bool) -> Option<&'static str> {
        let said = std::mem::take(&mut self.said);
        let spoke = std::mem::take(&mut self.spoke);
        if !self.open {
            // a call in a turn without the user's words (the nudge's own answer) is no early call
            self.early = false;
            return None;
        }
        self.open = false;
        let first = self.turns == 0;
        self.turns += 1;
        if blocked || self.called || self.nudged || heard.trim().is_empty() || stop_only(heard) || (wake && first && !spoke) {
            return None;
        }
        let why = if sounds_like_command(heard) {
            "command"
        } else if says_cant(&said) {
            "cant"
        } else {
            return None;
        };
        self.nudged = true;
        Some(why)
    }
}

/// A said line's kind for the log (`nova_say`): one of the nine fixed words, never the string
/// the page sent (`other` when it is none of them).
pub fn say_kind_word(kind: &str) -> &'static str {
    match kind {
        "done" => "done",
        "failed" => "failed",
        "waiting" => "waiting",
        "reminder" => "reminder",
        "timer" => "timer",
        "ci_ok" => "ci_ok",
        "ci_fail" => "ci_fail",
        "deploy_ok" => "deploy_ok",
        "deploy_fail" => "deploy_fail",
        _ => "other",
    }
}

/// A sample's kind for the log: only the known words, never what the page sent.
pub fn sample_kind_word(kind: &str) -> &'static str {
    match kind {
        "voice" => "voice",
        "hear" => "hear",
        _ => "other",
    }
}

/// A sample's language for the log: only the known words.
pub fn sample_lang_word(lang: &str) -> &'static str {
    match lang {
        "en" => "en",
        "he" => "he",
        _ => "other",
    }
}
