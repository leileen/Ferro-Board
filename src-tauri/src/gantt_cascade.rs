use std::collections::{HashMap, HashSet, VecDeque};

use chrono::{Datelike, Duration, NaiveDate, Weekday};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GanttTaskDates {
    pub task_id: String,
    pub start_date: String,
    pub due_date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CascadeShift {
    pub task_id: String,
    pub before_start: Option<String>,
    pub before_due: Option<String>,
    pub after_start: String,
    pub after_due: String,
    pub shift_days: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CascadePreview {
    pub root_task_id: String,
    pub cycle_detected: bool,
    pub cycle_nodes: Vec<String>,
    pub shifts: Vec<CascadeShift>,
    pub total_shift_days: i64,
}

fn parse_iso(raw: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(raw.trim(), "%Y-%m-%d").ok()
}

fn fmt_iso(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

fn is_weekend(date: NaiveDate) -> bool {
    matches!(date.weekday(), Weekday::Sat | Weekday::Sun)
}

fn advance_date(date: NaiveDate, days: i64, skip_weekends: bool) -> NaiveDate {
    if !skip_weekends || days == 0 {
        return date + Duration::days(days);
    }
    let step = if days > 0 { 1 } else { -1 };
    let mut remaining = days.abs();
    let mut cur = date;
    while remaining > 0 {
        cur += Duration::days(step);
        if !is_weekend(cur) {
            remaining -= 1;
        }
    }
    cur
}

fn business_days_between(start: NaiveDate, end: NaiveDate) -> i64 {
    if end <= start {
        return 0;
    }
    let mut count = 0i64;
    let mut cur = start;
    while cur < end {
        cur += Duration::days(1);
        if !is_weekend(cur) {
            count += 1;
        }
    }
    count
}

fn next_workday_after(date: NaiveDate, skip_weekends: bool) -> NaiveDate {
    let mut next = date + Duration::days(1);
    if skip_weekends {
        while is_weekend(next) {
            next += Duration::days(1);
        }
    }
    next
}

/// 3-color DFS cycle detection starting from `root_task_id` on directed `blocks` edges.
fn detect_cycles_from<'a>(
    root: &'a str,
    adj: &HashMap<&'a str, Vec<&'a str>>,
) -> (bool, Vec<String>) {
    // 0 = unvisited, 1 = visiting (on stack), 2 = done
    let mut color: HashMap<&'a str, u8> = HashMap::new();
    let mut cycle_nodes: HashSet<String> = HashSet::new();
    let mut stack: Vec<(&'a str, usize)> = vec![(root, 0)];
    color.insert(root, 1);

    while let Some((u, idx)) = stack.pop() {
        let neighbors = adj.get(u).map(Vec::as_slice).unwrap_or(&[]);
        if idx < neighbors.len() {
            stack.push((u, idx + 1));
            let v = neighbors[idx];
            match color.get(v).copied().unwrap_or(0) {
                0 => {
                    color.insert(v, 1);
                    stack.push((v, 0));
                }
                1 => {
                    cycle_nodes.insert(u.to_string());
                    cycle_nodes.insert(v.to_string());
                }
                _ => {}
            }
        } else {
            color.insert(u, 2);
        }
    }

    let mut nodes: Vec<String> = cycle_nodes.into_iter().collect();
    nodes.sort();
    let detected = !nodes.is_empty();
    (detected, nodes)
}

/// Computes downstream date shifts when `root_task_id` moves to `new_root_due`.
/// Includes a strict cycle guard so circular dependencies (`A -> B -> A`) never hang.
pub fn compute_auto_cascade(
    root_task_id: &str,
    new_root_due: &str,
    tasks: &[GanttTaskDates],
    blocks_edges: &[(String, String)],
    skip_weekends: bool,
) -> CascadePreview {
    let Some(target_due) = parse_iso(new_root_due) else {
        return CascadePreview {
            root_task_id: root_task_id.to_string(),
            cycle_detected: false,
            cycle_nodes: Vec::new(),
            shifts: Vec::new(),
            total_shift_days: 0,
        };
    };

    let task_map: HashMap<&str, &GanttTaskDates> =
        tasks.iter().map(|t| (t.task_id.as_str(), t)).collect();
    let Some(root_task) = task_map.get(root_task_id) else {
        return CascadePreview {
            root_task_id: root_task_id.to_string(),
            cycle_detected: false,
            cycle_nodes: Vec::new(),
            shifts: Vec::new(),
            total_shift_days: 0,
        };
    };

    let mut adj: HashMap<&str, Vec<&str>> = HashMap::new();
    for (src, dst) in blocks_edges {
        if task_map.contains_key(src.as_str()) && task_map.contains_key(dst.as_str()) {
            adj.entry(src.as_str()).or_default().push(dst.as_str());
        }
    }

    let (cycle_detected, cycle_nodes) = detect_cycles_from(root_task_id, &adj);
    if cycle_detected {
        return CascadePreview {
            root_task_id: root_task_id.to_string(),
            cycle_detected: true,
            cycle_nodes,
            shifts: Vec::new(),
            total_shift_days: 0,
        };
    }

    // Track computed (start, due) dates for affected nodes.
    let mut cur_dates: HashMap<&str, (NaiveDate, NaiveDate)> = HashMap::new();
    for t in tasks {
        if let (Some(s), Some(d)) = (parse_iso(&t.start_date), parse_iso(&t.due_date)) {
            cur_dates.insert(t.task_id.as_str(), (s, d.max(s)));
        }
    }

    let Some(&(root_orig_start, root_orig_due)) = cur_dates.get(root_task_id) else {
        return CascadePreview {
            root_task_id: root_task_id.to_string(),
            cycle_detected: false,
            cycle_nodes: Vec::new(),
            shifts: Vec::new(),
            total_shift_days: 0,
        };
    };

    let root_duration = if skip_weekends {
        business_days_between(root_orig_start, root_orig_due)
    } else {
        (root_orig_due - root_orig_start).num_days().max(0)
    };
    let root_new_start = if target_due < root_orig_start {
        advance_date(target_due, -root_duration, skip_weekends)
    } else {
        root_orig_start
    };
    cur_dates.insert(root_task_id, (root_new_start, target_due));

    let mut queue: VecDeque<&str> = VecDeque::new();
    queue.push_back(root_task_id);
    let mut relaxations: HashMap<&str, usize> = HashMap::new();
    let max_relax = tasks.len().saturating_mul(2).max(16);

    while let Some(u) = queue.pop_front() {
        let Some(&(_, u_due)) = cur_dates.get(u) else {
            continue;
        };
        let min_child_start = next_workday_after(u_due, skip_weekends);
        let Some(children) = adj.get(u) else {
            continue;
        };
        for &v in children {
            let Some(&(v_start, v_due)) = cur_dates.get(v) else {
                continue;
            };
            if v_start < min_child_start {
                let count = relaxations.entry(v).or_insert(0);
                if *count >= max_relax {
                    continue;
                }
                *count += 1;
                let span = if skip_weekends {
                    business_days_between(v_start, v_due)
                } else {
                    (v_due - v_start).num_days().max(0)
                };
                let new_v_start = min_child_start;
                let new_v_due = advance_date(new_v_start, span, skip_weekends);
                cur_dates.insert(v, (new_v_start, new_v_due));
                queue.push_back(v);
            }
        }
    }

    let mut shifts = Vec::new();
    let mut max_shift = 0i64;
    for t in tasks {
        if t.task_id == root_task.task_id {
            continue;
        }
        let Some((orig_s, orig_d)) = parse_iso(&t.start_date).zip(parse_iso(&t.due_date)) else {
            continue;
        };
        if let Some(&(new_s, new_d)) = cur_dates.get(t.task_id.as_str())
            && (new_s != orig_s || new_d != orig_d)
        {
            let shift_days = (new_d - orig_d).num_days().max((new_s - orig_s).num_days());
            max_shift = max_shift.max(shift_days);
            shifts.push(CascadeShift {
                task_id: t.task_id.clone(),
                before_start: Some(fmt_iso(orig_s)),
                before_due: Some(fmt_iso(orig_d)),
                after_start: fmt_iso(new_s),
                after_due: fmt_iso(new_d),
                shift_days,
            });
        }
    }

    CascadePreview {
        root_task_id: root_task_id.to_string(),
        cycle_detected: false,
        cycle_nodes: Vec::new(),
        shifts,
        total_shift_days: max_shift,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ferro_core::{ProjectStore, TaskStatus};

    fn task_dates(id: &str, s: &str, d: &str) -> GanttTaskDates {
        GanttTaskDates {
            task_id: id.into(),
            start_date: s.into(),
            due_date: d.into(),
        }
    }

    #[test]
    fn cascades_linear_and_diamond_dag_downstream_without_overshifting() {
        // A (Jan 1..5) -> B (Jan 6..8) -> D (Jan 9..11)
        // A -> C (Jan 6..12) -> D (Jan 9..11)
        let tasks = vec![
            task_dates("A", "2027-01-01", "2027-01-05"),
            task_dates("B", "2027-01-06", "2027-01-08"),
            task_dates("C", "2027-01-06", "2027-01-12"),
            task_dates("D", "2027-01-13", "2027-01-15"),
        ];
        let edges = vec![
            ("A".into(), "B".into()),
            ("B".into(), "D".into()),
            ("A".into(), "C".into()),
            ("C".into(), "D".into()),
        ];

        let preview = compute_auto_cascade("A", "2027-01-08", &tasks, &edges, false);
        assert!(!preview.cycle_detected);
        assert_eq!(preview.shifts.len(), 3);

        let shift_b = preview.shifts.iter().find(|s| s.task_id == "B").unwrap();
        assert_eq!(shift_b.after_start, "2027-01-09");
        assert_eq!(shift_b.after_due, "2027-01-11");

        let shift_c = preview.shifts.iter().find(|s| s.task_id == "C").unwrap();
        assert_eq!(shift_c.after_start, "2027-01-09");
        assert_eq!(shift_c.after_due, "2027-01-15");

        let shift_d = preview.shifts.iter().find(|s| s.task_id == "D").unwrap();
        assert_eq!(shift_d.after_start, "2027-01-16");
        assert_eq!(shift_d.after_due, "2027-01-18");
    }

    #[test]
    fn cycle_guard_stops_circular_dependencies_immediately() {
        let tasks = vec![
            task_dates("A", "2027-01-04", "2027-01-06"),
            task_dates("B", "2027-01-07", "2027-01-09"),
            task_dates("C", "2027-01-10", "2027-01-12"),
        ];
        let cycle_edges = vec![
            ("A".into(), "B".into()),
            ("B".into(), "C".into()),
            ("C".into(), "A".into()),
        ];

        let preview = compute_auto_cascade("A", "2027-01-10", &tasks, &cycle_edges, false);
        assert!(preview.cycle_detected);
        assert!(preview.shifts.is_empty());
        assert!(preview.cycle_nodes.contains(&"A".to_string()));
        assert!(preview.cycle_nodes.contains(&"C".to_string()));
    }

    #[test]
    fn skip_weekends_pushes_dependent_task_past_sat_sun() {
        // 2027-01-08 is Friday; next workday with skip_weekends is Monday 2027-01-11.
        let tasks = vec![
            task_dates("A", "2027-01-04", "2027-01-06"),
            task_dates("B", "2027-01-07", "2027-01-08"),
        ];
        let edges = vec![("A".into(), "B".into())];

        let preview = compute_auto_cascade("A", "2027-01-08", &tasks, &edges, true);
        assert!(!preview.cycle_detected);
        let shift_b = &preview.shifts[0];
        assert_eq!(shift_b.after_start, "2027-01-11");
        assert_eq!(shift_b.after_due, "2027-01-12");
    }

    #[test]
    fn apply_schedule_batch_is_atomic_in_sqlite() {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let proj = store.create_project("Gantt".into()).unwrap();
        let todo = store
            .lanes(proj.id.clone())
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();
        let t1 = store.create_task(todo.id.clone(), "One".into(), false).unwrap();
        let t2 = store.create_task(todo.id, "Two".into(), false).unwrap();

        store
            .apply_schedule_batch(&[
                (t1.id.clone(), Some("2027-01-04".into()), Some("2027-01-08".into())),
                (t2.id.clone(), Some("2027-01-09".into()), Some("2027-01-12".into())),
            ])
            .unwrap();

        let schedules = store.list_task_schedules_for_project(&proj.id).unwrap();
        assert_eq!(schedules.len(), 2);
        assert_eq!(store.task(t1.id).unwrap().unwrap().due_date.as_deref(), Some("2027-01-08"));
        assert_eq!(store.task(t2.id).unwrap().unwrap().due_date.as_deref(), Some("2027-01-12"));
    }
}
