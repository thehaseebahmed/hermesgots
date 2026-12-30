//! The deterministic half of Smart cleanup, ported line for line from the phone's `SmartPass.kt`
//! (itself mirrored in `bench/smart_cleanup/pipeline.py`). The tests read the same
//! `bench/smart_cleanup/pass_cases.txt` the Kotlin and Python tiers read, so the three cannot drift.
//!
//! `prepare` runs before Coot Scribe and `settle` after it. Coot keeps a list it is given and never
//! makes one from prose, and it writes a counted run back to words, so the shape goes in first and the
//! digits come out last.

use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use regex::Regex;

/// The words a cleanup is about to send: a line break in them is a shape the pass wrote.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Prepared {
    pub text: String,
}

const PUNCT: &[(&str, &str)] = &[
    ("question mark", "?"),
    ("exclamation mark", "!"),
    ("comma", ","),
    ("period", "."),
    ("colon", ":"),
    ("semicolon", ";"),
];

const ONES_WORDS: &str = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen";
const TENS_WORDS: &str = "twenty thirty forty fifty sixty seventy eighty ninety";

static ONES: LazyLock<HashMap<&'static str, u32>> = LazyLock::new(|| {
    ONES_WORDS
        .split(' ')
        .enumerate()
        .map(|(index, word)| (word, index as u32))
        .collect()
});
static TENS: LazyLock<HashMap<&'static str, u32>> = LazyLock::new(|| {
    TENS_WORDS
        .split(' ')
        .enumerate()
        .map(|(index, word)| (word, (index as u32 + 2) * 10))
        .collect()
});

const UNITS: &[&str] = &[
    "dollars", "dollar", "minutes", "minute", "hours", "hour", "days", "day", "weeks", "week",
    "months", "month", "years", "year", "items", "item", "people", "person",
];
const FILLERS: &[&str] = &["um", "uh", "er", "erm", "ah"];
const REPLACED: &str = "\u{0}";
const ITEM_TRIM: &[char] = &[',', '.', ';', ':'];

fn regex(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a SmartPass pattern")
}

fn ordinal_word() -> String {
    let words: Vec<&str> = ONES_WORDS.split(' ').chain(TENS_WORDS.split(' ')).collect();
    format!("(?:{})", words.join("|"))
}

static REQUEST_VERB: LazyLock<Regex> = LazyLock::new(|| {
    regex(r"(?i)^\s*please\s+(tell|remind|ask|email|message|text|call|send|book|buy|order)\s+")
});
static REQUEST_COMMAND: LazyLock<Regex> = LazyLock::new(|| {
    regex(r"(?i)^\s*(summarize|translate|rewrite|explain|proofread|fix)\s+this\s*:?\s*")
});
static BULLET_DIRECTIVE: LazyLock<Regex> = LazyLock::new(|| regex(r"(?i)\bbullet points?\b"));
static LIST_CUE: LazyLock<Regex> = LazyLock::new(|| regex(r"(?i)\b(list|lists)\b"));
static NO_WAIT: LazyLock<Regex> =
    LazyLock::new(|| regex(r"(?i)\bno[\s,.;:!?\-\x{2013}\x{2014}]*wait\b"));
static NEW_LINE: LazyLock<Regex> = LazyLock::new(|| regex(r"(?i)\s*\bnew line\b[.,]?\s*"));
/// The word before or after a mark's name that makes it the thing talked about rather than a command:
/// "the notice period", "a trailing comma", "a new line of business".
const NAMED_BEFORE: &str = "a an the this that these those each every another one no any some same new first last second trailing leading extra double single oxford serial missing stray word notice trial grace time long short whole exam rest colon";
const NAMED_AFTER: &str =
    "is was are were has had in of for with or and separated use mark marks screening cancer colon";
static SPOKEN_WORD: LazyLock<Regex> = LazyLock::new(|| regex(r"(?i)[a-z0-9']+"));
/// A number said in more words than the pass can read is left to the model whole.
static LONG_NUMBER: LazyLock<Regex> =
    LazyLock::new(|| regex(r"(?i)\b(?:hundred|thousand|million|oh|point)\b"));
