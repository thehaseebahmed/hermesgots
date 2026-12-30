//! The journal a migration of a manually installed gots CLI keeps in `migration.json`. Every step
//! is idempotent and recorded once it finishes, so a launch can pick up from the last done one.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::Linked;

/// The steps migrating a manually installed CLI runs, in order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MigrationStep {
    Node,
    Cli,
    Link,
    Service,
    Uninstall,
    Path,
}

impl MigrationStep {
    pub const ALL: [Self; 6] = [
        Self::Node,
        Self::Cli,
        Self::Link,
        Self::Service,
        Self::Uninstall,
        Self::Path,
    ];
}

/// Where a migration stands. `running` is also what an interrupted run leaves in its journal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MigrationStatus {
    Running,
    Failed,
    AwaitingLink,
    Done,
}

/// What the page sees of a migration, until its link finishes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationState {
    pub status: MigrationStatus,
    pub done: Vec<MigrationStep>,
    /// The step being run, or the one that failed.
    pub step: Option<MigrationStep>,
    pub error: Option<String>,
    /// The address and key to link once the shell has finished its steps.
    pub linked: Option<Linked>,
}

/// The whole journal: what the page sees, plus where the `gots` shim goes and whether it is done.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Journal {
    pub status: MigrationStatus,
    #[serde(default)]
    pub done: Vec<MigrationStep>,
    #[serde(default)]
    pub step: Option<MigrationStep>,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub linked: Option<Linked>,
    /// The `gots` path the shim replaces, kept from before the old entry is removed.
    #[serde(default)]
    pub shim: Option<String>,
}

impl Journal {
    pub fn fresh() -> Self {
        Journal {
            status: MigrationStatus::Running,
            done: Vec::new(),
            step: None,
            error: None,
            linked: None,
            shim: None,
        }
    }

    pub fn state(&self) -> MigrationState {
        MigrationState {
            status: self.status,
            done: self.done.clone(),
            step: self.step,
            error: self.error.clone(),
            linked: self.linked.clone(),
        }
    }

    pub fn marks(&self, step: MigrationStep) -> bool {
        self.done.contains(&step)
    }

    pub fn mark(&mut self, step: MigrationStep) {
        if !self.marks(step) {
            self.done.push(step);
        }
    }
}

fn file(data_dir: &Path) -> PathBuf {
    data_dir.join("migration.json")
}

pub(crate) fn read(data_dir: &Path) -> Option<Journal> {
    serde_json::from_slice(&fs::read(file(data_dir)).ok()?).ok()
}

pub(crate) fn write(data_dir: &Path, journal: &Journal) -> Result<(), String> {
    fs::create_dir_all(data_dir).map_err(|error| error.to_string())?;
    let text = serde_json::to_vec(journal).map_err(|error| error.to_string())?;
    fs::write(file(data_dir), text).map_err(|error| error.to_string())
}
