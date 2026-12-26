//! How much memory one agent takes, with everything it starts, and how much this PC has free: the numbers in the start
//! window of a team, and what the team looks at before it opens one more agent.

use std::collections::HashMap;

use crate::machine;

/// The memory programs can still get without Windows writing any of it to the disk. 0: it could not be read.
pub fn free() -> u64 {
    let (used, all) = machine::memory();
    all - used
}

/// The private memory of process `pid` and of all it started, in bytes. 0: it has ended.
pub fn of(pid: u32) -> u64 {
    let pairs: Vec<(u32, u32)> = machine::snapshot().iter().map(|e| (e.pid, e.ppid)).collect();
    if pid == 0 || !pairs.iter().any(|p| p.0 == pid) {
        return 0;
    }
    // by the parent ids alone first, so only these few are opened; then without the ones a reused id brought in
    let mut maybe = machine::descendants(&pairs, pid, &HashMap::new());
    maybe.insert(pid);
    let known: HashMap<u32, machine::Detail> = maybe.into_iter().filter_map(|p| Some((p, machine::detail(p, false)?))).collect();
    let started = known.iter().map(|(p, d)| (*p, d.started)).collect();
    let mut all = machine::descendants(&pairs, pid, &started);
    all.insert(pid);
    all.iter().filter_map(|p| known.get(p)).map(|d| d.private).sum()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Child, Command, Stdio};
    use std::time::{Duration, Instant};

    /// A `cmd` that starts another one, which waits for a line. Both end with the pipe.
    fn pair() -> Child {
        Command::new("cmd.exe").args(["/d", "/c", "cmd.exe /d /c set /p x="]).stdin(Stdio::piped()).stdout(Stdio::null()).spawn().unwrap()
    }
    fn child_of(pid: u32) -> u32 {
        let until = Instant::now() + Duration::from_secs(20);
        loop {
            if let Some(e) = machine::snapshot().iter().find(|e| e.ppid == pid && e.name.eq_ignore_ascii_case("cmd.exe")) {
                return e.pid;
            }
            assert!(Instant::now() < until, "the child did not start");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    #[test]
    fn a_child_counts() {
        let mut p = pair();
        let c = child_of(p.id());
        std::thread::sleep(Duration::from_millis(300));
        let (all, inner) = (of(p.id()), of(c));
        drop(p.stdin.take());
        p.wait().unwrap();
        assert!(inner > 100_000, "{inner}");
        // the outer one is there too, and it is no smaller than half of the same program
        assert!(all > inner + inner / 2, "{all} with the child, {inner} the child alone");
    }

    #[test]
    fn a_process_that_ended_has_none() {
        let mut p = pair();
        let c = child_of(p.id());
        assert!(of(p.id()) > 0);
        drop(p.stdin.take());
        p.wait().unwrap();
        let until = Instant::now() + Duration::from_secs(20);
        while of(c) > 0 && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_eq!((of(p.id()), of(c), of(0)), (0, 0, 0));
    }

    #[test]
    fn some_memory_is_free_and_not_all_of_it() {
        let f = free();
        assert!(f > 0 && f < 1 << 45, "{f}");
    }
}