/// "Use bullet points in the outline" asks about them; "bullet point milk" is one.
static ABOUT_BULLETS: LazyLock<Regex> = LazyLock::new(|| {
    regex(r"(?i)\b(?:a|the|use|with|in|into|as|for|of|no|about|two|three|four|five)\s*$")
});
static SENTENCE_END: LazyLock<Regex> = LazyLock::new(|| regex(r"[.!?]\s+"));
const AROUND: &[char] = &[' ', ',', '.', ';', ':', '-'];
/// "um" and its kin, with the comma that set them off; "uh-huh" is a word of its own.
static HESITATION: LazyLock<Regex> = LazyLock::new(|| {
    regex(r"(?i)(^|[\s,.!?;:])(?:(?:u+m+|u+h+m*|e+r+m+|hm+)(?:\s*[,.;:]+\s*|\s+|$))+")
});
/// The small words that said twice in a row are a stumble; "really really" is not one of them.
const PRONOUNS: &[&str] = &["i", "we", "you", "he", "she", "they"];
const ARTICLES: &[&str] = &["the", "an", "a"];
const JOINERS: &[&str] = &["of", "and", "my", "your", "our", "if", "but", "by", "to"];
static TOKEN: LazyLock<Regex> = LazyLock::new(|| regex(r"[\w'\x{2019}-]+"));
static COMMA_GAP: LazyLock<Regex> = LazyLock::new(|| regex(r"^(?:\s*,)?\s+$"));
const HEADING_WORDS: usize = 5;
const ITEM_WORDS: usize = 7;
static CORRECTION: LazyLock<Regex> =
    LazyLock::new(|| regex(r"(?i)^(?:oh no|no wait|scratch that|i mean|actually|sorry)[.!,]?$"));
static ORDINAL: LazyLock<Regex> =
    LazyLock::new(|| regex(&format!(r"(?i)\bnumber\s+({})\b", ordinal_word())));
static COUNTED: LazyLock<Regex> = LazyLock::new(|| {
    let word = ordinal_word();
    regex(&format!(r"(?i)\b{word}\b(?:\s*(?:,|and)\s*\b{word}\b)+"))
});
static NUMBERED_LINE: LazyLock<Regex> = LazyLock::new(|| regex(r"^\d+[.)]\s+"));
static SENTENCE: LazyLock<Regex> = LazyLock::new(|| regex(r"[^.!?]+[.!?]*"));
static FILENAME: LazyLock<Regex> = LazyLock::new(|| regex(r"^[\w./-]*[./][\w./-]*$"));
static ITEM_SPLIT: LazyLock<Regex> = LazyLock::new(|| regex(r",|\band\b"));
static MAKE_A_LIST: LazyLock<Regex> =
    LazyLock::new(|| regex(r"(?i)^(?:make|create|give me|write)\s+a\s+list$"));
static SPACES: LazyLock<Regex> = LazyLock::new(|| regex(r"\s+"));
static WORD: LazyLock<Regex> = LazyLock::new(|| regex(r"[a-z0-9]+"));
static NOT_LETTER: LazyLock<Regex> = LazyLock::new(|| regex(r"[^a-z]"));

/// Kotlin's `String.trim(vararg chars)`: only those characters, from both ends.
fn trim_chars<'a>(text: &'a str, chars: &[char]) -> &'a str {
    text.trim_matches(|c| chars.contains(&c))
}

fn sentences(text: &str) -> Vec<&str> {
    SENTENCE
        .find_iter(text)
        .map(|found| found.as_str())
        .filter(|one| !one.trim().is_empty())
        .collect()
}

fn spoken(sentence: &str) -> &str {
    trim_chars(sentence.trim(), ITEM_TRIM)
}

