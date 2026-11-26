//! The Windows job object that ties every child process to Helm's lifetime.
//!
//! `global()` is the one job with "kill on job close": when Helm exits (or
//! crashes) Windows closes the handle and ends every process Helm started.

use std::os::windows::io::RawHandle;
use std::sync::OnceLock;

use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    SetInformationJobObject, TerminateJobObject,
};
use windows::core::PCWSTR;

/// An owned job object handle. Closed on drop.
pub struct Job {
    // Stored as an address so the static can be shared between threads.
    handle: usize,
}

// SAFETY: a job object handle is a kernel handle; the Win32 calls made on it
// are thread safe.
unsafe impl Send for Job {}
unsafe impl Sync for Job {}

impl Job {
    /// A job with no limits. Closing it does not end its processes.
    pub fn plain() -> Result<Job, String> {
        let handle = unsafe { CreateJobObjectW(None, PCWSTR::null()) }
            .map_err(|e| format!("CreateJobObject failed: {e}"))?;
        Ok(Job {
            handle: handle.0 as usize,
        })
    }

    /// A job that ends all of its processes when its last handle closes.
    pub fn new() -> Result<Job, String> {
        let job = Job::plain()?;
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        unsafe {
            SetInformationJobObject(
                job.raw(),
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
        }
        .map_err(|e| format!("SetInformationJobObject failed: {e}"))?;
        Ok(job)
    }

    fn raw(&self) -> HANDLE {
        HANDLE(self.handle as *mut core::ffi::c_void)
    }

    /// Puts a process (by its process handle) into this job.
    pub fn assign(&self, process: RawHandle) -> Result<(), String> {
        unsafe { AssignProcessToJobObject(self.raw(), HANDLE(process)) }
            .map_err(|e| format!("AssignProcessToJobObject failed: {e}"))
    }

    /// Ends every process in this job.
    pub fn terminate(&self, exit_code: u32) -> Result<(), String> {
        unsafe { TerminateJobObject(self.raw(), exit_code) }
            .map_err(|e| format!("TerminateJobObject failed: {e}"))
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.raw());
        }
    }
}

/// Helm's one kill-on-close job. Lives until the process exits.
pub fn global() -> &'static Job {
    static JOB: OnceLock<Job> = OnceLock::new();
    JOB.get_or_init(|| Job::new().expect("could not create Helm's job object"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::windows::io::AsRawHandle;
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};

    #[test]
    fn closing_job_kills_assigned_process() {
        let job = Job::new().unwrap();
        let mut child = Command::new("ping")
            .args(["-n", "30", "127.0.0.1"])
            .stdout(Stdio::null())
            .creation_flags(0x0800_0000)
            .spawn()
            .unwrap();
        job.assign(child.as_raw_handle()).unwrap();
        drop(job);
        let start = std::time::Instant::now();
        child.wait().unwrap();
        // ping -n 30 runs about 29 s; ending in well under that means the job
        // closed it. (Kill on close ends processes with exit code 0.)
        assert!(start.elapsed().as_secs() < 5, "took {:?}", start.elapsed());
    }

    #[test]
    fn global_job_is_created_once() {
        let a = global() as *const Job;
        let b = global() as *const Job;
        assert_eq!(a, b);
    }
}
