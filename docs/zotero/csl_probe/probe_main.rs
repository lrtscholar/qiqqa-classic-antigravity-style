// Renders CSL-JSON items and citation clusters with one CSL style through folio-citations and
// prints each citation (`CITE`) and bibliography entry (`BIB`) as plain text.
// Usage: csl-probe <style.csl> <items.json> <clusters.json>
use folio_citations::{CslCiteRef, CslRenderRequest, render_csl_items};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 4 {
        eprintln!("usage: csl-probe <style.csl> <items.json> <clusters.json>");
        std::process::exit(2);
    }
    let read = |p: &str| std::fs::read_to_string(p).unwrap_or_else(|e| panic!("{p}: {e}"));
    let items: Vec<serde_json::Value> = serde_json::from_str(&read(&args[2])).expect("items.json");
    let raw: Vec<Vec<serde_json::Value>> =
        serde_json::from_str(&read(&args[3])).expect("clusters.json");
    let text = |v: &serde_json::Value, k: &str| v.get(k).and_then(|x| x.as_str()).map(String::from);
    let clusters = raw
        .iter()
        .map(|c| {
            c.iter()
                .map(|r| CslCiteRef {
                    id: text(r, "id").unwrap_or_default(),
                    locator: text(r, "locator"),
                    label: text(r, "label"),
                })
                .collect()
        })
        .collect();
    let req = CslRenderRequest {
        style_xml: read(&args[1]),
        locale_xmls: vec![],
        locale: None,
        items,
        clusters,
        bibliography: true,
    };
    match render_csl_items(&req) {
        Ok(out) => {
            for c in &out.citations {
                println!("CITE {}", c.text);
            }
            for b in &out.bibliography {
                println!("BIB {}", b.text);
            }
        }
        Err(e) => println!("ERR {e}"),
    }
}
