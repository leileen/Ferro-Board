use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum FerroDomainEvent {
    #[serde(rename_all = "camelCase")]
    TaskUpdated { task_id: String, fields: Vec<String> },
    #[serde(rename_all = "camelCase")]
    GitHeadChanged { project_id: String, branch: String },
    #[serde(rename_all = "camelCase")]
    GitCommitDetected {
        project_id: String,
        task_code: String,
        sha: String,
        message: String,
    },
    #[serde(rename_all = "camelCase")]
    AgentRunStateChanged {
        agent_id: String,
        task_id: String,
        status: String,
        step_summary: String,
    },
    #[serde(rename_all = "camelCase")]
    FocusSessionChanged {
        active: bool,
        task_id: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    VaultSwitched { vault_id: String },
    #[serde(rename_all = "camelCase")]
    DocSaved {
        vault_id: String,
        project_id: String,
        doc_path: String,
        heading_count: usize,
    },
    #[serde(rename_all = "camelCase")]
    DocTaskExtracted {
        vault_id: String,
        project_id: String,
        doc_path: String,
        task_id: String,
        task_code: String,
    },
    #[serde(rename_all = "camelCase")]
    CanvasUpdated {
        vault_id: String,
        project_id: String,
        item_count: usize,
        edge_count: usize,
    },
    #[serde(rename_all = "camelCase")]
    PetSay {
        vault_id: String,
        message: String,
        mood: String,
        task_codes: Vec<String>,
        source: String,
    },
    #[serde(rename_all = "camelCase")]
    PetAsk {
        ask_id: String,
        vault_id: String,
        question: String,
        choices: Vec<String>,
        timeout_secs: u64,
        agent_name: String,
    },
    #[serde(rename_all = "camelCase")]
    PetAskResolved { ask_id: String, status: String },
    #[serde(rename_all = "camelCase")]
    PetStatusChanged {
        vault_id: String,
        status: String,
        progress_pct: Option<u8>,
        label: String,
    },
    #[serde(rename_all = "camelCase")]
    AgentRunUpdated {
        vault_id: String,
        run_id: String,
        task_id: Option<String>,
        status: String,
    },
    #[serde(rename_all = "camelCase")]
    FocusControlRequested {
        action: String,
        task_id: Option<String>,
        minutes: Option<u32>,
    },
}

/// Internal broadcast bus preparing Ferro Board for v1.3 automations and live UI bridges.
#[derive(Clone)]
pub struct DomainEventBus {
    tx: broadcast::Sender<FerroDomainEvent>,
}

impl Default for DomainEventBus {
    fn default() -> Self {
        Self::new(128)
    }
}

impl DomainEventBus {
    pub fn new(capacity: usize) -> Self {
        let (tx, _) = broadcast::channel(capacity.max(16));
        Self { tx }
    }

    pub fn publish(&self, event: FerroDomainEvent) {
        let _ = self.tx.send(event);
    }

    pub fn subscribe(&self) -> broadcast::Receiver<FerroDomainEvent> {
        self.tx.subscribe()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn broadcasts_domain_events_to_multiple_subscribers() {
        let bus = DomainEventBus::new(32);
        let mut rx1 = bus.subscribe();
        let mut rx2 = bus.subscribe();

        let evt = FerroDomainEvent::GitHeadChanged {
            project_id: "p1".into(),
            branch: "feat/fb-42-demo".into(),
        };
        bus.publish(evt.clone());

        let r1 = rx1.try_recv().unwrap();
        let r2 = rx2.try_recv().unwrap();
        assert_eq!(r1, evt);
        assert_eq!(r2, evt);

        let evt2 = FerroDomainEvent::TaskUpdated {
            task_id: "t1".into(),
            fields: vec!["due_date".into()],
        };
        bus.publish(evt2.clone());
        assert_eq!(rx1.try_recv().unwrap(), evt2);
        assert_eq!(rx2.try_recv().unwrap(), evt2);

        let json = serde_json::to_string(&evt2).unwrap();
        assert!(json.contains("\"type\":\"taskUpdated\""));
        assert!(json.contains("\"taskId\":\"t1\""));
    }
}