/// Three or more counted numbers read as digits: "one, two, three" reads "1, 2, 3". Two are a pair,
/// not a count: "pages one and three" keeps its words.
fn counted_run(text: &str) -> String {
    COUNTED
        .replace_all(text, |caps: &regex::Captures| {
            let whole = &caps[0];
            let numbers: Vec<Option<u32>> = ITEM_SPLIT
                .split(whole)
                .map(|one| ONES.get(one.trim().to_lowercase().as_str()).copied())
                .collect();
            if numbers.len() < 3 || numbers.iter().any(Option::is_none) {
                whole.to_string()
            } else {
                numbers
                    .iter()
                    .map(|one| one.unwrap().to_string())
                    .collect::<Vec<_>>()
                    .join(", ")
            }
        })
        .into_owned()
}

fn bare(word: &str) -> String {
    NOT_LETTER
        .replace_all(&word.to_lowercase(), "")
        .into_owned()
}

fn number_words(text: &str) -> String {
    let words: Vec<&str> = text.split(' ').filter(|one| !one.is_empty()).collect();
    let mut out: Vec<String> = Vec::new();
    let mut index = 0;
    while index < words.len() {
        let raw = words[index];
        let word = bare(raw);
        let next = words
            .get(index + 1)
            .map(|one| bare(one))
            .unwrap_or_default();
        let ones = ONES.get(word.as_str()).copied();
        let tens = TENS.get(word.as_str()).copied();
        let next_ones = ONES.get(next.as_str()).copied();
        let next_tens = TENS.get(next.as_str()).copied();
        if let (Some(tens), Some(unit)) = (tens, next_ones)
            && unit < 10
        {
            out.push((tens + unit).to_string());
            index += 2;
            continue;
        }
        if let (Some(ones), Some(minutes)) = (ones, next_tens)
            && (1..=12).contains(&ones)
        {
            out.push(format!("{ones}:{minutes}"));
            index += 2;
            continue;
        }
        if let Some(tens) = tens {
            out.push(tens.to_string());
            index += 1;
            continue;
        }
        if let Some(ones) = ones
            && (1..=19).contains(&ones)
            && UNITS.contains(&next.as_str())
        {
            out.push(ones.to_string());
            index += 1;
            continue;
        }
        out.push(raw.to_string());
        index += 1;
    }
    out.join(" ")
}

/// The items a named list says, with a correction dropping the item it replaces.
fn items(text: &str) -> Vec<String> {
    let mut said: Vec<String> = Vec::new();
    for sentence in sentences(text) {
        let line = spoken(sentence);
        if line.trim().is_empty() {
            continue;
        }
        if CORRECTION.is_match(line) {
            said.push(REPLACED.to_string());
            continue;
        }
        for part in ITEM_SPLIT.split(line) {
            let mut item = trim_chars(part.trim(), ITEM_TRIM).to_string();
            while !item.is_empty()
                && FILLERS.contains(&item.split(' ').next().unwrap_or("").to_lowercase().as_str())
            {
                item = item
                    .split_once(' ')
                    .map(|x| x.1)
                    .unwrap_or("")
                    .trim()
                    .to_string();
            }
            if !item.is_empty() {
                said.push(item);
            }
        }
    }
    let mut listed: Vec<String> = Vec::new();
    let mut replaced = false;
    for item in said {
        if item == REPLACED {
            replaced = true;
            continue;
        }
        if replaced && !listed.is_empty() {
            *listed.last_mut().unwrap() = item;
        } else {
            listed.push(item);
        }
        replaced = false;
    }
    listed
}

