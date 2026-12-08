//! Local Citation Network (`Local-Citation-Network`-inspired) powered by `petgraph` + `leiden-rs`.
//!
//! Computes:
//! - Backward references & forward citation counts
//! - **Co-citation** (papers frequently cited together by the local library -> foundational classics!)
//! - **Bibliographic coupling** (papers sharing many outgoing references -> closely related work!)
//! - Iterative **PageRank** centrality
//! - **Leiden** community detection (`leiden-rs`) for well-connected research clusters
//! - Deterministic 2D force-directed node coordinates for instant WebGL/Canvas rendering.

use std::collections::{HashMap, HashSet};

use folio_model::CitationEdge;
use petgraph::Direction;
use petgraph::graph::{DiGraph, NodeIndex};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CitationNodeMetrics {
    pub work_key: String,
    pub in_degree: usize,
    pub out_degree: usize,
    pub pagerank: f64,
    pub community_id: usize,
    pub x: f32,
    pub y: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelatedWorkPair {
    pub work_a: String,
    pub work_b: String,
    pub shared_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CitationNetworkAnalysis {
    pub nodes: Vec<CitationNodeMetrics>,
    pub top_cocitations: Vec<RelatedWorkPair>,
    pub top_bib_coupling: Vec<RelatedWorkPair>,
    pub community_count: usize,
}

/// Builds a directed citation graph, runs PageRank, Leiden community detection, co-citation,
/// bibliographic coupling, and computes deterministic 2D layout coordinates.
pub fn analyze_citation_network(
    edges: &[CitationEdge],
    max_pairs: usize,
) -> CitationNetworkAnalysis {
    let mut g: DiGraph<String, ()> = DiGraph::new();
    let mut key_to_idx: HashMap<String, NodeIndex> = HashMap::new();
    let mut idx_to_key: Vec<String> = Vec::new();

    let mut get_or_add = |g: &mut DiGraph<String, ()>, k: &str| -> NodeIndex {
        if let Some(&idx) = key_to_idx.get(k) {
            idx
        } else {
            let idx = g.add_node(k.to_string());
            key_to_idx.insert(k.to_string(), idx);
            idx_to_key.push(k.to_string());
            idx
        }
    };

    let mut outgoing: HashMap<usize, HashSet<usize>> = HashMap::new();
    let mut incoming: HashMap<usize, HashSet<usize>> = HashMap::new();

    for e in edges {
        let u = get_or_add(&mut g, &e.citing_work_key);
        let v = get_or_add(&mut g, &e.cited_work_key);
        // Self-citations are ignored, and the same citation reported by two sources counts once.
        if u != v && outgoing.entry(u.index()).or_default().insert(v.index()) {
            g.add_edge(u, v, ());
            incoming.entry(v.index()).or_default().insert(u.index());
        }
    }

    let n = g.node_count();
    if n == 0 {
        return CitationNetworkAnalysis {
            nodes: Vec::new(),
            top_cocitations: Vec::new(),
            top_bib_coupling: Vec::new(),
            community_count: 0,
        };
    }

    // 1. Iterative PageRank (damping d = 0.85, 30 iterations)
    let d = 0.85f64;
    let mut pr = vec![1.0 / n as f64; n];
    let mut next_pr = vec![0.0f64; n];
    for _ in 0..30 {
        let mut sink_mass = 0.0f64;
        for u in g.node_indices() {
            if g.edges_directed(u, Direction::Outgoing).count() == 0 {
                sink_mass += pr[u.index()];
            }
        }
        let base = (1.0 - d) / n as f64 + d * sink_mass / n as f64;
        next_pr.fill(base);
        for u in g.node_indices() {
            let deg = g.edges_directed(u, Direction::Outgoing).count();
            if deg > 0 {
                let share = d * pr[u.index()] / deg as f64;
                for v in g.neighbors_directed(u, Direction::Outgoing) {
                    next_pr[v.index()] += share;
                }
            }
        }
        std::mem::swap(&mut pr, &mut next_pr);
    }

    // 2. Undirected Leiden community detection via `leiden-rs`
    let mut undirected_edges: Vec<(usize, usize, f64)> = Vec::new();
    let mut seen_undir: HashSet<(usize, usize)> = HashSet::new();
    for e in g.edge_indices() {
        if let Some((u, v)) = g.edge_endpoints(e) {
            let (a, b) = if u.index() < v.index() {
                (u.index(), v.index())
            } else {
                (v.index(), u.index())
            };
            if seen_undir.insert((a, b)) {
                undirected_edges.push((a, b, 1.0));
            }
        }
    }

    let communities: Vec<usize> = if undirected_edges.is_empty() {
        (0..n).collect()
    } else {
        let mut b = leiden_rs::GraphDataBuilder::new(n);
        for &(a, c, w) in &undirected_edges {
            let _ = b.add_edge(a, c, w);
        }
        if let Ok(lg) = b.build() {
            let cfg = leiden_rs::LeidenConfig {
                seed: Some(42),
                ..Default::default()
            };
            match leiden_rs::Leiden::new(cfg).run(&lg) {
                Ok(out) => out.partition.as_slice().to_vec(),
                Err(_) => (0..n).collect(),
            }
        } else {
            (0..n).collect()
        }
    };
    let community_count = communities.iter().copied().collect::<HashSet<_>>().len();

    // 3. Co-citation (pairs of papers cited together by the same citing papers)
    let mut cocite_counts: HashMap<(usize, usize), usize> = HashMap::new();
    for refs in outgoing.values() {
        let rvec: Vec<usize> = refs.iter().copied().collect();
        for i in 0..rvec.len() {
            for j in (i + 1)..rvec.len() {
                let pair = if rvec[i] < rvec[j] {
                    (rvec[i], rvec[j])
                } else {
                    (rvec[j], rvec[i])
                };
                *cocite_counts.entry(pair).or_default() += 1;
            }
        }
    }
    let top_cocitations = top_related_pairs(cocite_counts, &idx_to_key, max_pairs);

    // 4. Bibliographic coupling (pairs of papers sharing common outgoing references)
    let mut coupling_counts: HashMap<(usize, usize), usize> = HashMap::new();
    for citers in incoming.values() {
        let cvec: Vec<usize> = citers.iter().copied().collect();
        for i in 0..cvec.len() {
            for j in (i + 1)..cvec.len() {
                let pair = if cvec[i] < cvec[j] {
                    (cvec[i], cvec[j])
                } else {
                    (cvec[j], cvec[i])
                };
                *coupling_counts.entry(pair).or_default() += 1;
            }
        }
    }
    let top_bib_coupling = top_related_pairs(coupling_counts, &idx_to_key, max_pairs);

    // 5. Deterministic community-clustered circular + force-refined 2D layout
    let coords = compute_community_layout(n, &communities, &undirected_edges);

    let nodes: Vec<CitationNodeMetrics> = (0..n)
        .map(|i| {
            let ni = NodeIndex::new(i);
            CitationNodeMetrics {
                work_key: idx_to_key[i].clone(),
                in_degree: g.edges_directed(ni, Direction::Incoming).count(),
                out_degree: g.edges_directed(ni, Direction::Outgoing).count(),
                pagerank: pr[i],
                community_id: communities.get(i).copied().unwrap_or(0),
                x: coords[i].0,
                y: coords[i].1,
            }
        })
        .collect();

    CitationNetworkAnalysis {
        nodes,
        top_cocitations,
        top_bib_coupling,
        community_count,
    }
}

fn top_related_pairs(
    counts: HashMap<(usize, usize), usize>,
    idx_to_key: &[String],
    limit: usize,
) -> Vec<RelatedWorkPair> {
    let mut vec: Vec<((usize, usize), usize)> =
        counts.into_iter().filter(|(_, c)| *c >= 1).collect();
    // Ties break by work key so the same library always lists the same pairs.
    vec.sort_by(|x, y| {
        y.1.cmp(&x.1)
            .then_with(|| idx_to_key[x.0.0].cmp(&idx_to_key[y.0.0]))
            .then_with(|| idx_to_key[x.0.1].cmp(&idx_to_key[y.0.1]))
    });
    vec.into_iter()
        .take(limit)
        .map(|((a, b), shared_count)| RelatedWorkPair {
            work_a: idx_to_key[a].clone(),
            work_b: idx_to_key[b].clone(),
            shared_count,
        })
        .collect()
}

fn compute_community_layout(
    n: usize,
    communities: &[usize],
    edges: &[(usize, usize, f64)],
) -> Vec<(f32, f32)> {
    let mut pos: Vec<(f32, f32)> = (0..n)
        .map(|i| {
            let comm = communities.get(i).copied().unwrap_or(0) as f32;
            let ang = (i as f32 / n.max(1) as f32) * std::f32::consts::TAU + comm * 1.1;
            let radius = 140.0 + (comm % 4.0) * 65.0;
            (radius * ang.cos(), radius * ang.sin())
        })
        .collect();

    // Fast attraction relaxation along citation edges (15 iterations, O(|E|) per step)
    for _ in 0..15 {
        let mut disp = vec![(0.0f32, 0.0f32); n];
        for &(u, v, _) in edges {
            let dx = pos[v].0 - pos[u].0;
            let dy = pos[v].1 - pos[u].1;
            let dist = dx.hypot(dy).max(1.0);
            let pull = (dist - 60.0) * 0.04;
            let fx = (dx / dist) * pull;
            let fy = (dy / dist) * pull;
            disp[u].0 += fx;
            disp[u].1 += fy;
            disp[v].0 -= fx;
            disp[v].1 -= fy;
        }
        for i in 0..n {
            pos[i].0 += disp[i].0.clamp(-25.0, 25.0);
            pos[i].1 += disp[i].1.clamp(-25.0, 25.0);
        }
    }
    pos
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn citation_network_computes_pagerank_cocitation_coupling_and_leiden() {
        let edges = vec![
            CitationEdge {
                library_id: "l1".into(),
                citing_work_key: "A".into(),
                cited_work_key: "Core1".into(),
                source_api: "openalex".into(),
            },
            CitationEdge {
                library_id: "l1".into(),
                citing_work_key: "A".into(),
                cited_work_key: "Core2".into(),
                source_api: "openalex".into(),
            },
            CitationEdge {
                library_id: "l1".into(),
                citing_work_key: "B".into(),
                cited_work_key: "Core1".into(),
                source_api: "openalex".into(),
            },
            CitationEdge {
                library_id: "l1".into(),
                citing_work_key: "B".into(),
                cited_work_key: "Core2".into(),
                source_api: "openalex".into(),
            },
            CitationEdge {
                library_id: "l1".into(),
                citing_work_key: "C".into(),
                cited_work_key: "Core1".into(),
                source_api: "openalex".into(),
            },
        ];
        let res = analyze_citation_network(&edges, 5);
        assert_eq!(res.nodes.len(), 5);
        let core1 = res.nodes.iter().find(|n| n.work_key == "Core1").unwrap();
        assert_eq!(core1.in_degree, 3);
        assert!(res.top_cocitations.iter().any(|p| p.shared_count == 2));
        assert!(res.top_bib_coupling.iter().any(|p| p.shared_count == 2));
        assert!(res.community_count >= 1);
    }

    fn edge(citing: &str, cited: &str) -> CitationEdge {
        CitationEdge {
            library_id: "l".into(),
            citing_work_key: citing.into(),
            cited_work_key: cited.into(),
            source_api: "test".into(),
        }
    }

    #[test]
    fn empty_input_gives_an_empty_analysis() {
        let res = analyze_citation_network(&[], 5);
        assert!(res.nodes.is_empty() && res.top_cocitations.is_empty());
        assert_eq!(res.community_count, 0);
    }

    #[test]
    fn duplicate_and_self_citations_do_not_inflate_counts() {
        let res = analyze_citation_network(&[edge("A", "B"), edge("A", "B"), edge("A", "A")], 5);
        let b = res.nodes.iter().find(|n| n.work_key == "B").unwrap();
        let a = res.nodes.iter().find(|n| n.work_key == "A").unwrap();
        assert_eq!((b.in_degree, a.out_degree, a.in_degree), (1, 1, 0));
    }

    #[test]
    fn pagerank_is_a_distribution_that_favours_cited_work() {
        let res = analyze_citation_network(
            &[
                edge("A", "Hub"),
                edge("B", "Hub"),
                edge("C", "Hub"),
                edge("C", "Leaf"),
            ],
            5,
        );
        let total: f64 = res.nodes.iter().map(|n| n.pagerank).sum();
        assert!((total - 1.0).abs() < 1e-6, "{total}");
        let rank = |k: &str| res.nodes.iter().find(|n| n.work_key == k).unwrap().pagerank;
        assert!(rank("Hub") > rank("Leaf"));
        assert!(rank("Leaf") > rank("A"));
        assert!(res.nodes.iter().all(|n| n.x.is_finite() && n.y.is_finite()));
    }

    #[test]
    fn related_pairs_are_capped_and_deterministic() {
        let edges = vec![
            edge("A", "X"),
            edge("A", "Y"),
            edge("A", "Z"),
            edge("B", "X"),
            edge("B", "Y"),
        ];
        let res = analyze_citation_network(&edges, 2);
        assert_eq!(res.top_cocitations.len(), 2);
        let first = &res.top_cocitations[0];
        assert_eq!(
            (
                first.work_a.as_str(),
                first.work_b.as_str(),
                first.shared_count
            ),
            ("X", "Y", 2)
        );
        // A and B share X and Y.
        assert_eq!(res.top_bib_coupling[0].shared_count, 2);
        for _ in 0..5 {
            let again = analyze_citation_network(&edges, 2);
            let keys = |r: &CitationNetworkAnalysis| {
                r.top_cocitations
                    .iter()
                    .map(|p| (p.work_a.clone(), p.work_b.clone()))
                    .collect::<Vec<_>>()
            };
            assert_eq!(keys(&again), keys(&res));
        }
    }

    #[test]
    fn disconnected_clusters_land_in_different_communities() {
        let edges = vec![
            edge("A1", "A2"),
            edge("A2", "A3"),
            edge("A3", "A1"),
            edge("B1", "B2"),
            edge("B2", "B3"),
            edge("B3", "B1"),
        ];
        let res = analyze_citation_network(&edges, 3);
        let comm = |k: &str| {
            res.nodes
                .iter()
                .find(|n| n.work_key == k)
                .unwrap()
                .community_id
        };
        assert_eq!(comm("A1"), comm("A3"));
        assert_eq!(comm("B1"), comm("B2"));
        assert_ne!(comm("A1"), comm("B1"));
        assert_eq!(res.community_count, 2);
    }
}
