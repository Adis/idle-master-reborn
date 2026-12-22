//! What the core has said so far, so a window that opens (or reloads) late can catch up.

use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

/// Log lines kept for a late window, the same as the window itself keeps.
const LOG_LIMIT: usize = 200;

/// One line from the core's stdout, numbered so the window can drop a line it already has.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Line {
    pub seq: u64,
    pub text: String,
}

#[derive(Default)]
pub struct Backlog {
    next_seq: u64,
    hello: Option<Line>,
    state: Option<Line>,
    logs: VecDeque<Line>,
}

#[derive(Deserialize)]
struct Kind {
    #[serde(rename = "type")]
    kind: String,
}

impl Backlog {
    /// Numbers a line and keeps what a late window needs: the hello, the latest state and
    /// recent log lines. Answers to commands are only for the window that sent them.
    pub fn push(&mut self, text: String) -> Line {
        self.next_seq += 1;
        let line = Line {
            seq: self.next_seq,
            text,
        };
        let kind = serde_json::from_str::<Kind>(&line.text)
            .map(|k| k.kind)
            .unwrap_or_default();
        match kind.as_str() {
            "hello" => {
                // A new core: what the old one said no longer applies.
                self.hello = Some(line.clone());
                self.state = None;
                self.logs.clear();
            }
            "state" => self.state = Some(line.clone()),
            "log" => {
                self.logs.push_back(line.clone());
                if self.logs.len() > LOG_LIMIT {
                    self.logs.pop_front();
                }
            }
            _ => {}
        }
        line
    }

    /// Hello first, then the state, then the log, as the window expects them.
    pub fn replay(&self) -> Vec<Line> {
        self.hello
            .iter()
            .chain(self.state.iter())
            .chain(self.logs.iter())
            .cloned()
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(backlog: &Backlog) -> Vec<String> {
        backlog.replay().into_iter().map(|l| l.text).collect()
    }

    #[test]
    fn keeps_hello_latest_state_and_logs_in_order() {
        let mut b = Backlog::default();
        b.push(r#"{"type":"hello","version":"1","protocol":1}"#.into());
        b.push(r#"{"type":"log","line":{"id":1}}"#.into());
        b.push(r#"{"type":"state","state":{"phase":"ready"}}"#.into());
        b.push(r#"{"type":"result","id":3,"ok":true}"#.into());
        b.push(r#"{"type":"state","state":{"phase":"idling"}}"#.into());
        assert_eq!(
            texts(&b),
            vec![
                r#"{"type":"hello","version":"1","protocol":1}"#,
                r#"{"type":"state","state":{"phase":"idling"}}"#,
                r#"{"type":"log","line":{"id":1}}"#,
            ]
        );
    }

    #[test]
    fn numbers_every_line_and_keeps_the_numbers_in_replay() {
        let mut b = Backlog::default();
        assert_eq!(b.push(r#"{"type":"hello"}"#.into()).seq, 1);
        assert_eq!(b.push("not json".into()).seq, 2);
        assert_eq!(b.push(r#"{"type":"log"}"#.into()).seq, 3);
        let seqs: Vec<u64> = b.replay().iter().map(|l| l.seq).collect();
        assert_eq!(seqs, vec![1, 3]);
    }

    #[test]
    fn a_new_hello_starts_over_and_the_log_is_capped() {
        let mut b = Backlog::default();
        b.push(r#"{"type":"hello"}"#.into());
        b.push(r#"{"type":"state"}"#.into());
        for _ in 0..(LOG_LIMIT + 5) {
            b.push(r#"{"type":"log"}"#.into());
        }
        assert_eq!(b.replay().len(), 2 + LOG_LIMIT);
        b.push(r#"{"type":"hello","version":"2"}"#.into());
        assert_eq!(texts(&b), vec![r#"{"type":"hello","version":"2"}"#]);
    }
}