/// A list the speaker numbers: "Number one. Do this. Number two. Do that." reads "1. …".
fn numbered_list(text: &str) -> Option<String> {
    let mut lines: Vec<String> = Vec::new();
    let mut current: Option<String> = None;
    for sentence in sentences(text) {
        let line = sentence.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(caps) = ORDINAL.captures(line) {
            if let Some(open) = current.take() {
                lines.push(trim_chars(&open, ITEM_TRIM).to_string());
            }
            let word = caps[1].to_lowercase();
            let number = ONES
                .get(word.as_str())
                .or_else(|| TENS.get(word.as_str()))
                .copied()?;
            let rest = trim_chars(&line[caps.get(0).unwrap().end()..], ITEM_TRIM);
            current = Some(if rest.is_empty() {
                format!("{number}.")
            } else {
                format!("{number}. {rest}")
            });
            continue;
        }
        let open = current.as_ref()?;
        current = Some(format!("{open} {line}").trim().to_string());
    }
    if let Some(open) = current {
        lines.push(trim_chars(&open, ITEM_TRIM).to_string());
    }
    if lines.len() < 2 {
        return None;
    }
    Some(lines.join("\n"))
}

/// A list the speaker names: "Grocery list. Apples, mangoes." reads a heading and one item a line.
fn named_list(text: &str) -> Option<String> {
    let said: Vec<&str> = sentences(text)
        .into_iter()
        .map(str::trim)
        .filter(|one| !one.is_empty())
        .collect();
    if said.len() < 2 {
        return None;
    }
    let heading = spoken(said[0]);
    // A sentence that happens to hold "list" is not a heading, nor is a sentence after it an item.
    if words_in(heading) > HEADING_WORDS {
        return None;
    }
    if !LIST_CUE.is_match(heading) {
        return None;
    }
    let lower = heading.to_lowercase();
    if lower.starts_with("make") || lower.starts_with("create") || lower.starts_with("write") {
        return None;
    }
    let listed = items(&said[1..].join(" "));
    if listed.len() < 2 || listed.iter().any(|item| words_in(item) > ITEM_WORDS) {
        return None;
    }
    let body: Vec<String> = listed.iter().map(|item| format!("- {item}")).collect();
    Some(format!("{heading}:\n{}", body.join("\n")))
}

fn words_in(text: &str) -> usize {
    text.split(' ').filter(|one| !one.is_empty()).count()
}

/// Whether a mark's name is spoken to be typed, not talked about: "a comma" is talked about.
fn is_command(text: &str, start: usize, end: usize) -> bool {
    if let Some(before) = SPOKEN_WORD.find_iter(&text[..start]).last()
        && NAMED_BEFORE
            .split(' ')
            .any(|one| one == before.as_str().to_lowercase())
    {
        return false;
    }
    match SPOKEN_WORD.find(&text[end..]) {
        Some(after) if after.start() == 0 => !NAMED_AFTER
            .split(' ')
            .any(|one| one == after.as_str().to_lowercase()),
        _ => true,
    }
}

fn punctuate(words: &str) -> String {
    let mut text = words.to_string();
    let mut punct = PUNCT.to_vec();
    punct.sort_by_key(|(name, _)| std::cmp::Reverse(name.len()));
    for (name, symbol) in punct {
        let pattern = regex(&format!(
            r"(?i)\s*\b{}\b[.,]?\s*",
            name.replace(' ', r"\s+")
        ));
        let said = text;
        text = pattern
            .replace_all(&said, |caps: &regex::Captures| {
                let found = caps.get(0).unwrap();
                // "Period" is nearly always the noun, so it is a mark only where it ends the take.
                let ends = found.end() == said.len();
                if !is_command(&said, found.start(), found.end()) || (name == "period" && !ends) {
                    found.as_str().to_string()
                } else {
                    format!("{symbol} ")
                }
            })
            .into_owned();
    }
    let text = regex("[ ]+").replace_all(&text, " ").trim().to_string();
    regex(r"\s+([,.;:!?])")
        .replace_all(&text, "${1}")
        .trim()
        .to_string()
}

/// "new line" said as a command; at the head of a take there is no line for it to break.
fn break_lines(text: &str) -> String {
    NEW_LINE
        .replace_all(text, |caps: &regex::Captures| {
            let found = caps.get(0).unwrap();
            if found.start() > 0 && is_command(text, found.start(), found.end()) {
                "\n".to_string()
            } else {
                found.as_str().to_string()
            }
        })
        .trim()
        .to_string()
}

/// "send it to Maya no wait send it to Tom" reads "send it to Tom".
///
/// Only a correction that starts its sentence over is certain enough for a rule, and it replaces that
/// one sentence. Any other is the model's to read, with everything said before it still there.
fn restate(words: &str) -> String {
    let mut text = words.to_string();
    let mut at = 0;
    while let Some(found) = NO_WAIT.find_at(&text, at) {
        let before = text[..found.start()].trim_end_matches(AROUND);
        let after = text[found.end()..].trim_start_matches(AROUND);
        let cut = SENTENCE_END
            .find_iter(before)
            .last()
            .map_or(0, |end| end.end());
        let old = SPOKEN_WORD
            .find(&before[cut..])
            .map_or("", |one| one.as_str());
        let new = SPOKEN_WORD.find(after).map_or("", |one| one.as_str());
        if !old.is_empty() && old.eq_ignore_ascii_case(new) {
            // The sentence keeps the capital it opened with.
            let after = if old.starts_with(|c: char| c.is_ascii_uppercase()) {
                capitalize(after)
            } else {
                after.to_string()
            };
            text = format!("{}{after}", &before[..cut]);
            at = cut;
        } else {
            at = found.end();
        }
    }
    text
}

/// How many tokens from `at` are a start that may be said over, and whether a comma may part the two.
fn stumble(tokens: &[regex::Match], at: usize) -> Vec<(usize, bool)> {
    let word = tokens[at].as_str().to_lowercase();
    let plain = |one: &str| one.chars().all(|c| c.is_ascii_alphabetic() || c == '\'');
    let mut starts = Vec::new();
    if let Some((head, tail)) = word.split_once('\'')
        && PRONOUNS.contains(&head)
        && !tail.is_empty()
        && tail.chars().all(|c| c.is_ascii_alphabetic())
    {
        starts.push((1, true));
    }
    if PRONOUNS.contains(&word.as_str()) {
        if tokens.get(at + 1).is_some_and(|one| plain(one.as_str())) {
            starts.push((2, true));
        }
        starts.push((1, true));
    }
    if ARTICLES.contains(&word.as_str()) {
        starts.push((1, true));
    }
    if JOINERS.contains(&word.as_str()) {
        starts.push((1, false));
    }
    starts
}

/// `text` with a small word said twice in a row said once, and a start said over: "I was, I was".
fn unstutter(text: &str) -> String {
    let tokens: Vec<regex::Match> = TOKEN.find_iter(text).collect();
    let gap = |after: usize| &text[tokens[after].end()..tokens[after + 1].start()];
    let mut out = String::new();
    let mut copied = 0;
    let mut at = 0;
    'tokens: while at < tokens.len() {
        for (len, comma) in stumble(&tokens, at) {
            if len == 2 && !gap(at).chars().all(char::is_whitespace) {
                continue;
            }
            let said = &text[tokens[at].start()..tokens[at + len - 1].end()];
            let mut end = at + len;
            while end + len <= tokens.len() {
                let between = gap(end - 1);
                let parted = if comma {
                    COMMA_GAP.is_match(between)
                } else {
                    between.chars().all(char::is_whitespace)
                };
                let again = &text[tokens[end].start()..tokens[end + len - 1].end()];
                if !parted || !said.eq_ignore_ascii_case(again) {
                    break;
                }
                end += len;
            }
            if end > at + len {
                // "A A" is spelled out, not stumbled over.
                if said != "A" {
                    out.push_str(&text[copied..tokens[at + len - 1].end()]);
                    copied = tokens[end - 1].end();
                }
                at = end;
                continue 'tokens;
            }
        }
        at += 1;
    }
    out.push_str(&text[copied..]);
    out
}

/// The words without "um", "uh" and a small word stumbled over: certain enough for a rule.
fn smooth(words: &str) -> String {
    // The regex crate has no lookahead, so a mark after a hesitation is set apart and closed up again.
    let apart = regex(r"([!?])").replace_all(words, " ${1}");
    let text = HESITATION.replace_all(&apart, "${1} ");
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let text = regex(r"[\s,]+([.!?;:])").replace_all(&text, "${1}");
    unstutter(&regex(r"\s+,").replace_all(&text, ","))
}

fn bulleted(text: &str) -> Option<String> {
    let mut marks = BULLET_DIRECTIVE.find_iter(text).peekable();
    marks.peek()?;
    if marks.any(|mark| ABOUT_BULLETS.is_match(&text[..mark.start()])) {
        return None;
    }
    let parts: Vec<&str> = BULLET_DIRECTIVE.split(text).collect();
    let mut prefix = trim_chars(parts[0], &[' ', ':', ',', '.']);
    if MAKE_A_LIST.is_match(prefix) {
        prefix = "";
    }
    let listed: Vec<String> = parts[1..]
        .iter()
        .map(|one| trim_chars(one, &[' ', ',', '.']))
        .filter(|one| !one.is_empty())
        .map(|one| format!("- {one}"))
        .collect();
    if listed.is_empty() {
        return None;
    }
    let body = listed.join("\n");
    Some(if prefix.is_empty() {
        body
    } else {
        format!("{prefix}\n{body}")
    })
}

pub fn prepare(said: &str) -> Prepared {
    let original = said.split_whitespace().collect::<Vec<_>>().join(" ");
    let shaped = numbered_list(&original)
        .or_else(|| bulleted(&original))
        .or_else(|| named_list(&original));
    let text = shaped.unwrap_or_else(|| {
        let smoothed = smooth(&original);
        let said = if smoothed.is_empty() {
            &original
        } else {
            &smoothed
        };
        let text = break_lines(&punctuate(&restate(said)));
        if LONG_NUMBER.is_match(&text) {
            return text;
        }
        text.split('\n')
            .map(number_words)
            .collect::<Vec<_>>()
            .join("\n")
    });
    Prepared { text }
}

fn word_set(text: &str) -> HashSet<String> {
    WORD.find_iter(&text.to_lowercase())
        .map(|found| found.as_str().to_string())
        .collect()
}

/// The model's reply as the pass accepts it, or `None` when it is not this take's own words.
fn sane(prepared: &str, reply: &str) -> Option<String> {
    let expected: Vec<String> = prepared
        .split('\n')
        .map(|one| SPACES.replace_all(one.trim(), " ").into_owned())
        .filter(|one| !one.is_empty())
        .collect();
    let bullet_only = regex(r"[-*\x{2022}\s]");
    let got: Vec<String> = reply
        .trim()
        .replace("\r\n", "\n")
        .split('\n')
        .map(|one| SPACES.replace_all(one.trim(), " ").into_owned())
        .filter(|one| !one.is_empty())
        .filter(|one| !bullet_only.replace_all(one, "").is_empty())
        .collect();
    if got.len() != expected.len() {
        return None;
    }
    if got.len() != got.iter().collect::<HashSet<_>>().len() {
        return None;
    }
    for (want, have) in expected.iter().zip(&got) {
        if want.starts_with("- ") != have.starts_with("- ") {
            return None;
        }
        if NUMBERED_LINE.is_match(want) && !NUMBERED_LINE.is_match(have) {
            return None;
        }
        let (want_words, have_words) = (word_set(want), word_set(have));
        if !want_words.is_empty() && !have_words.is_empty() && want_words.is_disjoint(&have_words) {
            return None;
        }
    }
    Some(got.join("\n"))
}

fn capitalize(line: &str) -> String {
    match line.char_indices().find(|(_, c)| c.is_alphabetic()) {
        None => line.to_string(),
        Some((at, c)) => {
            let upper: String = c.to_uppercase().collect();
            format!("{}{}{}", &line[..at], upper, &line[at + c.len_utf8()..])
        }
    }
}

/// A line's first letter in capitals, and a list item's too: "mangoes" reads "Mangoes".
fn head(line: &str) -> String {
    let Some(item) = line.strip_prefix("- ") else {
        return capitalize(line);
    };
    let first = item.split(' ').next().unwrap_or("");
    if FILENAME.is_match(first) || (!first.is_empty() && first == first.to_uppercase()) {
        return line.to_string();
    }
    format!("- {}", capitalize(item))
}

fn lower_first(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        None => String::new(),
        Some(first) => first.to_lowercase().chain(chars).collect(),
    }
}

pub fn settle(said: &str, prepared: &Prepared, reply: &str) -> String {
    // Only lines the pass wrote are held to their shape: a model may break prose into lines itself.
    let chosen = if prepared.text.contains('\n') {
        sane(&prepared.text, reply).unwrap_or_else(|| prepared.text.clone())
    } else {
        reply.to_string()
    };
    let lines: Vec<String> = chosen
        .trim()
        .replace("\r\n", "\n")
        .split('\n')
        .map(|one| SPACES.replace_all(one.trim(), " ").into_owned())
        .filter(|one| !one.is_empty())
        .map(|one| head(&one))
        .collect();
    let ends = regex(r"[.!?:;]$");
    let mut fixed: Vec<String> = Vec::new();
    for (index, line) in lines.iter().enumerate() {
        let last = index == lines.len() - 1;
        if line.starts_with("- ") || ends.is_match(line) {
            fixed.push(line.clone());
            continue;
        }
        // A numbered item keeps its own punctuation until the list ends, where the sentence does.
        if NUMBERED_LINE.is_match(line) && !last {
            fixed.push(line.clone());
            continue;
        }
        fixed.push(format!("{line}."));
    }
    let mut text = fixed
        .iter()
        .map(|one| counted_run(one))
        .collect::<Vec<_>>()
        .join("\n");
    if let Some(command) = REQUEST_COMMAND.captures(said) {
        let verb = command[1].to_lowercase();
        if !text.to_lowercase().contains(&verb) {
            let mut prefix = command[0].trim().to_string();
            if !prefix.ends_with(':') {
                prefix.push(':');
            }
            text = format!("{} {}", capitalize(&prefix), lower_first(&text))
                .trim()
                .to_string();
        }
    }
    if let Some(request) = REQUEST_VERB.captures(said) {
        let verb = request[1].to_lowercase();
        if !text.to_lowercase().contains(&verb) {
            text = format!("Please {verb} {text}").trim().to_string();
        }
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tidied(said: &str) -> String {
        let prepared = prepare(said);
        settle(said, &prepared, &prepared.text)
    }

    /// Every case in `bench/smart_cleanup/pass_cases.txt`, which the phone's `SmartPassTest` and the
    /// bench's `--self-check` read too.
    #[test]
    fn writes_the_shapes_the_bench_states() {
        let cases = include_str!("../../../../bench/smart_cleanup/pass_cases.txt");
        let mut seen = 0;
        for line in cases.lines() {
            if line.trim().is_empty() || line.trim_start().starts_with('#') {
                continue;
            }
            let fields: Vec<&str> = line.split('\t').collect();
            assert_eq!(
                fields.len(),
                2,
                "a case is a said and a tidied field: {line}"
            );
            let said = fields[0].replace("\\n", "\n");
            let wanted = fields[1].replace("\\n", "\n");
            assert_eq!(tidied(&said), wanted, "{said}");
            seen += 1;
        }
        assert!(seen > 0, "pass_cases.txt holds no cases");
    }

    #[test]
    fn a_list_without_two_items_stays_prose() {
        assert_eq!(prepare("Grocery list. Milk.").text, "Grocery list. Milk.");
    }

    #[test]
    fn a_reply_that_drops_a_line_is_refused() {
        let said = "Grocery list. Apples, pears.";
        let prepared = prepare(said);
        assert_eq!(
            settle(said, &prepared, "Apples and pears."),
            "Grocery list:\n- Apples\n- Pears"
        );
    }
}
